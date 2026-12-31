import { createMemoryHistory, createRouter, Outlet, RouterProvider } from "@tanstack/react-router";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const fetchRshogiPlayerList = vi.fn();

vi.mock("@shogi/match-client", () => ({ fetchRshogiPlayerList }));
vi.mock("../../AppProviders", () => ({ AppProviders: () => <Outlet /> }));
vi.mock("../../components/HeaderNav", () => ({ HeaderNav: () => null }));
vi.mock("../../components/PageHeader", () => ({ PageHeader: () => null }));
vi.mock("../../components/PageContainer", () => ({
    PageContainer: ({ children }: { children: ReactNode }) => <main>{children}</main>,
}));

vi.mock("./RshogiPlayerDetailPage", () => ({ default: () => <h1>選手詳細</h1> }));

const { router } = await import("../../router");

async function showRanking(path = "/rshogi-viewer/players") {
    const testRouter = createRouter({
        ...router.options,
        history: createMemoryHistory({ initialEntries: [path] }),
        defaultPendingMinMs: 0,
    });
    await testRouter.load();
    render(<RouterProvider router={testRouter} />);
    return testRouter;
}

const rankingResponse = {
    players: [
        {
            playerId: "p_one",
            displayName: "銀将",
            rating: 1612.4,
            games: 12,
            wins: 8,
            losses: 3,
            draws: 1,
            lastPlayedAtMs: 1_777_392_877_244,
            legacy: false,
        },
        {
            playerId: "legacy_two",
            displayName: "桂馬",
            rating: 1490,
            games: 12,
            wins: 3,
            losses: 8,
            draws: 1,
            lastPlayedAtMs: 1_777_392_800_000,
            legacy: true,
        },
    ],
    page: 1,
    pageSize: 50,
    totalCount: 100,
    totalGames: 12,
    leader: {
        playerId: "p_one",
        displayName: "銀将",
        rating: 1612.4,
        games: 12,
        wins: 8,
        losses: 3,
        draws: 1,
        lastPlayedAtMs: 1_777_392_877_244,
        legacy: false,
    },
};

