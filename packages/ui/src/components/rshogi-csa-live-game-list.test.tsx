import type { RshogiLiveGameSummary } from "@shogi/match-client";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { RshogiCsaLiveGameList } from "./rshogi-csa-live-game-list";

const SAMPLE_LIVE_GAMES: RshogiLiveGameSummary[] = [
    {
        gameId: "live-room-1-1234",
        senteName: "alice",
        goteName: "bob",
        startedAtMs: Date.UTC(2026, 3, 28, 12, 34),
        timeControl: {
            kind: "fischer",
            mainSeconds: 300,
            byoyomiSeconds: 0,
            incrementSeconds: 10,
        },
        source: "kifu",
    },
    {
        gameId: "live-room-2-9999",
        senteName: "carol",
        goteName: "dave",
        startedAtMs: Date.UTC(2026, 3, 28, 13, 0),
        timeControl: {
            kind: "countdown",
            mainSeconds: 600,
            byoyomiSeconds: 30,
        },
        source: "wdoor",
    },
];

describe("RshogiCsaLiveGameList", () => {
    it("renders one row per live game with sente/gote names, clock and source", () => {
        render(
            <RshogiCsaLiveGameList
                games={SAMPLE_LIVE_GAMES}
                endedIds={new Set()}
                onSelectGame={vi.fn()}
            />,
        );
        expect(screen.getByRole("button", { name: /☗ alice vs ☖ bob/ })).toBeDefined();
        expect(screen.getByRole("button", { name: /☗ carol vs ☖ dave/ })).toBeDefined();
        // 進行中バッジは 1 行につき 1 つ。
        expect(screen.getAllByText("対局中")).toHaveLength(2);
        // 対局場所は内部値 (source) ではなく画面上の呼び名で出す。
        expect(screen.getByText("rshogi サーバー")).toBeDefined();
        expect(screen.getByText("Floodgate")).toBeDefined();
        expect(screen.queryByText(/source:/)).toBeNull();
    });

    it("長い対局者名を先手と後手の個別の要素に出す", () => {
        const senteName = "ライブ観戦用将棋エンジン先手";
        const goteName = "将棋エンジン後手長時間対局版";
        render(
            <RshogiCsaLiveGameList
                games={[{ ...SAMPLE_LIVE_GAMES[0], senteName, goteName }]}
                endedIds={new Set()}
                onSelectGame={vi.fn()}
            />,
        );

        expect(screen.getByText(senteName)).toBeDefined();
        expect(screen.getByText(goteName)).toBeDefined();
    });

    it("invokes onSelectGame with the gameId when a row is clicked", () => {
        const onSelectGame = vi.fn();
        render(
            <RshogiCsaLiveGameList
                games={SAMPLE_LIVE_GAMES}
                endedIds={new Set()}
                onSelectGame={onSelectGame}
            />,
        );
        const button = screen.getByRole("button", { name: /☗ alice vs ☖ bob/ });
        fireEvent.click(button);
        expect(onSelectGame).toHaveBeenCalledWith("live-room-1-1234", button);
    });

    it("終局した対局は印だけを「終局」に替え、押せるまま残す", () => {
        const onSelectGame = vi.fn();
        render(
            <RshogiCsaLiveGameList
                games={SAMPLE_LIVE_GAMES}
                endedIds={new Set(["live-room-1-1234"])}
                onSelectGame={onSelectGame}
            />,
        );
        const ended = screen.getByRole("button", { name: /☗ alice vs ☖ bob/ });
        expect(within(ended).getByText("終局")).toBeDefined();
        expect(screen.getAllByText("対局中")).toHaveLength(1);
        fireEvent.click(ended);
        expect(onSelectGame).toHaveBeenCalledWith("live-room-1-1234", ended);
    });
});
