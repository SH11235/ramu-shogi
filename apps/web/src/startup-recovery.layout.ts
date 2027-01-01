import { fileURLToPath } from "node:url";
import { expect, type Page, type Route, test } from "@playwright/test";
import type * as I18n from "@shogi/i18n";
import type * as SeoCatalogs from "@shogi/i18n/seo";
import { createServer } from "vite";
import { workspaceAliases } from "../../../tooling/workspace-aliases";
import { SIZES } from "./layout-fit";
import { answerOnline, routeApi, setOffline } from "./layout-setup";
import type * as PrerenderHtml from "./seo/prerender-html";
import type * as RouteMeta from "./seo/route-meta";

// 開発サーバーは /assets/ を配らず、index.html にも回復のスクリプトを入れないので、ビルドした画面で確かめる
test.skip(
    process.env.LAYOUT_LOCAL_ONLY !== "1" && process.env.LAYOUT_BASE_URL === undefined,
    "ビルドした画面だけで動く",
);

// 配備した環境は、ブラウザの言語に合わせた表示を返す
test.use({ locale: "ja-JP" });
test.beforeEach(({ context }) => answerOnline(context));

/** `misses` 回目までのページの読み込みで、`file` に当たるアセットを 404 にする */
async function missAssets(page: Page, file: RegExp, misses: number): Promise<() => number> {
    let loads = 0;
    page.on("request", (request) => {
        if (request.isNavigationRequest() && request.frame() === page.mainFrame()) loads++;
    });
    await page.route(file, (route) =>
        loads <= misses ? route.fulfill({ status: 404, body: "Not Found" }) : route.continue(),
    );
    return () => loads;
}

for (const [name, file] of [
    ["起動用の JS", /\/assets\/index-[^/]+\.js$/],
    ["起動用の JS が読む JS", /\/assets\/app-core-[^/]+\.js$/],
    ["起動用の CSS", /\/assets\/app-shell-[^/]+\.css$/],
    ["辞書", /\/assets\/catalog\.ja-[^/]+\.js$/],
    ["画面の JS", /\/assets\/PrivacyPage-[^/]+\.js$/],
] as const) {
    test(`${name}が 2 回続けて 404 でも、読み直して開く`, async ({ page }) => {
        const loads = await missAssets(page, file, 2);
        await page.goto("/privacy");
        // CSS だけが欠けた画面は開けてしまうので、読み直しが済むのを先に待つ
        await expect.poll(loads).toBe(3);
        await expect(page.getByRole("heading", { name: "1. はじめに" })).toBeVisible();
    });
}

test("画面の JS がずっと 404 なら、読み直しを止めてエラーを出す", async ({ page }) => {
    await page.clock.install();
    const loads = await missAssets(
        page,
        /\/assets\/PrivacyPage-[^/]+\.js$/,
        Number.POSITIVE_INFINITY,
    );
    await page.goto("/privacy");
    const reloadButton = page.getByRole("button", { name: "再読み込み" });
    await expect(async () => {
        await page.clock.runFor(20_000);
        await expect(reloadButton).toBeVisible({ timeout: 500 });
    }).toPass();
    expect(loads()).toBe(7);
    await page.clock.runFor(60_000);
    expect(loads()).toBe(7);
});

test("読み直しを待つ間に移った先の JS も 404 なら、移った先を読み直して開く", async ({ page }) => {
    const loads = await missAssets(
        page,
        /\/assets\/(DogSoundsPage|RshogiViewerListPage)-[^/]+\.js$/,
        4,
    );
    const missedTarget: string[] = [];
    page.on("response", (response) => {
        if (response.status() === 404 && response.url().includes("RshogiViewerListPage"))
            missedTarget.push(response.url());
    });
    // 配備した環境の公開ページは、待つ間 Worker の本文のままで「観戦」が無い。本文の無い画面から始める
    await page.goto("/dog-sounds");
    // 4 回目の失敗のあとは次の読み直しまで 4 秒あり、その間に移る。移った先の失敗も 4 秒待つ
    await expect.poll(loads, { timeout: 15_000 }).toBe(4);
    await page.getByRole("link", { name: "観戦", exact: true }).first().click();
    await expect(page).toHaveURL(/\/rshogi-viewer/);
    await expect.poll(() => missedTarget.length).toBeGreaterThan(0);
    await expect(page.getByText("読み込み中...")).toHaveCount(0, { timeout: 20_000 });
    await expect(page.getByRole("button", { name: "再読み込み" })).toHaveCount(0);
    expect(loads()).toBe(5);
});