describe("RshogiPlayerRankingPage", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        fetchRshogiPlayerList.mockImplementation((options: { page?: number }) =>
            Promise.resolve({ ...rankingResponse, page: options.page ?? 1 }),
        );
    });

    it("Elo順のレーティングと集計値を表示する", async () => {
        const testRouter = await showRanking();

        expect(screen.getByRole("heading", { name: "レーティング" })).toBeTruthy();
        expect(screen.getByText("集計対象")).toBeTruthy();
        expect(screen.getByText("名前")).toBeTruthy();
        expect((await screen.findAllByText("銀将")).length).toBe(2);
        expect(screen.getByText("桂馬")).toBeTruthy();
        expect(screen.getByText("1,612")).toBeTruthy();
        expect(screen.getByText("レート")).toBeTruthy();
        expect(screen.getByText("旧記録")).toBeTruthy();
        expect(screen.getByText(/旧記録.*名前だけ/)).toBeTruthy();
        expect(screen.getByText("12", { selector: "section > div > strong" })).toBeTruthy();
        expect(fetchRshogiPlayerList).toHaveBeenCalledWith(
            expect.objectContaining({
                baseUrl: "https://example.test/rshogi",
                page: 1,
                pageSize: 50,
            }),
        );
        expect(screen.getAllByText(/2026\/\d{2}\/\d{2}/)).toHaveLength(2);

        fireEvent.click(screen.getByRole("button", { name: "下位 →" }));
        await waitFor(() =>
            expect(fetchRshogiPlayerList).toHaveBeenLastCalledWith(
                expect.objectContaining({ page: 2, pageSize: 50 }),
            ),
        );
        const list = screen.getByRole("list", { name: "レーティング一覧" });
        await waitFor(() => expect(list.getAttribute("start")).toBe("51"));
        expect(screen.getByText("51").className).not.toContain("text-wafuu-shu");
        fireEvent.click(screen.getByRole("link", { name: /51.*銀将/ }));
        await screen.findByRole("heading", { name: "選手詳細" });
        act(() => testRouter.history.back());
        await waitFor(() =>
            expect(
                screen.getByRole("list", { name: "レーティング一覧" }).getAttribute("start"),
            ).toBe("51"),
        );
        expect(screen.getByRole("link", { name: /51.*銀将/ })).toBe(document.activeElement);
    });

    it("複数のランキング履歴にそれぞれ選んだ選手を戻す", async () => {
        const testRouter = await showRanking();
        fireEvent.click(await screen.findByRole("link", { name: /01.*銀将/ }));
        await screen.findByRole("heading", { name: "選手詳細" });
        await act(() => testRouter.navigate({ to: "/rshogi-viewer/players", search: { page: 2 } }));
        const second = await screen.findByRole("link", { name: /52.*桂馬/ });
        expect(document.activeElement).not.toBe(second);
        fireEvent.click(second);
        await screen.findByRole("heading", { name: "選手詳細" });
        act(() => testRouter.history.back());
        expect(await screen.findByRole("link", { name: /52.*桂馬/ })).toBe(document.activeElement);
        act(() => testRouter.history.go(-2));
        expect(await screen.findByRole("link", { name: /01.*銀将/ })).toBe(document.activeElement);
    });

    it("下位ページの取得失敗時は成功済みページを表示して再試行できる", async () => {
        await showRanking();
        await screen.findByText("桂馬");

        fetchRshogiPlayerList.mockRejectedValueOnce(new Error("page unavailable"));
        fireEvent.click(screen.getByRole("button", { name: "下位 →" }));

        expect((await screen.findByRole("alert")).textContent).toBe(
            "ランキングの取得に失敗しました",
        );
        expect(screen.getByRole("list", { name: "レーティング一覧" }).getAttribute("start")).toBe(
            "1",
        );

        fireEvent.click(screen.getByRole("button", { name: "再試行" }));
        await waitFor(() =>
            expect(
                screen.getByRole("list", { name: "レーティング一覧" }).getAttribute("start"),
            ).toBe("51"),
        );
    });

    it("取得の失敗と再試行を繰り返しても履歴は増えず、出せたページから 1 回で前のページへ戻れる", async () => {
        const testRouter = await showRanking();
        await screen.findByText("桂馬");
        fetchRshogiPlayerList
            .mockRejectedValueOnce(new Error("page unavailable"))
            .mockRejectedValueOnce(new Error("page unavailable"));
        fireEvent.click(screen.getByRole("button", { name: "下位 →" }));
        fireEvent.click(await screen.findByRole("button", { name: "再試行" }));
        await waitFor(() => expect(fetchRshogiPlayerList).toHaveBeenCalledTimes(3));
        fireEvent.click(await screen.findByRole("button", { name: "再試行" }));
        const start = () =>
            screen.getByRole("list", { name: "レーティング一覧" }).getAttribute("start");
        await waitFor(() => expect(start()).toBe("51"));
        await waitFor(() => expect(testRouter.state.location.searchStr).toBe("?page=2"));
        expect(testRouter.history.length).toBe(2);
        expect(fetchRshogiPlayerList).toHaveBeenCalledTimes(4);

        act(() => testRouter.history.back());
        await waitFor(() => expect(start()).toBe("1"));
    });

    it("履歴で移ったページを取得できなければ、URL を出したままのページに合わせる", async () => {
        const testRouter = await showRanking("/rshogi-viewer/players?page=2");
        const row = await screen.findByRole("link", { name: /52.*桂馬/ });
        fetchRshogiPlayerList.mockRejectedValueOnce(new Error("page unavailable"));
        await act(() => testRouter.navigate({ to: "/rshogi-viewer/players" }));
        await screen.findByRole("alert");
        await waitFor(() => expect(testRouter.state.location.searchStr).toBe("?page=2"));
        expect(fetchRshogiPlayerList).toHaveBeenCalledTimes(2);

        fireEvent.click(row);
        await screen.findByRole("heading", { name: "選手詳細" });
        act(() => testRouter.history.back());
        expect(await screen.findByRole("link", { name: /52.*桂馬/ })).toBe(document.activeElement);
    });

    it("押したページが無くなっていたら、残っている最後のページを開く", async () => {
        const total = (totalCount: number) => (options: { page?: number }) =>
            Promise.resolve({ ...rankingResponse, page: options.page ?? 1, totalCount });
        fetchRshogiPlayerList.mockImplementation(total(200));
        const testRouter = await showRanking("/rshogi-viewer/players?page=3");
        await screen.findByRole("link", { name: /101.*銀将/ });
        fetchRshogiPlayerList.mockImplementation(total(100));
        fireEvent.click(screen.getByRole("button", { name: "下位 →" }));
        await screen.findByRole("link", { name: /51.*銀将/ });
        await waitFor(() => expect(testRouter.state.location.searchStr).toBe("?page=2"));
        expect(testRouter.history.length).toBe(2);
    });

    it.each(["press", "history"] as const)(
        "%s で移ったページが無くなり、出しているページが最後になったら、取り直して次のページを押せなくする",
        async (by) => {
            const total = (totalCount: number) => (options: { page?: number }) =>
                Promise.resolve({ ...rankingResponse, page: options.page ?? 1, totalCount });
            fetchRshogiPlayerList.mockImplementation(total(101));
            const testRouter = await showRanking("/rshogi-viewer/players?page=2");
            await screen.findByText("2 / 3");
            fetchRshogiPlayerList.mockImplementation(total(100));
            if (by === "press") fireEvent.click(screen.getByRole("button", { name: "下位 →" }));
            else
                await act(() =>
                    testRouter.navigate({ to: "/rshogi-viewer/players", search: { page: 3 } }),
                );
            await screen.findByText("2 / 2");
            const next = screen.getByRole("button", { name: "下位 →" });
            await waitFor(() => expect(next.getAttribute("aria-disabled")).toBe("true"));
            await waitFor(() => expect(testRouter.state.location.searchStr).toBe("?page=2"));
            expect(fetchRshogiPlayerList).toHaveBeenCalledTimes(3);
        },
    );

    it("出しているページの取り直しに失敗しても、再試行で取り直せる", async () => {
        const total = (totalCount: number) => (options: { page?: number }) =>
            Promise.resolve({ ...rankingResponse, page: options.page ?? 1, totalCount });
        fetchRshogiPlayerList.mockImplementation(total(101));
        await showRanking("/rshogi-viewer/players?page=2");
        await screen.findByText("2 / 3");
        fetchRshogiPlayerList
            .mockImplementationOnce(total(100))
            .mockRejectedValueOnce(new Error("page unavailable"))
            .mockImplementation(total(100));
        fireEvent.click(screen.getByRole("button", { name: "下位 →" }));
        fireEvent.click(await screen.findByRole("button", { name: "再試行" }));
        await screen.findByText("2 / 2");
        expect(screen.queryByRole("alert")).toBeNull();
    });

    it("下位ページの取得に失敗しても、残った行を開いて戻るとその行に戻る", async () => {
        const testRouter = await showRanking();
        await screen.findByText("桂馬");
        fetchRshogiPlayerList.mockRejectedValueOnce(new Error("page unavailable"));
        fireEvent.click(screen.getByRole("button", { name: "下位 →" }));
        await screen.findByRole("alert");
        expect(testRouter.state.location.searchStr).toBe("");
        expect(screen.getByRole("button", { name: "再試行" })).toBeTruthy();
        expect(fetchRshogiPlayerList).toHaveBeenCalledTimes(2);

        fireEvent.click(screen.getByRole("link", { name: /02.*桂馬/ }));
        await screen.findByRole("heading", { name: "選手詳細" });
        act(() => testRouter.history.back());
        expect(await screen.findByRole("link", { name: /02.*桂馬/ })).toBe(document.activeElement);
    });

    it.each([
        ["押したページが届いて", "press"],
        ["履歴で移ったページを読めなくて", "history"],
    ] as const)("選手を開き始めた後に、%sも、一覧へ引き戻さない", async (_, by) => {
        const testRouter = await showRanking();
        await screen.findByText("桂馬");
        let respond: () => void = () => {};
        fetchRshogiPlayerList.mockImplementationOnce(
            () =>
                new Promise((resolve, reject) => {
                    respond = () =>
                        by === "press"
                            ? resolve({ ...rankingResponse, page: 2 })
                            : reject(new Error("page unavailable"));
                }),
        );
        if (by === "press") fireEvent.click(screen.getByRole("button", { name: "下位 →" }));
        else
            await act(() =>
                testRouter.navigate({ to: "/rshogi-viewer/players", search: { page: 2 } }),
            );
        await waitFor(() => expect(fetchRshogiPlayerList).toHaveBeenCalledTimes(2));
        await act(async () => {
            void testRouter.navigate({
                to: "/rshogi-viewer/players/$playerId",
                params: { playerId: "p_one" },
            });
            respond();
        });
        await screen.findByRole("heading", { name: "選手詳細" });
        expect(testRouter.state.location.pathname).toBe("/rshogi-viewer/players/p_one");
    });

    it("取得失敗をエラー表示する", async () => {
        fetchRshogiPlayerList.mockRejectedValueOnce(new Error("rating unavailable"));
        await showRanking("/rshogi-viewer/players?page=2");
        expect((await screen.findByRole("alert")).textContent).toContain(
            "ランキングの取得に失敗しました",
        );
        fireEvent.click(screen.getByRole("button", { name: "再試行" }));
        await waitFor(() =>
            expect(
                screen.getByRole("list", { name: "レーティング一覧" }).getAttribute("start"),
            ).toBe("51"),
        );
    });

    it("保存したURLのページが範囲外なら現在の最終ページを開く", async () => {
        const testRouter = await showRanking("/rshogi-viewer/players?page=99");
        await waitFor(() =>
            expect(
                screen.getByRole("list", { name: "レーティング一覧" }).getAttribute("start"),
            ).toBe("51"),
        );
        expect(testRouter.state.location.searchStr).toBe("?page=2");
    });
});
