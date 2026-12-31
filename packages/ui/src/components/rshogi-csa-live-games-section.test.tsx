import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { useRshogiLiveGameList } from "../hooks/useRshogiLiveGameList";
import { RshogiCsaLiveGamesSection, RshogiLiveGamesRefresh } from "./rshogi-csa-live-games-section";

type LiveGames = ReturnType<typeof useRshogiLiveGameList>;

const LIVE_GAME = { gameId: "live-1", senteName: "alice", goteName: "bob", source: "kifu" };

const liveGames = (state: Partial<LiveGames>): LiveGames => ({
    games: [],
    endedIds: new Set(),
    count: 0,
    isLoading: false,
    failure: null,
    hasMore: false,
    refresh: vi.fn(),
    loadMore: vi.fn(async () => {}),
    ...state,
});

describe("RshogiCsaLiveGamesSection", () => {
    it("0 件のときは、進行中の対局が無いことを伝える", () => {
        render(<RshogiCsaLiveGamesSection live={liveGames({})} onSelectGame={vi.fn()} />);
        expect(screen.getByText("進行中の対局はありません。")).toBeTruthy();
    });

    it("取得に失敗したときは 0 件と書かず、やり直せる", () => {
        const live = liveGames({ failure: "refresh", count: null });
        render(<RshogiCsaLiveGamesSection live={live} onSelectGame={vi.fn()} />);

        expect(screen.getByRole("alert").textContent).toContain("最新の状態を取得できませんでした");
        expect(screen.queryByText("進行中の対局はありません。")).toBeNull();
        fireEvent.click(screen.getByRole("button", { name: "再試行" }));
        expect(live.refresh).toHaveBeenCalledTimes(1);
    });

    it("続きの読み込みに失敗しても行を残し、押したボタンでやり直せる", () => {
        const live = liveGames({ games: [LIVE_GAME], count: 1, hasMore: true, failure: "more" });
        render(<RshogiCsaLiveGamesSection live={live} onSelectGame={vi.fn()} />);

        expect(screen.getByRole("button", { name: /☗ alice vs ☖ bob/ })).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: "再試行" }));
        expect(live.loadMore).toHaveBeenCalledTimes(1);
    });
});

describe("RshogiLiveGamesRefresh", () => {
    it("「更新」で取り直し、失敗したら自動更新の文の場所で伝える", () => {
        const live = liveGames({ games: [LIVE_GAME], count: 1, failure: "refresh" });
        render(<RshogiLiveGamesRefresh live={live} />);

        expect(screen.getByText("最新の状態を取得できませんでした")).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: "更新" }));
        expect(live.refresh).toHaveBeenCalledTimes(1);
    });
});