test("裏で読む JS がずっと 404 でも、使えている画面は 1 回しか読み直さない", async ({ page }) => {
    await page.route("**/api/auth/session", (route) =>
        route.fulfill({ json: { authenticated: false, user: null } }),
    );
    await page.clock.install();
    const loads = await missAssets(
        page,
        /\/assets\/studySync-[^/]+\.js$/,
        Number.POSITIVE_INFINITY,
    );
    await page.goto("/privacy");
    await expect.poll(loads).toBe(2);
    await expect(page.getByRole("heading", { name: "1. はじめに" })).toBeVisible();
    await page.clock.runFor(60_000);
    expect(loads()).toBe(2);
});

test("裏で読む JS が欠けてサーバーの答えを待つ間に別の画面へ移ったら、書きかけの入力を消さない", async ({
    page,
    baseURL,
}) => {
    await routeApi(page, baseURL ?? "");
    await page.route("**/api/auth/session", (route) =>
        route.fulfill({ json: { authenticated: false, user: null } }),
    );
    const loads = await missAssets(
        page,
        /\/assets\/studySync-[^/]+\.js$/,
        Number.POSITIVE_INFINITY,
    );
    let answer: () => void = () => {};
    const held = new Promise<void>((resolve) => {
        answer = resolve;
    });
    await page.route("**/assets/**", async (route) => {
        if (route.request().method() !== "HEAD") return route.fallback();
        await held;
        await route.fulfill({ status: 200 });
    });
    const asked = page.waitForRequest((request) => request.method() === "HEAD");
    await page.goto("/privacy");
    await asked;
    await page.getByRole("button", { name: "メニュー" }).click();
    await page.locator('a[href$="/online"]').first().click();
    const input = page.locator("#join-room-id");
    await input.fill("書きかけ");
    const answered = page.waitForEvent("requestfinished", (request) => request.method() === "HEAD");
    answer();
    await answered;
    await page.waitForTimeout(1_000);
    await expect(input).toHaveValue("書きかけ");
    expect(loads()).toBe(1);
});

test("圏外と分かる前に通信が切れて裏で読む JS が欠けても、使えている画面を消さない", async ({
    page,
}) => {
    let answerSession: () => void = () => {};
    const held = new Promise<void>((resolve) => {
        answerSession = resolve;
    });
    await page.route("**/api/auth/session", async (route) => {
        await held;
        await route.fulfill({ json: { authenticated: false, user: null } });
    });
    let loads = 0;
    page.on("request", (request) => {
        if (request.isNavigationRequest() && request.frame() === page.mainFrame()) loads++;
    });
    await page.goto("/privacy");
    const heading = page.getByRole("heading", { name: "1. はじめに" });
    await expect(heading).toBeVisible();
    await page.route(
        (url) => !url.pathname.startsWith("/api/"),
        (route) => route.abort("internetdisconnected"),
    );
    const missed = page.waitForEvent("requestfailed", (request) =>
        /\/assets\/studySync-/.test(request.url()),
    );
    const askedServer = page.waitForEvent(
        "requestfailed",
        (request) => request.method() === "HEAD",
    );
    answerSession();
    await missed;
    await askedServer;
    await expect(heading).toBeVisible();
    expect(loads).toBe(1);
});

const WASM = /\/assets\/engine_wasm_bg-[^/]+\.wasm$/;

