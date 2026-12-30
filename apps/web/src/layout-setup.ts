import { type BrowserContext, type Page, test } from "@playwright/test";
import { installLocalLayoutRoutes } from "./layout-local";

export const localOnly = process.env.LAYOUT_LOCAL_ONLY === "1";

/** CI と同じ条件のとき、外への通信を遮る。アプリの画面を開く `*.layout.ts` の先頭で 1 回呼ぶ。 */
export function installLayoutHooks(): void {
    if (!localOnly) return;
    const stopRoutes = new WeakMap<BrowserContext, () => Promise<void>>();
    test.beforeEach(async ({ context, baseURL, offline }) => {
        stopRoutes.set(context, await installLocalLayoutRoutes(context, baseURL ?? "", offline));
    });
    test.afterEach(async ({ context }) => {
        await stopRoutes.get(context)?.();
    });
}

/** 対局の記録の一覧 (API の応答)。公開の一覧には公開の記録だけを返す */
function gameListFixture(publicOnly: boolean) {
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
