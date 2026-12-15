import {
    createTranslator,
    isLocale,
    LOCALE_CHOICE_PARAM,
    type Locale,
    localeCookie,
    localizePath,
    negotiateAcceptLanguage,
    readLocaleCookie,
    SOURCE_LOCALE,
    splitLocalePrefix,
    type Translator,
} from "@shogi/i18n";
import { seoCatalog } from "@shogi/i18n/seo";
import { renderPublicPageHtml } from "../src/seo/prerender-html";
import {
    isLocalizedPublicPath,
    isPrivatePath,
    resolvePublicRouteMeta,
} from "../src/seo/route-meta";
import { handleUsageRequest, type UsageEnv } from "./usage";

// Cloudflare Workers Rate Limiting API の型定義
interface RateLimiter {
    limit(options: { key: string }): Promise<{ success: boolean }>;
}

interface Env extends UsageEnv {
    ASSETS: Fetcher;
    NNUE_BUCKET: R2Bucket;
    BACKEND?: Fetcher;
    BACKEND_ORIGIN?: string;
    /** POST /api/rooms の IP ごとのレート制限。wrangler.toml で設定 */
    ROOM_RATE_LIMITER?: RateLimiter;
}

const NNUE_MANIFEST_PATH = "/nnue/manifest.json";
const NNUE_FILES_PREFIX = "/nnue/files/";
const API_PREFIX = "/api/";
const ROOMS_PATH = "/api/rooms";
const SECURITY_HEADERS: Record<string, string> = {
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Embedder-Policy": "require-corp",
};
const CORS_HEADERS: Record<string, string> = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
    "Access-Control-Allow-Headers": "*",
    "Access-Control-Max-Age": "86400",
};

function applyHeaders(headers: Headers, entries: Record<string, string>): void {
    for (const [key, value] of Object.entries(entries)) {
        headers.set(key, value);
    }
}

/** stg は本番と同じ内容を出すので、検索に載ると本番の重複として扱われる */
function isStagingHost(hostname: string): boolean {
    return hostname.startsWith("stg.");
}

// クロールを拒否すると X-Robots-Tag の noindex が読まれず、外部リンクから URL だけ載り得るので許可する
// (本番の robots.txt は sitemap に本番 URL を持つので返さない)
function stagingRobotsResponse(): Response {
    return new Response("User-agent: *\nDisallow:\n", {
        headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
    });
}

// 個人のページは nofollow にしない (ページ内の公開ページへのリンクはたどらせる)。
// 言語の接頭辞つきの URL は公開ページだけを検索に出す (アプリの画面は接頭辞なしの URL が正規)
function resolveRobotsTag(hostname: string, pathname: string): string | null {
    if (isStagingHost(hostname)) return "noindex, nofollow";
    const { locale, path } = splitLocalePrefix(pathname);
    if (locale && !isLocalizedPublicPath(path)) return "noindex";
    if (isPrivatePath(path)) return "noindex";
    return null;
}

const translators = new Map<Locale, Translator>();

function seoTranslator(locale: Locale): Translator {
    let translator = translators.get(locale);
    if (!translator) {
        translator = createTranslator(locale, seoCatalog(locale));
        translators.set(locale, translator);
    }
    return translator;
}

/** 画面の URL か (ファイル・API・Cloudflare の予約パスは除く)。言語別の URL へ移してよいものだけ */
function isScreenPath(pathname: string): boolean {
    if (pathname.startsWith(API_PREFIX) || pathname.startsWith("/cdn-cgi/")) return false;
    const last = pathname.slice(pathname.lastIndexOf("/") + 1);
    return !last.includes(".") && !pathname.includes("/.");
}

/**
 * 接頭辞なし (日本語) の画面の URL を、日本語以外で読む人が開いたら、その言語の URL へ移す。
 * 選んで覚えた言語を先に見て、無ければブラウザの言語 (Accept-Language、対応していない言語は英語)。
 * 公開ページに限らず全画面で移す (移らずに開いた画面から、アプリの中の移動で日本語のまま進まないように)。
 * Accept-Language を送らない検索のクローラーは日本語のまま読む
 */