/** 別の画面 (プライバシーポリシー) を開き、続きから指す対局を選んだ状態にする */
async function chooseSavedGame(page: Page): Promise<void> {
    await page.goto("/privacy");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.evaluate(() => {
        const time = { mainMs: 600_000, byoyomiMs: 0, incrementMs: 0, enabled: true };
        const both = <T>(value: T) => ({ sente: value, gote: value });
        const record = {
            id: "game-a",
            startedAt: 1,
            startSfen: "startpos",
            moves: [{ usi: "7g7f" }, { usi: "3c3d" }],
            startPly: 0,
            sides: both({ role: "human" }),
            players: both("あなた"),
            nnue: both({ presetKey: null, nnueId: null }),
            timeSettings: both(time),
            searchLimits: both({ kind: "clock" }),
            engineThreads: both(0),
            clocks: both({ mainMs: 600_000, byoyomiMs: 0 }),
            hintCount: 0,
            result: null,
        };
        localStorage.setItem(
            "ramu-local-game:game-a",
            JSON.stringify({ v: 1, record, updatedAt: Date.now() }),
        );
        sessionStorage.setItem("ramu-resume-game", "game-a");
    });
}

const openPlay = (page: Page) => page.locator('a[href$="/play"]').first().click();
const pauseButton = (page: Page) => page.getByRole("button", { name: "一時停止" }).first();
const startButton = (page: Page) => page.getByRole("button", { name: "対局開始" }).first();

test("Wasm が続けて 404 でも、一覧で選んだ対局を続きから始める", async ({ page }) => {
    await chooseSavedGame(page);
    const loads = await missAssets(page, WASM, 1);
    await openPlay(page);
    await expect.poll(loads).toBe(2);
    await expect(pauseButton(page)).toBeVisible();
    // 始めた後は指定を消し、次に開いたときに勝手に始めない
    expect(await page.evaluate(() => sessionStorage.getItem("ramu-resume-game"))).toBeNull();
});

for (const prefix of ["", "/en"]) {
    test(`Wasm が続けて 404 でも、引き継いだ局面を読み込む (${prefix || "/"})`, async ({
        page,
    }) => {
        await page.goto(`${prefix}/privacy`);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await page.evaluate(() =>
            sessionStorage.setItem(
                "ramu_review_kifu",
                JSON.stringify({ sfen: "startpos", moves: ["7g7f", "3c3d"] }),
            ),
        );
        const loads = await missAssets(page, WASM, 1);
        await openPlay(page);
        await expect.poll(loads).toBe(2);
        await expect(page.locator("#play-setup-start-position")).toHaveValue("custom");
        // 読み込んだ後は消し、次に開いたときに前の局面を出さない
        expect(await page.evaluate(() => sessionStorage.getItem("ramu_review_kifu"))).toBeNull();
    });
}

test("対局の画面が開く前に別の画面へ移ったら、選んだ対局を後で勝手に始めない", async ({ page }) => {
    await chooseSavedGame(page);
    const loads = await missAssets(page, /\/assets\/App-[^/]+\.js$/, 2);
    await openPlay(page);
    // 3 回目の失敗のあとは次の読み直しまで 2 秒あり、その間に移る
    await expect.poll(loads).toBe(2);
    await page.getByRole("link", { name: "観戦", exact: true }).first().click();
    await expect(page).toHaveURL(/\/rshogi-viewer/);
    await page.unroute(/\/assets\/App-[^/]+\.js$/);
    await page.reload();
    await openPlay(page);
    await expect(startButton(page)).toBeEnabled();
    await expect(pauseButton(page)).toHaveCount(0);
});

test("盤の準備の前に URL で別のページを開いたら、選んだ対局を後で勝手に始めない", async ({
    page,
}) => {
    await chooseSavedGame(page);
    await page.route(WASM, () => {});
    const waitingForWasm = page.waitForRequest(WASM);
    await openPlay(page);
    await waitingForWasm;
    await page.goto("about:blank");
    await page.unroute(WASM);
    await page.goto("/play");
    await expect(startButton(page)).toBeEnabled();
    await expect(pauseButton(page)).toHaveCount(0);
});

