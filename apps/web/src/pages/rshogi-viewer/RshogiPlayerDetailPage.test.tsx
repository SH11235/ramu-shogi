import { RshogiPlayerNotFoundError } from "@shogi/match-client";
import {
    createMemoryHistory,
    createRouter,
    Link,
    Outlet,
    RouterProvider,
} from "@tanstack/react-router";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BreadcrumbItem } from "../../components/PageHeader";

const fetchRshogiPlayerDetail = vi.hoisted(() => vi.fn());

vi.mock("@shogi/match-client", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@shogi/match-client")>()),
    fetchRshogiPlayerDetail,
}));
vi.mock("../../AppProviders", () => ({ AppProviders: () => <Outlet /> }));
vi.mock("./RshogiViewerPage", () => ({ default: () => <h1>棋譜</h1> }));
vi.mock("@shogi/ui/components/rshogi-csa-game-list", () => ({
    RshogiCsaGameList: ({
        games,
        onSelect,
        returnFocus,
        getGameHref,
    }: {
        games: { gameId: string }[];
        onSelect: (gameId: string, element: HTMLButtonElement) => void;
        returnFocus?: { gameId: string; ref: (element: HTMLButtonElement | null) => void };
        getGameHref?: (gameId: string) => string;
    }) => (
        <button
            type="button"
            data-href={getGameHref?.(games[0].gameId)}
            ref={returnFocus?.gameId === games[0].gameId ? returnFocus.ref : undefined}
            onClick={(event) => onSelect(games[0].gameId, event.currentTarget)}
        >
            {games[0].gameId}
        </button>
    ),
}));
vi.mock("../../components/HeaderNav", () => ({ HeaderNav: () => null }));
vi.mock("../../components/PageHeader", () => ({
    PageHeader: ({ items }: { items: BreadcrumbItem[] }) =>
        items.map(({ label, to, search }) => (
            <span key={label}>
                {to && (
                    <Link to={to} search={search}>
                        {label}
                    </Link>
                )}
            </span>
        )),
}));
vi.mock("../../components/PageContainer", () => ({
    PageContainer: ({ children }: { children: ReactNode }) => <main>{children}</main>,
}));

const detail = {
    player: {
        playerId: "p_one",
        displayName: "銀将",
        rating: 1612,
        games: 21,
        wins: 12,
        losses: 7,
        draws: 2,
        lastPlayedAtMs: 1_777_392_877_244,
        legacy: false,
    },
    games: [{ gameId: "game-1" }],
    page: 1,
    pageSize: 20,
    totalCount: 21,
};

const { router } = await import("../../router");

async function showDetails(search = "") {
    const testRouter = createRouter({
        ...router.options,
        history: createMemoryHistory({ initialEntries: [`/rshogi-viewer/players/p_one${search}`] }),
        defaultPendingMinMs: 0,
    });
    await testRouter.load();
    render(<RouterProvider router={testRouter} />);
    return testRouter;
}

