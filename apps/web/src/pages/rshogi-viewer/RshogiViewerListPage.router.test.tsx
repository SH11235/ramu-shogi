import { createMemoryHistory, createRouter, Outlet, RouterProvider } from "@tanstack/react-router";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const fetchRshogiGameList = vi.fn();
const fetchRshogiGameSearch = vi.fn();

vi.mock("@shogi/match-client", () => ({
    fetchRshogiGameList,
    fetchRshogiGameSearch,
    fetchRshogiGameEvents: async () => [],
    fetchRshogiLiveGameList: async () => ({ liveGames: [] }),
}));
vi.mock("../../AppProviders", () => ({ AppProviders: () => <Outlet /> }));
vi.mock("../../components/HeaderNav", () => ({ HeaderNav: () => null }));
vi.mock("../../components/PageHeader", () => ({ PageHeader: () => null }));
vi.mock("../../components/PageContainer", () => ({
    PageContainer: ({ children }: { children: ReactNode }) => <main>{children}</main>,
}));
vi.mock("./RshogiViewerPage", () => ({ default: () => <h1>棋譜</h1> }));

const { router } = await import("../../router");

const game = (gameId: string) => ({ gameId, senteName: gameId, goteName: "相手" });

async function showList(path: string) {
    const testRouter = createRouter({
        ...router.options,
        history: createMemoryHistory({ initialEntries: [path] }),
        defaultPendingMinMs: 0,
    });
    await testRouter.load();
    render(<RouterProvider router={testRouter} />);
    return testRouter;
}

describe("RshogiViewerListPage と履歴", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        fetchRshogiGameList.mockImplementation(async ({ cursor }: { cursor?: string }) =>
            cursor ? { games: [game("second")] } : { games: [game("first")], nextCursor: "c2" },
        );
        fetchRshogiGameSearch.mockImplementation(async ({ page }: { page: number }) => ({
            games: [game(`page-${page}`)],
            page,
            pageSize: 20,
            hasNext: page < 3,
            totalCount: page < 3 ? page * 20 + 1 : 60,
        }));
    });

    it.each(["/rshogi-viewer/", "/Rshogi-Viewer"])(
        "%s で開いても、進行中の対局と終局済みの棋譜を何度でも切り替えられ、読んだ続きが残る",
        async (path) => {
            const testRouter = await showList(path);
            fireEvent.click(await screen.findByRole("button", { name: "もっと見る" }));
            await screen.findByRole("link", { name: /second/ });
            const live = () => screen.getByRole("button", { name: /^進行中の対局/ });
            const finished = () => screen.getByRole("button", { name: "終局済みの棋譜" });
            for (let round = 0; round < 2; round++) {
                fireEvent.click(live());
                await waitFor(() => expect(live().getAttribute("aria-pressed")).toBe("true"));
                fireEvent.click(finished());
                await waitFor(() => expect(finished().getAttribute("aria-pressed")).toBe("true"));
            }
            expect(testRouter.history.length).toBe(1);

            fireEvent.click(screen.getByRole("link", { name: /second/ }));
            await screen.findByRole("heading", { name: "棋譜" });
            act(() => testRouter.history.back());
            expect(await screen.findByRole("link", { name: /second/ })).toBe(
                document.activeElement,
            );
            expect(fetchRshogiGameList).toHaveBeenCalledTimes(2);
        },
    );

    it("末尾に / の付いた URL で開いてそのまま棋譜を開いても、戻ると読んだ続きが残る", async () => {
        const testRouter = await showList("/rshogi-viewer/");
        fireEvent.click(await screen.findByRole("button", { name: "もっと見る" }));
        fireEvent.click(await screen.findByRole("link", { name: /second/ }));
        await screen.findByRole("heading", { name: "棋譜" });
        act(() => testRouter.history.back());
        expect(await screen.findByRole("link", { name: /second/ })).toBe(document.activeElement);
        expect(fetchRshogiGameList).toHaveBeenCalledTimes(2);
    });

    it("検索のページの失敗と再試行を繰り返しても履歴は増えず、出せたページから 1 回で前のページへ戻れる", async () => {
        const testRouter = await showList("/rshogi-viewer?name=RAMU");
        await screen.findByRole("link", { name: /page-1/ });
        fetchRshogiGameSearch
            .mockRejectedValueOnce(new Error("failed"))
            .mockRejectedValueOnce(new Error("failed"));
        fireEvent.click(screen.getByRole("button", { name: "次へ" }));
        fireEvent.click(await screen.findByRole("button", { name: "再試行" }));
        await waitFor(() => expect(fetchRshogiGameSearch).toHaveBeenCalledTimes(3));
        fireEvent.click(await screen.findByRole("button", { name: "再試行" }));
        await screen.findByRole("link", { name: /page-2/ });
        await waitFor(() => expect(testRouter.state.location.searchStr).toContain("page=2"));
        expect(testRouter.history.length).toBe(2);
        expect(fetchRshogiGameSearch).toHaveBeenCalledTimes(4);

        act(() => testRouter.history.back());
        expect(await screen.findByRole("link", { name: /page-1/ })).toBeTruthy();
    });

    it("履歴で移った検索のページを取得できなければ、URL を出したままのページに合わせる", async () => {
        const testRouter = await showList("/rshogi-viewer?name=RAMU&page=3");
        await screen.findByRole("link", { name: /page-3/ });
        fetchRshogiGameSearch.mockRejectedValueOnce(new Error("failed"));
        await act(() => testRouter.navigate({ to: "/rshogi-viewer", search: { name: "RAMU" } }));
        await screen.findByRole("alert");
        await waitFor(() => expect(testRouter.state.location.searchStr).toContain("page=3"));
        expect(fetchRshogiGameSearch).toHaveBeenCalledTimes(2);
    });
});