// 移った先の待ち画面が出ても、元の画面は隠れて残り、戻るとそのまま出てくる
for (const pending of [false, true]) {
    test(`読み直しを待つ間に別の画面へ移りかけて、待ち画面が${pending ? "出た後" : "出る前"}に戻っても、読み直して開く`, async ({
        page,
    }) => {
        const loads = await missAssets(page, WASM, 4);
        await page.route(/\/assets\/RshogiViewerListPage-[^/]+\.js$/, () => {});
        await page.goto("/privacy");
        await openPlay(page);
        // 4 回目の失敗のあとは次の読み直しまで 4 秒ある
        await expect.poll(loads, { timeout: 15_000 }).toBe(4);
        await page.waitForFunction(() => document.documentElement.dataset.staleReload);
        await page.getByRole("link", { name: "観戦", exact: true }).first().click();
        await page.waitForFunction(() => !document.documentElement.dataset.staleReload);
        if (pending) await expect(page.getByText("読み込み中...", { exact: true })).toBeVisible();
        await page.goBack();
        await expect.poll(loads, { timeout: 15_000 }).toBe(5);
        await expect(startButton(page)).toBeEnabled({ timeout: 15_000 });
    });
}

test("読み直しを待つ間に別の画面へ移りかけて、圏外で戻っても、通信が戻ると読み直して開く", async ({
    page,
}) => {
    const loads = await missAssets(page, WASM, 4);
    await page.route(/\/assets\/RshogiViewerListPage-[^/]+\.js$/, () => {});
    await page.goto("/privacy");
    await openPlay(page);
    // 4 回目の失敗のあとは次の読み直しまで 4 秒ある
    await expect.poll(loads, { timeout: 15_000 }).toBe(4);
    await page.waitForFunction(() => document.documentElement.dataset.staleReload);
    await page.getByRole("link", { name: "観戦", exact: true }).first().click();
    await page.waitForFunction(() => !document.documentElement.dataset.staleReload);
    await setOffline(page, true);
    await page.goBack();
    await expect(page).toHaveURL(/\/play$/);
    // 圏外の間は、読み直してブラウザのエラー画面にしない
    await page.waitForTimeout(5_000);
    expect(loads()).toBe(4);
    await setOffline(page, false);
    await expect.poll(loads, { timeout: 15_000 }).toBe(5);
    await expect(startButton(page)).toBeEnabled({ timeout: 15_000 });
});

test("起動用の JS がずっと 404 なら、読み直しを止めて伝える", async ({ page }) => {
    await page.clock.install();
    const loads = await missAssets(page, /\/assets\/index-[^/]+\.js$/, Number.POSITIVE_INFINITY);
    await page.goto("/privacy");
    const failure = page.getByRole("alert");
    await expect(async () => {
        await page.clock.runFor(20_000);
        await expect(failure).toBeVisible({ timeout: 500 });
    }).toPass();
    expect(loads()).toBe(7);
    await page.clock.runFor(60_000);
    expect(loads()).toBe(7);
});

/** Worker と同じく、公開ページの本文を HTML の #root に書き込む関数を作る */
async function loadWorkerBody(): Promise<(shell: string, path: string) => string | null> {
    // Playwright は訳文の JSON を読めないので、Vite で読む
    const vite = await createServer({
        configFile: false,
        appType: "custom",
        logLevel: "error",
        optimizeDeps: { noDiscovery: true },
        resolve: { alias: workspaceAliases },
        server: { middlewareMode: true, ws: false, watch: null },
    });
    const load = <T>(path: string) =>
        vite.ssrLoadModule(fileURLToPath(new URL(path, import.meta.url))) as Promise<T>;
    try {
        const i18n = "../../../packages/i18n/src";
        const { createTranslator } = await load<typeof I18n>(`${i18n}/index.ts`);
        const { seoCatalog } = await load<typeof SeoCatalogs>(`${i18n}/seo-catalogs.ts`);
        const { resolvePublicRouteMeta } = await load<typeof RouteMeta>("./seo/route-meta.ts");
        const { renderPublicPageHtml } =
            await load<typeof PrerenderHtml>("./seo/prerender-html.ts");
        const translator = createTranslator("ja", seoCatalog("ja"));
        return (shell, path) => {
            const meta = resolvePublicRouteMeta(path, translator);
            return meta && renderPublicPageHtml(shell, meta, translator);
        };
    } finally {
        await vite.close();
    }
}