function localeRedirect(request: Request, url: URL): Response | null {
    if (request.method !== "GET" && request.method !== "HEAD") return null;
    if (!isScreenPath(url.pathname)) return null;
    const chosen = url.searchParams.get(LOCALE_CHOICE_PARAM);
    if (isLocale(chosen)) {
        // 言語の切り替えで開き直した。印を外した URL へ移し、このサイトの中からの移動 (言語の
        // 切り替え) のときだけ選んだ言語として覚える (共有されたリンクで受け手の言語を変えない)。
        // Sec-Fetch-Site を送らない古いブラウザでは、切り替えを覚えられるよう中からの移動とみなす
        const site = request.headers.get("sec-fetch-site");
        const fromSite = request.method === "GET" && (site === null || site === "same-origin");
        const target = new URL(url);
        target.searchParams.delete(LOCALE_CHOICE_PARAM);
        target.hash = "";
        if (fromSite) target.pathname = localizePath(splitLocalePrefix(url.pathname).path, chosen);
        const headers: Record<string, string> = {
            location: target.toString(),
            "cache-control": "no-store",
            "x-robots-tag": "noindex",
        };
        if (fromSite) headers["set-cookie"] = localeCookie(chosen);
        return new Response(null, { status: 302, headers });
    }
    if (splitLocalePrefix(url.pathname).locale) return null;
    const locale =
        readLocaleCookie(request.headers.get("cookie")) ??
        negotiateAcceptLanguage(request.headers.get("accept-language"), SOURCE_LOCALE);
    if (locale === SOURCE_LOCALE) return null;
    const location = new URL(`${localizePath(url.pathname, locale)}${url.search}`, url.origin);
    return new Response(null, {
        status: 302,
        headers: {
            location: location.toString(),
            "cache-control": "no-store",
            vary: "Cookie, Accept-Language",
        },
    });
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LEGACY_PUBLIC_GAME_RE = /^\/games\/([^/]+)\/?$/i;

/**
 * 非 UUID の /games/<id> は公開棋譜で、アプリのルーターが /public/games/<id> へ転送する。
 * noindex のページでは JavaScript が実行されないことがあるので、クローラー向けにここで 301 にする
 */
function legacyPublicGameRedirect(url: URL): Response | null {
    const match = LEGACY_PUBLIC_GAME_RE.exec(url.pathname);
    if (!match || UUID_RE.test(match[1])) return null;
    const location = new URL(`/public/games/${match[1]}${url.search}`, url.origin);
    return Response.redirect(location.toString(), 301);
}

function withRobotsTag(response: Response, robotsTag: string): Response {
    const headers = new Headers(response.headers);
    headers.set("X-Robots-Tag", robotsTag);
    return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers,
    });
}

function withStandardHeaders(response: Response, robotsTag: string | null): Response {
    const headers = new Headers(response.headers);
    applyHeaders(headers, SECURITY_HEADERS);
    if (robotsTag) headers.set("X-Robots-Tag", robotsTag);
    return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers,
    });
}

function withNnueHeaders(headers: Headers): void {
    applyHeaders(headers, SECURITY_HEADERS);
    applyHeaders(headers, CORS_HEADERS);
}

function resolveRange(range: R2Range, size: number): { start: number; end: number } {
    if ("suffix" in range) {
        const suffix = Math.min(range.suffix, size);
        return { start: size - suffix, end: size - 1 };
    }
    const start = range.offset ?? 0;
    const length = range.length ?? size - start;
    const end = Math.min(size - 1, start + length - 1);
    return { start, end };
}

function handleNnueOptions(): Response {
    const headers = new Headers();
    withNnueHeaders(headers);
    return new Response(null, { status: 204, headers });
}

function resolveBackendUrl(requestUrl: string, backendOrigin: string): URL | null {
    try {
        const url = new URL(requestUrl);
        const targetOrigin = new URL(backendOrigin);
        url.protocol = targetOrigin.protocol;
        url.hostname = targetOrigin.hostname;
        url.port = targetOrigin.port;
        return url;
    } catch {
        return null;
    }
}