describe("RshogiPlayerDetailPage", () => {
    afterEach(() => vi.unstubAllGlobals());

    beforeEach(() => {
        vi.clearAllMocks();
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ status: 404 }));
        fetchRshogiPlayerDetail.mockImplementation(
            (_playerId: string, options: { page?: number }) => {
                const page = options.page ?? 1;
                return Promise.resolve({
                    ...detail,
                    games: [{ gameId: `game-${page}` }],
                    page,
                });
            },
        );
    });

    it("見つからない選手の ID を伝え、元の順位表のページへ案内する", async () => {
        fetchRshogiPlayerDetail.mockRejectedValueOnce(new RshogiPlayerNotFoundError("p_one"));
        await showDetails("?rankingPage=3");
        expect((await screen.findByRole("alert")).textContent).toContain(
            "選手 ID「p_one」が見つかりませんでした。",
        );
        expect(
            screen.getByRole("link", { name: "レーティング一覧へ戻る" }).getAttribute("href"),
        ).toBe("/rshogi-viewer/players?page=3");
        expect(screen.queryByRole("button", { name: "再試行" })).toBeNull();
    });

    it("レーティング、対局履歴、ページ移動を表示する", async () => {
        await showDetails();
        expect(await screen.findByRole("heading", { name: "銀将" })).toBeTruthy();
        expect(screen.getByText("1,612")).toBeTruthy();
        expect(screen.getByText("全 21 局")).toBeTruthy();
        expect(fetchRshogiPlayerDetail).toHaveBeenCalledWith(
            "p_one",
            expect.objectContaining({ page: 1, pageSize: 20 }),
        );

        const list = document.querySelector("[data-list-scroll]") as HTMLElement;
        list.scrollTop = 500;
        fireEvent.click(screen.getByRole("button", { name: "古い対局 →" }));
        await waitFor(() =>
            expect(fetchRshogiPlayerDetail).toHaveBeenLastCalledWith(
                "p_one",
                expect.objectContaining({ page: 2, pageSize: 20 }),
            ),
        );
        expect(await screen.findByRole("button", { name: "game-2" })).toBeTruthy();
        expect(screen.getByText("2 / 2")).toBeTruthy();
        const heading = screen.getByRole("heading", { name: "対局記録" });
        await waitFor(() => expect(document.activeElement).toBe(heading));
        expect(list.scrollTop).toBe(0);
        expect(heading.getAttribute("tabindex")).toBe("-1");
        fireEvent.click(screen.getByRole("button", { name: "← 新しい対局" }));
        expect(await screen.findByRole("button", { name: "game-1" })).toBeTruthy();
        await waitFor(() => expect(document.activeElement).toBe(heading));
    });

    it("棋譜から戻ると同じ対局記録を開き、ランキングの復帰先も保つ", async () => {
        const scrollBy = vi.fn();
        vi.stubGlobal("scrollBy", scrollBy);
        const testRouter = await showDetails("?rankingPage=3");
        await screen.findByRole("button", { name: "game-1" });
        fireEvent.click(screen.getByRole("button", { name: "古い対局 →" }));
        const selected = await screen.findByRole("button", { name: "game-2" });
        expect(selected.dataset.href).toBe("/rshogi-viewer/game-2");
        vi.spyOn(selected, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 404, 300, 90));
        fireEvent.click(selected);
        await screen.findByRole("heading", { name: "棋譜" });
        expect(testRouter.state.location.pathname).toBe("/rshogi-viewer/game-2");
        act(() => testRouter.history.back());
        expect(await screen.findByRole("button", { name: "game-2" })).toBe(document.activeElement);
        expect(scrollBy).toHaveBeenCalledWith({ top: -404, behavior: "instant" });
        expect(testRouter.state.location.search).toMatchObject({ page: "2", rankingPage: "3" });
        expect(screen.getByRole("link", { name: "レーティング" }).getAttribute("href")).toBe(
            "/rshogi-viewer/players?page=3",
        );
    });

    it("次ページの取得失敗時は成功済みページを表示して再試行できる", async () => {
        await showDetails();
        await screen.findByRole("button", { name: "game-1" });

        fetchRshogiPlayerDetail.mockRejectedValueOnce(new Error("page unavailable"));
        fireEvent.click(screen.getByRole("button", { name: "古い対局 →" }));

        expect((await screen.findByRole("alert")).textContent).toBe(
            "対局者の情報を取得できませんでした",
        );
        expect(screen.getByRole("button", { name: "game-1" })).toBeTruthy();

        fireEvent.click(screen.getByRole("button", { name: "再試行" }));
        expect(await screen.findByRole("button", { name: "game-2" })).toBeTruthy();
        expect(screen.getByText("2 / 2")).toBeTruthy();
    });

    it("取得の失敗と再試行を繰り返しても履歴は増えず、出せたページから 1 回で前のページへ戻れる", async () => {
        const testRouter = await showDetails("?rankingPage=3");
        await screen.findByRole("button", { name: "game-1" });
        fetchRshogiPlayerDetail
            .mockRejectedValueOnce(new Error("page unavailable"))
            .mockRejectedValueOnce(new Error("page unavailable"));
        fireEvent.click(screen.getByRole("button", { name: "古い対局 →" }));
        fireEvent.click(await screen.findByRole("button", { name: "再試行" }));
        await waitFor(() => expect(fetchRshogiPlayerDetail).toHaveBeenCalledTimes(3));
        fireEvent.click(await screen.findByRole("button", { name: "再試行" }));
        await screen.findByRole("button", { name: "game-2" });
        await waitFor(() => expect(testRouter.state.location.search).toHaveProperty("page", "2"));
        expect(testRouter.state.location.search).toHaveProperty("rankingPage", "3");
        expect(testRouter.history.length).toBe(2);
        expect(fetchRshogiPlayerDetail).toHaveBeenCalledTimes(4);

        act(() => testRouter.history.back());
        expect(await screen.findByRole("button", { name: "game-1" })).toBeTruthy();
    });

    it("次ページの取得に失敗しても、残った棋譜を開いて戻るとその行に戻る", async () => {
        const testRouter = await showDetails("?rankingPage=3");
        await screen.findByRole("button", { name: "game-1" });
        fetchRshogiPlayerDetail.mockRejectedValueOnce(new Error("page unavailable"));
        fireEvent.click(screen.getByRole("button", { name: "古い対局 →" }));
        await screen.findByRole("alert");
        expect(testRouter.state.location.search).not.toHaveProperty("page");
        expect(testRouter.state.location.search).toHaveProperty("rankingPage");
        expect(screen.getByRole("button", { name: "再試行" })).toBeTruthy();

        fireEvent.click(screen.getByRole("button", { name: "game-1" }));
        await screen.findByRole("heading", { name: "棋譜" });
        act(() => testRouter.history.back());
        expect(await screen.findByRole("button", { name: "game-1" })).toBe(document.activeElement);
    });

    it("離れたページの取得に失敗したら、再試行で隣ではなくそのページを取り直す", async () => {
        fetchRshogiPlayerDetail.mockImplementation(
            (_playerId: string, options: { page?: number }) => {
                const page = options.page ?? 1;
                return Promise.resolve({
                    ...detail,
                    games: [{ gameId: `game-${page}` }],
                    page,
                    totalCount: 100,
                });
            },
        );
        const testRouter = await showDetails("?page=3");
        await screen.findByRole("button", { name: "game-3" });
        fetchRshogiPlayerDetail.mockRejectedValueOnce(new Error("page unavailable"));
        await act(() =>
            testRouter.navigate({
                to: "/rshogi-viewer/players/$playerId",
                params: { playerId: "p_one" },
            }),
        );
        fireEvent.click(await screen.findByRole("button", { name: "再試行" }));
        expect(await screen.findByRole("button", { name: "game-1" })).toBeTruthy();
    });

    it("取得失敗を表示する", async () => {
        fetchRshogiPlayerDetail.mockRejectedValueOnce(new Error("player unavailable"));
        await showDetails("?page=2");
        expect((await screen.findByRole("alert")).textContent).toContain(
            "対局者の情報を取得できませんでした",
        );
        fireEvent.click(screen.getByRole("button", { name: "再試行" }));
        expect(await screen.findByRole("button", { name: "game-2" })).toBeTruthy();
    });

    it("ページ取得中に棋士を切り替えたときフォーカスを移さない", async () => {
        const testRouter = await showDetails();
        await screen.findByRole("button", { name: "game-1" });
        fetchRshogiPlayerDetail.mockImplementationOnce(() => new Promise(() => {}));
        fireEvent.click(screen.getByRole("button", { name: "古い対局 →" }));
        await waitFor(() =>
            expect(fetchRshogiPlayerDetail).toHaveBeenLastCalledWith(
                "p_one",
                expect.objectContaining({ page: 2 }),
            ),
        );
        await act(() =>
            testRouter.navigate({
                to: "/rshogi-viewer/players/$playerId",
                params: { playerId: "p_two" },
            }),
        );
        await waitFor(() =>
            expect(fetchRshogiPlayerDetail).toHaveBeenLastCalledWith(
                "p_two",
                expect.objectContaining({ page: 1 }),
            ),
        );
        await screen.findByRole("button", { name: "game-1" });
        await act(async () => {
            await fetchRshogiPlayerDetail.mock.results.at(-1)?.value;
        });
        expect(document.activeElement).not.toBe(screen.getByRole("heading", { name: "対局記録" }));
    });

    it("公開実験がある場合は nnue-lab へのリンクを表示する", async () => {
        vi.mocked(fetch).mockResolvedValueOnce({
            status: 200,
            json: () =>
                Promise.resolve({
                    tenant_slug: "public-team",
                    experiment_id: "exp-42",
                    experiment_name: "HalfKA 実験",
                }),
        } as Response);

        await showDetails();

        const link = await screen.findByRole("link", { name: /nnue-lab で実験を見る/ });
        expect(link.getAttribute("href")).toBe(
            "https://nnue-lab.sh11235.com/t/public-team/experiments/exp-42",
        );
        expect(link.getAttribute("target")).toBe("_blank");
        expect(link.getAttribute("rel")).toBe("noreferrer");
        expect(screen.getByText("HalfKA 実験")).toBeTruthy();
    });

    it("公開実験がない場合は nnue-lab の表示を追加しない", async () => {
        await showDetails();

        await waitFor(() => expect(fetch).toHaveBeenCalled());
        expect(screen.queryByRole("link", { name: /nnue-lab で実験を見る/ })).toBeNull();
    });

    it("player 遷移時は新詳細の取得完了前に旧 nnue-lab リンクを消す", async () => {
        vi.mocked(fetch).mockResolvedValueOnce({
            status: 200,
            json: () =>
                Promise.resolve({
                    tenant_slug: "public-team",
                    experiment_id: "exp-42",
                    experiment_name: "HalfKA 実験",
                }),
        } as Response);

        const testRouter = await showDetails();
        await screen.findByRole("link", { name: /nnue-lab で実験を見る/ });

        // 次 player の詳細取得を未解決のまま保留し、遷移直後の表示を検証する
        fetchRshogiPlayerDetail.mockImplementation(() => new Promise(() => {}));
        await act(() =>
            testRouter.navigate({
                to: "/rshogi-viewer/players/$playerId",
                params: { playerId: "p_two" },
            }),
        );

        await waitFor(() =>
            expect(screen.queryByRole("link", { name: /nnue-lab で実験を見る/ })).toBeNull(),
        );
        expect(screen.queryByText("銀将")).toBeNull();
    });

    it("読み込んだ詳細の canonical playerId で公開実験を検索する", async () => {
        fetchRshogiPlayerDetail.mockResolvedValueOnce({
            ...detail,
            player: { ...detail.player, playerId: "canonical/player" },
        });

        await showDetails();

        await waitFor(() =>
            expect(fetch).toHaveBeenCalledWith(
                "https://nnue-lab.sh11235.com/api/public/csa-players/canonical%2Fplayer",
                expect.objectContaining({ signal: expect.any(AbortSignal) }),
            ),
        );
    });
});
