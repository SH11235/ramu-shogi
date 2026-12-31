import { createMemoryHistory, createRouter } from "@tanstack/react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { USAGE_ROUTES } from "../worker/usage-events";
import { readReturnPathFromSearch } from "./lib/loginReturn";
import { router as appRouter } from "./router";

let router = appRouter;

const load = async (url: string) => {
    router = createRouter({
        ...appRouter.options,
        history: createMemoryHistory({ initialEntries: [url] }),
    });
    await router.load();
    return router.state.location;
};

describe("router: マイ棋譜", () => {
    afterEach(() => vi.unstubAllGlobals());

    it("取得に失敗しても画面を開き、一覧の切り替えでは取り直さず、開き直せば取り直す", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        const fetch = vi.fn().mockImplementation(async () => new Response(null, { status: 500 }));
        vi.stubGlobal("fetch", fetch);
        await load("/games");
        const loaderData = () => router.state.matches.at(-1)?.loaderData;
        expect(loaderData()).toMatchObject({ needsAuth: false, accountFailed: true });
        const requests = () => fetch.mock.calls.filter(([url]) => url === "/api/games").length;
        expect(requests()).toBe(1);

        await router.navigate({ to: "/games", search: { from: "local" }, replace: true });
        expect(router.state.location.search).toEqual({ from: "local" });
        expect(requests()).toBe(1);

        await router.navigate({ to: "/privacy" });
        await router.navigate({ to: "/games" });
        expect(requests()).toBe(2);
    });
});

describe("router: rshogi viewer", () => {
    it("廃止した進行中一覧 /rshogi-viewer/live は一覧の進行中の側へ送る", async () => {
        const location = await load("/rshogi-viewer/live");
        expect(location.pathname).toBe("/rshogi-viewer");
        expect(location.searchStr).toBe("?live=1");
    }, 15_000);

    it("単局の観戦ページ /rshogi-viewer/live/$gameId は残す", () => {
        expect(router.matchRoutes("/rshogi-viewer/live/game-1").at(-1)?.routeId).toBe(
            "/rshogi-viewer/live/$gameId",
        );
        expect(router.routesByPath["/rshogi-viewer/live/$gameId"].options.loader).toBeUndefined();
    });

    it("絞り込み条件をクエリから読む", async () => {
        const loadSearch = async (url: string) => {
            const location = await load(url);
            expect(location.pathname).toBe("/rshogi-viewer");
            return router.state.matches.at(-1)?.search;
        };

        expect(await loadSearch("/rshogi-viewer?event=WCSC36&venue=floodgate")).toEqual({
            event: "WCSC36",
            venue: "floodgate",
        });
        expect(await loadSearch("/rshogi-viewer")).toEqual({});
    });

    it("数値や真偽値に見えるイベント名も文字列として読み、引用符なしで書き戻す", async () => {
        for (const event of ["2026", "true", "1.0", "null"]) {
            await load(`/rshogi-viewer?event=${event}`);
            expect(router.state.matches.at(-1)?.search).toEqual({ event });
        }

        await load("/rshogi-viewer");
        await router.navigate({ to: "/rshogi-viewer", search: { event: "2026" } });
        expect(router.state.location.searchStr).toBe("?event=2026");
        expect(router.state.matches.at(-1)?.search).toEqual({ event: "2026" });

        await router.navigate({
            to: "/rshogi-viewer",
            search: { event: "サンプル大会", venue: "other" },
        });
        expect(decodeURIComponent(router.state.location.searchStr)).toBe(
            "?event=サンプル大会&venue=other",
        );
    });
});

describe("router: 公開棋譜の一覧", () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it("取得に失敗しても一覧の画面を開き、失敗したことだけを渡す", async () => {
        vi.stubGlobal(
            "fetch",
            vi.fn(async () => new Response(null, { status: 503 })),
        );
        const location = await load("/public/games");
        expect(location.pathname).toBe("/public/games");
        const match = router.state.matches.at(-1);
        expect(match?.status).toBe("success");
        expect(match?.loaderData).toEqual({ games: [], nextCursor: null, failed: true });
    });
});

describe("router: ログイン後の戻り先", () => {
    const GAME_ID = "11111111-2222-4333-8444-555555555555";

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    const stubUnauthorized = (): void => {
        vi.stubGlobal(
            "fetch",
            vi.fn(async () => new Response(JSON.stringify({ error: {} }), { status: 401 })),
        );
    };

    it("以前の検討ページの URL は棋譜の詳細へ送り、未ログインならそこを戻り先にしてログインへ送る", async () => {
        stubUnauthorized();

        const location = await load(`/games/${GAME_ID}/review`);

        expect(location.pathname).toBe("/auth");
        expect(readReturnPathFromSearch(location.searchStr)).toBe(`/games/${GAME_ID}`);
    });

    it("棋譜の詳細ページも同じ", async () => {
        stubUnauthorized();

        const location = await load(`/games/${GAME_ID}`);

        expect(location.pathname).toBe("/auth");
        expect(readReturnPathFromSearch(location.searchStr)).toBe(`/games/${GAME_ID}`);
    });

    it("ログインの画面は、戻り先とユーザー名設定の指定をクエリに保つ", async () => {
        await load("/auth?setup=username&next=%2Fstudies%2Fabc%3Fa%3D1%23h");
        expect(router.state.matches.at(-1)?.search).toEqual({
            setup: "username",
            next: "/studies/abc?a=1#h",
        });

        await router.navigate({ to: "/auth", search: { next: "/rshogi-viewer?event=2026" } });
        expect(readReturnPathFromSearch(router.state.location.searchStr)).toBe(
            "/rshogi-viewer?event=2026",
        );
    });

    it("戻り先（クエリとハッシュつき）を履歴へ積むと、そのページへ遷移する", async () => {
        await load("/auth?setup=username&next=%2Frshogi-viewer%3Fevent%3DWCSC36%23list");
        const returnPath = readReturnPathFromSearch(router.state.location.searchStr);
        expect(returnPath).toBe("/rshogi-viewer?event=WCSC36#list");

        router.history.push(returnPath ?? "/");
        await router.load();

        expect(router.state.location.pathname).toBe("/rshogi-viewer");
        expect(router.state.matches.at(-1)?.search).toEqual({ event: "WCSC36" });
        expect(router.state.location.hash).toBe("list");
    });
});

describe("router: 利用状況のイベント", () => {
    it("Worker が受け付けるルートの型は、router のルートと一致する", () => {
        expect([...USAGE_ROUTES].sort()).toEqual(Object.keys(router.routesByPath).sort());
    });
});