async function handleApiProxyRequest(request: Request, env: Env): Promise<Response | null> {
    const { pathname } = new URL(request.url);
    if (!pathname.startsWith(API_PREFIX)) {
        return null;
    }

    const sourceUrl = new URL(request.url);
    const headers = new Headers(request.headers);
    headers.set("X-Forwarded-Host", sourceUrl.host);
    headers.set("X-Forwarded-Proto", sourceUrl.protocol.replace(":", ""));

    let backendResponse: Response;

    if (env.BACKEND) {
        // Service Binding 経由（workers.dev 間 fetch の制約なし）
        backendResponse = await env.BACKEND.fetch(request.url, {
            method: request.method,
            headers,
            body: request.method === "GET" || request.method === "HEAD" ? undefined : request.body,
            redirect: "manual",
        });
    } else if (env.BACKEND_ORIGIN) {
        // HTTP proxy fallback
        const targetUrl = resolveBackendUrl(request.url, env.BACKEND_ORIGIN);
        if (!targetUrl) {
            return new Response(
                JSON.stringify({ error: "INTERNAL_ERROR", message: "Invalid BACKEND_ORIGIN" }),
                {
                    status: 500,
                    headers: { "Content-Type": "application/json" },
                },
            );
        }
        backendResponse = await fetch(targetUrl.toString(), {
            method: request.method,
            headers,
            body: request.method === "GET" || request.method === "HEAD" ? undefined : request.body,
            redirect: "manual",
        });
    } else {
        return null;
    }

    // 101 は WebSocket を保持した応答で、作り直すと接続を引き継げない
    if (backendResponse.status === 101) {
        return backendResponse;
    }

    const responseHeaders = new Headers(backendResponse.headers);
    responseHeaders.set("cache-control", "no-store");
    return new Response(backendResponse.body, {
        status: backendResponse.status,
        statusText: backendResponse.statusText,
        headers: responseHeaders,
    });
}

function apiErrorResponse(status: number, error: string, message: string): Response {
    return new Response(JSON.stringify({ error, message }), {
        status,
        headers: {
            "Content-Type": "application/json",
            "cache-control": "no-store",
        },
    });
}

function apiNotFoundResponse(): Response {
    return apiErrorResponse(404, "NOT_FOUND", "API endpoint not found");
}

type RoomRoute = "create" | "info" | "ws" | "other";
type RoomServedBy = "backend" | "rate_limiter" | "none";
type RoomRequestOutcome = { servedBy: RoomServedBy; response: Response; backendFailed?: true };

function classifyRoomRoute(method: string, pathname: string): RoomRoute {
    if (pathname === ROOMS_PATH) return method === "POST" ? "create" : "other";
    if (/^\/api\/rooms\/[^/]+\/ws$/.test(pathname)) return "ws";
    if (/^\/api\/rooms\/[^/]+$/.test(pathname)) return method === "GET" ? "info" : "other";
    return "other";
}

/** POST /api/rooms の IP ごとのレート制限。超過時は 429 を返し、通過時は null を返す */
async function enforceRoomCreateRateLimit(request: Request, env: Env): Promise<Response | null> {
    if (!env.ROOM_RATE_LIMITER) return null;
    const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";
    const { success } = await env.ROOM_RATE_LIMITER.limit({ key: ip });
    if (success) return null;
    return apiErrorResponse(
        429,
        "RATE_LIMITED",
        "Too many room creation requests. Please try again later.",
    );
}

async function serveRoomRequest(
    request: Request,
    env: Env,
    route: RoomRoute,
): Promise<RoomRequestOutcome> {
    // backend Worker にはレート制限の binding が無いので、ここで掛ける
    if (route === "create") {
        const rateLimited = await enforceRoomCreateRateLimit(request, env);
        if (rateLimited) return { servedBy: "rate_limiter", response: rateLimited };
    }

    try {
        const proxiedResponse = await handleApiProxyRequest(request, env);
        if (proxiedResponse) return { servedBy: "backend", response: proxiedResponse };
        return { servedBy: "none", response: apiNotFoundResponse() };
    } catch {
        return {
            servedBy: "backend",
            backendFailed: true,
            response: apiErrorResponse(
                502,
                "BACKEND_UNAVAILABLE",
                "Room service is temporarily unavailable. Please try again later.",
            ),
        };
    }
}

async function handleRoomRequest(request: Request, env: Env): Promise<Response | null> {
    const { pathname } = new URL(request.url);
    if (pathname !== ROOMS_PATH && !pathname.startsWith(`${ROOMS_PATH}/`)) {
        return null;
    }

    const route = classifyRoomRoute(request.method, pathname);
    const { servedBy, response, backendFailed } = await serveRoomRequest(request, env, route);
    // ルーム ID は知っていれば参加できる値なので、パスやクエリは記録しない。
    // 転送に失敗したときの例外の文言も URL を含み得るので記録しない
    console.log(
        JSON.stringify({
            event: "room_request",
            served_by: servedBy,
            route,
            method: request.method,
            status: response.status,
            ...(backendFailed ? { error: "backend_fetch_failed" } : {}),
        }),
    );
    return response;
}

