import type { ListGamesResponse } from "@shogi/api-contract";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { useLayoutEffect } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { useGameListPages } from "./useGameListPages";

vi.mock("@tanstack/react-router", () => ({
    useLocation: () => ({ pathname: "/games", state: { __TSR_key: "a", __TSR_index: 0 } }),
}));

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

it("一覧が替わった直後に続きを読んでも、読み込み中のまま止まらない", async () => {
    const empty: ListGamesResponse = { games: [], nextCursor: null };
    const loaded: ListGamesResponse = { games: [], nextCursor: "c-2" };
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 500 }));
    const { result, rerender } = renderHook(
        ({ page }) => {
            const pages = useGameListPages("/api/games", page);
            // 画面に出てから useEffect が走るまでの間に押された場合にあたる。
            useLayoutEffect(() => {
                if (page.nextCursor) void pages.handleLoadMore();
            }, [page]);
            return pages;
        },
        { initialProps: { page: empty } },
    );

    rerender({ page: loaded });

    await waitFor(() => expect(result.current.failure).toBe("failed"));
    expect(result.current.isLoadingMore).toBe(false);
});
