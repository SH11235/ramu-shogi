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

const game = (gameId: string) => ({
    gameId,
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
        const { result, unmount } = renderHook(() => useRshogiLiveGameList("https://example.com"));

        await waitFor(() => expect(result.current.isLoading).toBe(false));
        expect(result.current.games.map((g) => g.gameId)).toEqual(["g1", "g2"]);
        expect(result.current.hasMore).toBe(true);
        expect(result.current.errorMessage).toBeNull();
        unmount();
    });

    it("loadMore で次ページを末尾に追記し、末尾ページで hasMore が false になる", async () => {
        mockFetchRshogiLiveGameList
            .mockResolvedValueOnce({ liveGames: [game("g1")], nextCursor: "1" })
            .mockResolvedValueOnce({ liveGames: [game("g2")], nextCursor: undefined });
        const { result, unmount } = renderHook(() => useRshogiLiveGameList("https://example.com"));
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

    it("取得エラーで errorMessage が入る", async () => {
        mockFetchRshogiLiveGameList.mockRejectedValueOnce(new Error("boom"));
        const { result, unmount } = renderHook(() => useRshogiLiveGameList("https://example.com"));

        await waitFor(() => expect(result.current.errorMessage).toBe("boom"));
        expect(result.current.isLoading).toBe(false);
        unmount();
    });

    it("refresh で先頭ページを取り直す", async () => {
        mockFetchRshogiLiveGameList
            .mockResolvedValueOnce({ liveGames: [game("g1")], nextCursor: undefined })
            .mockResolvedValueOnce({ liveGames: [game("g9")], nextCursor: undefined });
        const { result, unmount } = renderHook(() => useRshogiLiveGameList("https://example.com"));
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
        const { result, unmount } = renderHook(() => useRshogiLiveGameList("https://example.com"));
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
            const { result, unmount } = renderHook(() => useRshogiLiveGameList(undefined));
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
                    expect(result.current.errorMessage).toBeNull();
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
                expect(result.current.errorMessage).toBe(refreshFails ? "refresh-error" : null);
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
