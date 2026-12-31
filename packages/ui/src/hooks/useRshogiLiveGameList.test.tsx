import { renderHook, waitFor } from "@testing-library/react";
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useRshogiLiveGameList } from "./useRshogiLiveGameList";

const mockFetchRshogiLiveGameList = vi.fn();

vi.mock("@shogi/match-client", () => ({
    fetchRshogiLiveGameList: (
        ...args: Parameters<typeof mockFetchRshogiLiveGameList>
    ): ReturnType<typeof mockFetchRshogiLiveGameList> => mockFetchRshogiLiveGameList(...args),
}));

const HIDDEN = { enabled: true, isShown: false };

const game = (gameId: string, startedAtMs?: number) => ({
    gameId,
    startedAtMs,
    senteName: "sente",
    goteName: "gote",
});

afterEach(() => {
    mockFetchRshogiLiveGameList.mockReset();
});

describe("useRshogiLiveGameList", () => {
    it("マウント時に先頭ページを取得して games に反映する", async () => {
        mockFetchRshogiLiveGameList.mockResolvedValueOnce({
            liveGames: [game("g1"), game("g2")],
            nextCursor: "2",
        });
        const { result, unmount } = renderHook(() =>
            useRshogiLiveGameList("https://example.com", HIDDEN),
        );

        await waitFor(() => expect(result.current.isLoading).toBe(false));
        expect(result.current.games.map((g) => g.gameId)).toEqual(["g1", "g2"]);
        expect(result.current.hasMore).toBe(true);
        expect(result.current.failure).toBeNull();
        unmount();
    });

    it("loadMore で次ページを末尾に追記し、末尾ページで hasMore が false になる", async () => {
        mockFetchRshogiLiveGameList
            .mockResolvedValueOnce({ liveGames: [game("g1")], nextCursor: "1" })
            .mockResolvedValueOnce({ liveGames: [game("g2")], nextCursor: undefined });
        const { result, unmount } = renderHook(() =>
            useRshogiLiveGameList("https://example.com", HIDDEN),
        );
        await waitFor(() => expect(result.current.isLoading).toBe(false));

        await act(async () => {
            await result.current.loadMore();
        });
        expect(result.current.games.map((g) => g.gameId)).toEqual(["g1", "g2"]);
        expect(result.current.hasMore).toBe(false);
        // 2 回目の fetch には cursor が渡っている。
        expect(mockFetchRshogiLiveGameList).toHaveBeenLastCalledWith(
            expect.objectContaining({ cursor: "1" }),
        );
        unmount();
    });

    it("取得に失敗しても、対局の数を 0 とは言わない", async () => {
        mockFetchRshogiLiveGameList.mockRejectedValueOnce(new Error("boom"));
        const { result, unmount } = renderHook(() =>
            useRshogiLiveGameList("https://example.com", HIDDEN),
        );

        await waitFor(() => expect(result.current.failure).toBe("refresh"));
        expect(result.current.count).toBeNull();
        expect(result.current.isLoading).toBe(false);
        unmount();
    });

    it("refresh で先頭ページを取り直す", async () => {
        mockFetchRshogiLiveGameList
            .mockResolvedValueOnce({ liveGames: [game("g1")], nextCursor: undefined })
            .mockResolvedValueOnce({ liveGames: [game("g9")], nextCursor: undefined });
        const { result, unmount } = renderHook(() =>
            useRshogiLiveGameList("https://example.com", HIDDEN),
        );
        await waitFor(() => expect(result.current.games).toHaveLength(1));

        act(() => {
            result.current.refresh();
        });
        await waitFor(() => expect(result.current.games.map((g) => g.gameId)).toEqual(["g9"]));
        expect(mockFetchRshogiLiveGameList).toHaveBeenCalledTimes(2);
        unmount();
    });

    it("アンマウント後に解決した loadMore は state を更新しない (abort ガード)", async () => {
        mockFetchRshogiLiveGameList.mockResolvedValueOnce({
            liveGames: [game("g1")],
            nextCursor: "1",
        });
        const { result, unmount } = renderHook(() =>
            useRshogiLiveGameList("https://example.com", HIDDEN),
        );
        await waitFor(() => expect(result.current.isLoading).toBe(false));

        // 解決を保留したまま loadMore を発火し、途中でアンマウントする。
        let resolveLoadMore: (v: unknown) => void = () => {};
        mockFetchRshogiLiveGameList.mockImplementationOnce(
            (options: { signal?: AbortSignal }) =>
                new Promise((resolve, reject) => {
                    resolveLoadMore = resolve;
                    options.signal?.addEventListener("abort", () =>
                        reject(new DOMException("aborted", "AbortError")),
                    );
                }),
        );
        let pending: Promise<void> = Promise.resolve();
        act(() => {
            pending = result.current.loadMore();
        });
        const signal = mockFetchRshogiLiveGameList.mock.calls[1]?.[0].signal as AbortSignal;
        unmount();
        expect(signal.aborted).toBe(true);
        // アンマウントで abort 済み。解決/拒否どちらが先でも throw せず完了する。
        resolveLoadMore({ liveGames: [game("g2")], nextCursor: undefined });
        await act(async () => {
            await pending;
        });
    });
    it("見ている間は終局した対局の行を残して新しい対局を末尾に足し、次に開いたときに詰める", async () => {
        mockFetchRshogiLiveGameList
            .mockResolvedValueOnce({ liveGames: [game("g1", 2), game("g2", 1)] })
            .mockResolvedValueOnce({ liveGames: [game("g3", 3), game("g2", 1)] });
        const { result, rerender, unmount } = renderHook(
            (isShown: boolean) =>
                useRshogiLiveGameList("https://example.com", { enabled: true, isShown }),
            { initialProps: true },
        );
        const ids = () => result.current.games.map((g) => g.gameId);
        await waitFor(() => expect(result.current.count).toBe(2));

        act(() => result.current.refresh());
        await waitFor(() => expect(ids()).toEqual(["g1", "g2", "g3"]));
        expect([...result.current.endedIds]).toEqual(["g1"]);
        expect(result.current.count).toBe(2);

        rerender(false);
        rerender(true);
        expect(ids()).toEqual(["g3", "g2"]);
        expect(result.current.endedIds.size).toBe(0);
        unmount();
    });

    it("続きのページにあるかもしれない古い対局は、終局と決めない", async () => {
        mockFetchRshogiLiveGameList
            .mockResolvedValueOnce({ liveGames: [game("g3", 3), game("g1", 1)] })
            .mockResolvedValueOnce({ liveGames: [game("g4", 4), game("g2", 2)], nextCursor: "2" });
        const { result, unmount } = renderHook(() =>
            useRshogiLiveGameList("https://example.com", { enabled: true, isShown: true }),
        );
        await waitFor(() => expect(result.current.count).toBe(2));
        act(() => result.current.refresh());
        await waitFor(() => expect(result.current.games).toHaveLength(4));
        expect([...result.current.endedIds]).toEqual(["g3"]);
        unmount();
    });

    it("戻った一覧は前の行をすぐ出し、足した続きまで取り直して終局と次に読む場所を合わせる", async () => {
        const onChange = vi.fn();
        const shown = { enabled: true, isShown: true };
        mockFetchRshogiLiveGameList
            .mockResolvedValueOnce({ liveGames: [game("g4", 4), game("g3", 3)], nextCursor: "2" })
            .mockResolvedValueOnce({ liveGames: [game("g2", 2), game("g1", 1)], nextCursor: "4" });
        const first = renderHook(() =>
            useRshogiLiveGameList("https://example.com", { ...shown, onChange }),
        );
        await waitFor(() => expect(first.result.current.isLoading).toBe(false));
        await act(() => first.result.current.loadMore());
        first.unmount();

        let finish: (value: unknown) => void = () => {};
        mockFetchRshogiLiveGameList
            .mockImplementationOnce(
                () =>
                    new Promise((resolve) => {
                        finish = resolve;
                    }),
            )
            .mockResolvedValueOnce({ liveGames: [game("g1", 1), game("g0", 0)], nextCursor: "9" });
        const { result, unmount } = renderHook(() =>
            useRshogiLiveGameList("https://example.com", {
                ...shown,
                initial: onChange.mock.lastCall?.[0],
            }),
        );
        const ids = () => result.current.games.map((g) => g.gameId);
        expect(ids()).toEqual(["g4", "g3", "g2", "g1"]);
        expect(result.current.count).toBe(4);

        await act(async () =>
            finish({ liveGames: [game("g5", 5), game("g4", 4), game("g3", 3)], nextCursor: "3" }),
        );
        await waitFor(() => expect(result.current.isLoading).toBe(false));
        expect(ids()).toEqual(["g4", "g3", "g2", "g1", "g5", "g0"]);
        expect([...result.current.endedIds]).toEqual(["g2"]);
        expect(result.current.count).toBe(5);

        mockFetchRshogiLiveGameList.mockResolvedValueOnce({ liveGames: [] });
        await act(() => result.current.loadMore());
        expect(mockFetchRshogiLiveGameList).toHaveBeenLastCalledWith(
            expect.objectContaining({ cursor: "9" }),
        );
        unmount();
    });

    describe("自動更新の応答が次の自動更新より遅いとき", () => {
        type Answer = { resolve: (value: unknown) => void; reject: (error: Error) => void };

        async function startTwoRefreshes() {
            vi.useFakeTimers();
            const answers: Answer[] = [];
            mockFetchRshogiLiveGameList.mockImplementation(
                () =>
                    new Promise((resolve, reject) => {
                        answers.push({ resolve, reject });
                    }),
            );
            const hook = renderHook(() => useRshogiLiveGameList(undefined, HIDDEN));
            await act(() => vi.advanceTimersByTimeAsync(60_000));
            expect(answers).toHaveLength(2);
            const ids = () => hook.result.current.games.map((g) => g.gameId);
            return { ...hook, ids, older: answers[0], newer: answers[1] };
        }

        afterEach(() => vi.useRealTimers());

        it.each(["resolve", "reject"] as const)(
            "後から届いた古い応答は、新しい応答を上書きしない: %s",
            async (kind) => {
                const { result, unmount, ids, older, newer } = await startTwoRefreshes();
                await act(async () => newer.resolve({ liveGames: [game("new")], nextCursor: "n" }));
                await act(async () =>
                    kind === "resolve"
                        ? older.resolve({ liveGames: [game("old")] })
                        : older.reject(new Error("old")),
                );
                expect(ids()).toEqual(["new"]);
                expect(result.current.hasMore).toBe(true);
                expect(result.current.failure).toBeNull();
                expect(result.current.isLoading).toBe(false);
                unmount();
            },
        );

        it("順に届けば古い応答も出し、新しい応答を待つ間は読み込み中のままにする", async () => {
            const { result, unmount, ids, older, newer } = await startTwoRefreshes();
            await act(async () => older.resolve({ liveGames: [game("old")] }));
            expect(ids()).toEqual(["old"]);
            expect(result.current.isLoading).toBe(true);
            await act(async () => newer.reject(new Error("new")));
            expect(ids()).toEqual(["old"]);
            expect(result.current.failure).toBe("refresh");
            expect(result.current.isLoading).toBe(false);
            unmount();
        });
    });

    it("使わない画面では取得しない", () => {
        renderHook(() =>
            useRshogiLiveGameList("https://example.com", { enabled: false, isShown: false }),
        ).unmount();
        expect(mockFetchRshogiLiveGameList).not.toHaveBeenCalled();
    });

    it.each([
        { manual: false, refreshFails: false, paginationFails: false },
        { manual: false, refreshFails: false, paginationFails: true },
        { manual: false, refreshFails: true, paginationFails: false },
        { manual: true, refreshFails: false, paginationFails: false },
    ])(
        "先頭ページ更新を追加取得が汚さない: %o",
        async ({ manual, refreshFails, paginationFails }) => {
            vi.useFakeTimers();
            let finishMore: (value: unknown) => void = () => {};
            let failMore: (error: Error) => void = () => {};
            let finishRefresh: (value: unknown) => void = () => {};
            let failRefresh: (error: Error) => void = () => {};
            mockFetchRshogiLiveGameList
                .mockResolvedValueOnce({ liveGames: [game("old-first")], nextCursor: "old-cursor" })
                .mockImplementationOnce(
                    () =>
                        new Promise((resolve, reject) => {
                            finishMore = resolve;
                            failMore = reject;
                        }),
                )
                .mockImplementationOnce(
                    () =>
                        new Promise((resolve, reject) => {
                            finishRefresh = resolve;
                            failRefresh = reject;
                        }),
                )
                .mockResolvedValueOnce({ liveGames: [game("next")], nextCursor: undefined });
            const { result, unmount } = renderHook(() => useRshogiLiveGameList(undefined, HIDDEN));
            try {
                await act(async () => {});
                let pagination: Promise<void> = Promise.resolve();
                act(() => {
                    pagination = result.current.loadMore();
                });
                const signal = mockFetchRshogiLiveGameList.mock.calls[1]?.[0].signal as AbortSignal;
                if (manual) {
                    act(() => result.current.refresh());
                } else {
                    await act(() => vi.advanceTimersByTimeAsync(60_000));
                }
                expect(result.current.isLoading).toBe(true);

                if (paginationFails) {
                    await act(async () => {
                        failMore(new Error("stale-pagination-error"));
                        await pagination;
                    });
                    expect(result.current.isLoading).toBe(true);
                    expect(result.current.failure).toBeNull();
                }
                await act(async () => {
                    if (refreshFails) {
                        failRefresh(new Error("refresh-error"));
                    } else {
                        finishRefresh({
                            liveGames: [game("fresh-first")],
                            nextCursor: "fresh-cursor",
                        });
                    }
                });
                if (!paginationFails) {
                    await act(async () => {
                        finishMore({ liveGames: [game("stale-next")], nextCursor: undefined });
                        await pagination;
                    });
                }

                expect(result.current.games.map((g) => g.gameId)).toEqual([
                    refreshFails ? "old-first" : "fresh-first",
                ]);
                expect(result.current.failure).toBe(refreshFails ? "refresh" : null);
                expect(result.current.hasMore).toBe(true);
                expect(result.current.isLoading).toBe(false);
                expect(signal.aborted).toBe(true);
                await act(() => result.current.loadMore());
                expect(mockFetchRshogiLiveGameList).toHaveBeenLastCalledWith(
                    expect.objectContaining({
                        cursor: refreshFails ? "old-cursor" : "fresh-cursor",
                    }),
                );
                expect(result.current.isLoading).toBe(false);
            } finally {
                unmount();
                vi.useRealTimers();
            }
        },
    );
});