async function handleNnueRequest(request: Request, env: Env): Promise<Response | null> {
    const { pathname } = new URL(request.url);
    if (pathname !== NNUE_MANIFEST_PATH && !pathname.startsWith(NNUE_FILES_PREFIX)) {
        return null;
    }

    if (request.method === "OPTIONS") {
        return handleNnueOptions();
    }

    if (request.method !== "GET" && request.method !== "HEAD") {
        const headers = new Headers({ Allow: "GET, HEAD, OPTIONS" });
        withNnueHeaders(headers);
        return new Response("Method Not Allowed", { status: 405, headers });
    }

    if (pathname === NNUE_MANIFEST_PATH) {
        const object = await env.NNUE_BUCKET.get("manifest.json");
        if (!object) {
            const headers = new Headers();
            withNnueHeaders(headers);
            return new Response("Not Found", { status: 404, headers });
        }

        const headers = new Headers();
        headers.set("content-type", "application/json; charset=utf-8");
        headers.set("cache-control", "public, max-age=300");
        withNnueHeaders(headers);
        return new Response(request.method === "HEAD" ? null : object.body, {
            status: 200,
            headers,
        });
    }

    const key = pathname.slice(NNUE_FILES_PREFIX.length);
    if (!key) {
        const headers = new Headers();
        withNnueHeaders(headers);
        return new Response("Not Found", { status: 404, headers });
    }

    const object = await env.NNUE_BUCKET.get(key, { range: request.headers });
    if (!object) {
        const headers = new Headers();
        withNnueHeaders(headers);
        return new Response("Not Found", { status: 404, headers });
    }

    const headers = new Headers();
    object.writeHttpMetadata(headers);
    if (!headers.has("content-type")) {
        headers.set("content-type", "application/octet-stream");
    }
    if (!headers.has("cache-control")) {
        headers.set("cache-control", "public, max-age=31536000, immutable");
    }
    headers.set("accept-ranges", "bytes");
    headers.set("etag", object.httpEtag);
    withNnueHeaders(headers);

    let status = 200;
    if (object.range) {
        const { start, end } = resolveRange(object.range, object.size);
        headers.set("content-range", `bytes ${start}-${end}/${object.size}`);
        headers.set("content-length", String(end - start + 1));
        status = 206;
    } else {
        headers.set("content-length", String(object.size));
    }

    return new Response(request.method === "HEAD" ? null : object.body, {
        status,
        headers,
    });
}

/**
 * 公開ページの GET / HEAD に、ページごとの head と本文を入れた HTML を返す。
 * 共通の index.html は "/" を条件付きヘッダーなしで取り直す: 元のリクエストを渡すと、
 * 共通 HTML の ETag に対する 304 が書き換え前に返り得る。書き換えた HTML は ETag を持たないので
 * no-store にする。共通 HTML を取れない・目印が無いときは null を返し、通常の配信に任せる
 */
async function servePublicPage(request: Request, env: Env, url: URL): Promise<Response | null> {
    if (request.method !== "GET" && request.method !== "HEAD") return null;
    const { locale, path } = splitLocalePrefix(url.pathname);
    // 訳し終えていないページの言語別の URL は SPA のまま返す (検索には出さない)
    if (locale && !isLocalizedPublicPath(path)) return null;
    const translator = seoTranslator(locale ?? SOURCE_LOCALE);
    const meta = resolvePublicRouteMeta(path, translator);
    if (!meta) return null;

    const shellResponse = await env.ASSETS.fetch(new Request(new URL("/", url.origin)));
    if (!shellResponse.ok || !shellResponse.headers.get("content-type")?.includes("text/html")) {
        return null;
    }
    const html = renderPublicPageHtml(await shellResponse.text(), meta, translator);
    if (!html) return null;

    return new Response(request.method === "HEAD" ? null : html, {
        status: 200,
        headers: {
            "content-type": "text/html; charset=utf-8",
            "cache-control": "no-store",
            vary: "Cookie",
        },
    });
}

