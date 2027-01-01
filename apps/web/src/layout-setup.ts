import { type BrowserContext, type Page, type Route, test } from "@playwright/test";
import { installLocalLayoutRoutes } from "./layout-local";

export const localOnly = process.env.LAYOUT_LOCAL_ONLY === "1";

/**
 * CI は外につながらないネットワークの中で動かすので、ブラウザは常に圏外と答える。
 * つながっている端末と同じ画面を確かめるため、`setOffline` で切るまではつながっていると答えさせる。
 */
export async function answerOnline(context: BrowserContext): Promise<void> {
    if (!localOnly) return;
    await context.addInitScript(() => {
        Object.defineProperty(Navigator.prototype, "onLine", {
            configurable: true,
            get: () => !("layoutOffline" in window),
        });
    });
}

const failAsOffline = (route: Route) => route.abort("internetdisconnected");

/** 開いている画面の通信を切るか戻す。試験が代わりに応える通信も切れるよう、`context.setOffline` の代わりに呼ぶ。 */
export async function setOffline(page: Page, offline: boolean): Promise<void> {
    const answer = () =>
        page.evaluate((offline) => {
            if (offline) Object.assign(window, { layoutOffline: true });
            else Reflect.deleteProperty(window, "layoutOffline");
            window.dispatchEvent(new Event(offline ? "offline" : "online"));
        }, offline);
    if (offline) {
        // 圏外と答える前に裏の読み込みが失敗すると、画面が自分で読み直して消える
        if (localOnly) await answer();
        await page.context().setOffline(true);
        await page.route("**/*", failAsOffline);
    } else {
        await page.unroute("**/*", failAsOffline);
        await page.context().setOffline(false);
        if (localOnly) await answer();
    }
}

/** CI と同じ条件のとき、外への通信を遮る。アプリの画面を開く `*.layout.ts` の先頭で 1 回呼ぶ。 */
export function installLayoutHooks(): void {
    if (!localOnly) return;
    const stopRoutes = new WeakMap<BrowserContext, () => Promise<void>>();
    test.beforeEach(async ({ context, baseURL, offline }) => {
        await answerOnline(context);
        stopRoutes.set(context, await installLocalLayoutRoutes(context, baseURL ?? "", offline));
    });
    test.afterEach(async ({ context }) => {
        await stopRoutes.get(context)?.();
    });
}

/** 対局の記録の一覧 (API の応答)。公開の一覧には公開の記録だけを返す */
export function gameListFixture(publicOnly: boolean) {
    const participants = (b: string, w: string) => [
        { seat: "b", userId: null, displayNameSnapshot: b },
        { seat: "w", userId: null, displayNameSnapshot: w },
    ];
    return {
        games: [
            {
                id: "00000000-0000-4000-8000-000000000001",
                roomId: null,
                source: "csa_relay",
                visibility: "public",
                publicId: "layout-room-1765000000000",
                status: "finished",
                result: { winner: "b", reason: "resign" },
                participants: participants("RAMU", "Long Opponent Name For Layout"),
                createdAt: "2026-12-01T09:00:00.000Z",
                finishedAt: "2026-12-01T10:30:00.000Z",
            },
            {
                id: "00000000-0000-4000-8000-000000000002",
                roomId: null,
                source: "online_room",
                visibility: "unlisted",
                publicId: null,
                status: "aborted",
                result: null,
                participants: participants("guest", "RAMU"),
                createdAt: "2026-12-02T09:00:00.000Z",
                finishedAt: null,
            },
        ].filter((game) => !publicOnly || game.visibility === "public"),
        nextCursor: null,
    };
}

/**
 * API は開発サーバーとは別のプロセスで動くので、どの機械でも同じ画面になるよう試験の中で答える。
 * 一覧を描く画面は一覧を返し、ほかは 404 (アプリはバックエンドの無い未ログインとして扱う) にする
 */
export async function routeApi(page: Page, baseURL: string): Promise<void> {
    const origin = new URL(baseURL).origin;
    // 後から足した route が先に当たる
    await page.route(
        (url) => url.origin === origin && url.pathname.startsWith("/api/"),
        (route) => route.fulfill({ status: 404, json: { error: "not_found" } }),
    );
    await page.route(
        (url) =>
            (!localOnly || url.origin === origin) && /\/api\/(public\/)?games$/.test(url.pathname),
        (route) =>
            route.fulfill({
                json: gameListFixture(route.request().url().includes("/api/public/")),
            }),
    );
}