/** 配備した環境は Worker が本文を入れて返すので、その応答のまま確かめる */
const servedByWorker =
    process.env.LAYOUT_BASE_URL !== undefined &&
    !["localhost", "127.0.0.1"].includes(new URL(process.env.LAYOUT_BASE_URL).hostname);

let withWorkerBody: Awaited<ReturnType<typeof loadWorkerBody>>;
test.beforeAll(async () => {
    if (!servedByWorker) withWorkerBody = await loadWorkerBody();
});

async function serveWorkerBody(page: Page, path: string): Promise<void> {
    if (servedByWorker) return;
    await page.route(
        (url) => url.pathname === path,
        async (route) => {
            const body = withWorkerBody(await (await route.fetch()).text(), path);
            if (!body) throw new Error(`公開ページではない: ${path}`);
            await route.fulfill({ body, contentType: "text/html" });
        },
    );
}

const headingBox = (page: Page) =>
    page.locator("h1").evaluate((heading) => {
        const { x, y } = heading.getBoundingClientRect();
        return { x, y };
    });

for (const [path, file] of [
    ["/privacy", "PrivacyPage"],
    ["/nnue", "NnueFilesPage"],
    ["/public/games", "PublicGamesPage"],
    ["/rshogi-viewer", "RshogiViewerListPage"],
    ["/rshogi-viewer/players", "RshogiPlayerRankingPage"],
    ["/play", "App"],
] as const) {
    for (const size of ["pc", "sp"] as const) {
        test(`遅い通信でも、公開の本文から画面へ 1 回で替わる ${path} ${size}`, async ({
            page,
            baseURL,
        }) => {
            await page.setViewportSize(SIZES[size]);
            await routeApi(page, baseURL ?? "");
            await serveWorkerBody(page, path);
            const slow = async (route: Route) => {
                await new Promise((resolve) => setTimeout(resolve, 1500));
                await route.fallback();
            };
            await page.route(new RegExp(`/${file}(-[^/]+\\.js|\\.tsx)(\\?|$)`), slow);
            await page.route(/\/api\/public\/games/, slow);
            await page.addInitScript(() => {
                const seen = { empty: 0, loading: 0 };
                Object.assign(window, { seen });
                new MutationObserver(() => {
                    const root = document.getElementById("root");
                    if (!root) return;
                    if (!root.hasChildNodes()) seen.empty += 1;
                    if (document.querySelector("main > [role=status]")) seen.loading += 1;
                }).observe(document, { childList: true, subtree: true });
            });

            await page.goto(path, { waitUntil: "commit" });
            await page.getByRole("heading", { level: 1 }).waitFor();
            // 開発サーバーは CSS を JS で入れるので、当たるまで待つ
            await page.waitForFunction(() => getComputedStyle(document.body).marginLeft === "0px");
            const before = await headingBox(page);
            // 帯の「メニュー」は画面の側だけにある
            await page.getByRole("banner").getByRole("button", { name: "メニュー" }).waitFor();
            expect(
                await page.evaluate(() => (window as unknown as { seen: unknown }).seen),
            ).toEqual({ empty: 0, loading: 0 });

            // 対局の設定は見出しが盤の横にある。スマートフォンでは、どちらの画面も見出しが読み上げだけになる
            if (path === "/play" || (path === "/nnue" && size === "sp")) return;
            const after = await headingBox(page);
            expect(Math.abs(after.x - before.x)).toBeLessThanOrEqual(2);
            expect(Math.abs(after.y - before.y)).toBeLessThanOrEqual(2);
        });
    }
}

test("画面の JS が無くて読み直しを待つ間も、公開の本文を残す", async ({ page }) => {
    await serveWorkerBody(page, "/privacy");
    const loads = await missAssets(page, /\/assets\/PrivacyPage-[^/]+\.js$/, 3);
    await page.goto("/privacy");
    // 3 回目の失敗のあとは次の読み直しまで 2 秒ある
    await expect.poll(loads).toBe(3);
    await page.waitForFunction(() => document.documentElement.dataset.staleReload);
    await expect(page.getByRole("button", { name: "メニュー" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "ラム将棋のトップ" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "1. はじめに" })).toBeVisible({
        timeout: 15_000,
    });
});