async function handleRequest(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const { pathname, hostname } = url;

    // backend のルーターはパスを percent-decode してから照合するので、エンコードされたパスは
    // ここでの判定（ルーム API の振り分けとルーム作成のレート制限）に掛からないまま backend の
    // ルーム API に届く。クライアントが使う API のパスにエンコードが要る文字は無いので受け付けない
    if (pathname.startsWith(API_PREFIX) && pathname.includes("%")) {
        console.warn(JSON.stringify({ event: "api_path_rejected", reason: "percent_encoded" }));
        return apiErrorResponse(
            400,
            "INVALID_REQUEST",
            "Percent-encoded API paths are not supported",
        );
    }

    const usageResponse = await handleUsageRequest(request, env);
    if (usageResponse) return usageResponse;

    // /api/rooms/* はレート制限と記録を挟んで backend Worker へ転送する
    const roomResponse = await handleRoomRequest(request, env);
    if (roomResponse) return roomResponse;

    // その他の /api/* はバックエンド Worker にプロキシ
    const proxiedApiResponse = await handleApiProxyRequest(request, env);
    if (proxiedApiResponse) return proxiedApiResponse;

    if (pathname.startsWith(API_PREFIX)) {
        return apiNotFoundResponse();
    }

    const nnueResponse = await handleNnueRequest(request, env);
    if (nnueResponse) return nnueResponse;

    if (isStagingHost(hostname) && pathname === "/robots.txt") {
        return stagingRobotsResponse();
    }

    const legacyRedirect = legacyPublicGameRedirect(url);
    if (legacyRedirect) return legacyRedirect;

    const screenPath = splitLocalePrefix(pathname).path;
    if (
        (request.method === "GET" || request.method === "HEAD") &&
        (screenPath === "/book-viewer" || screenPath === "/book-viewer/")
    ) {
        // 旧 URL には通常の未発見画面を表示するが、転送や SPA の 200 は返さない。
        const shell = await env.ASSETS.fetch(
            new Request(new URL("/", url.origin), { method: request.method }),
        );
        const html = shell.ok && shell.headers.get("content-type")?.includes("text/html");
        const response = new Response(
            request.method === "HEAD" ? null : html ? shell.body : "Not Found",
            {
                status: 404,
                headers: {
                    "content-type": html ? "text/html; charset=utf-8" : "text/plain; charset=utf-8",
                    "cache-control": "no-store",
                },
            },
        );
        return withStandardHeaders(response, resolveRobotsTag(hostname, pathname) ?? "noindex");
    }

    const redirect = localeRedirect(request, url);
    if (redirect) return redirect;

    const publicPage = await servePublicPage(request, env, url);
    if (publicPage) {
        return withStandardHeaders(publicPage, resolveRobotsTag(hostname, pathname));
    }

    // 静的アセットを取得
    const response = await env.ASSETS.fetch(request);
    if (response.status !== 404) {
        return withStandardHeaders(response, resolveRobotsTag(hostname, pathname));
    }

    // /assets/* は run_worker_first で外しているので通常はここに来ない。外し忘れたときも、欠けた
    // ハッシュ付きファイルに index.html を返さない（デプロイ後の古い画面の自動再読み込みが 404 を見ている）
    if (pathname.startsWith("/assets/")) {
        return new Response("Not Found", {
            status: 404,
            headers: { "cache-control": "no-store" },
        });
    }

    // not_found_handling = "none" なので、画面のパスには SPA の index.html をここで返す
    if (request.method === "GET" || request.method === "HEAD") {
        const shell = await env.ASSETS.fetch(
            new Request(new URL("/", url.origin), {
                method: request.method,
                headers: request.headers,
            }),
        );
        return withStandardHeaders(shell, resolveRobotsTag(hostname, pathname));
    }
    return new Response("Method Not Allowed", {
        status: 405,
        headers: { allow: "GET, HEAD", "cache-control": "no-store" },
    });
}

export default {
    async fetch(request: Request, env: Env): Promise<Response> {
        const response = await handleRequest(request, env);
        // stg は API の応答 (限定公開ノートの JSON など) も検索に載せない。
        // 101 は WebSocket を保持した応答で、作り直すと接続を引き継げない
        if (
            !isStagingHost(new URL(request.url).hostname) ||
            response.status === 101 ||
            response.headers.has("X-Robots-Tag")
        ) {
            return response;
        }
        return withRobotsTag(response, "noindex, nofollow");
    },
};
