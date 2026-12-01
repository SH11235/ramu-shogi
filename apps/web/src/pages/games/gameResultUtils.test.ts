import type { GameRecordSummary } from "@shogi/api-contract";
import { describe, expect, it } from "vitest";
import { formatGameResult, isCsaNoContest } from "./gameResultUtils";

function finishedGame(result: GameRecordSummary["result"]): GameRecordSummary {
    return {
        id: "game-1",
        roomId: null,
        publicId: null,
        source: "online_room",
        visibility: "private",
        status: "finished",
        result,
        finishedAt: null,
        createdAt: "2026-07-21T00:00:00.000Z",
        participants: [
            { seat: "b", userId: null, displayNameSnapshot: "Alice" },
            { seat: "w", userId: null, displayNameSnapshot: "Bob" },
        ],
    };
}

describe("formatGameResult", () => {
    it("明示された勝者に対して古い無勝負の付加情報を使わない", () => {
        const game = {
            ...finishedGame({ winner: "b", reason: "resign" }),
            source: "csa_relay" as const,
            metadata: { resultKind: "no_contest" },
        };
        expect(isCsaNoContest(game)).toBe(false);
        expect(formatGameResult(game)).toBe("Alice 勝ち (投了)");
    });

    it("CSAの無勝負には中断理由を表示し、引き分けと区別する", () => {
        const game = {
            ...finishedGame({ winner: null, reason: "中断" }),
            source: "csa_relay" as const,
        };
        expect(formatGameResult({ ...game, metadata: { resultKind: "no_contest" } })).toBe(
            "無勝負 (中断)",
        );
        expect(formatGameResult({ ...game, metadata: { resultKind: "draw" } })).toBe(
            "引き分け (中断)",
        );
        expect(formatGameResult({ ...game, result: { winner: null, reason: "no_contest" } })).toBe(
            "無勝負",
        );
    });

    it("連続王手の千日手は引き分けでなく、王手を掛けられた側の勝ちとして書く", () => {
        expect(formatGameResult(finishedGame({ winner: "w", reason: "oute_sennichite" }))).toBe(
            "Bob 勝ち (連続王手の千日手)",
        );
    });

    it("勝者の無い千日手は引き分けとして書く", () => {
        expect(formatGameResult(finishedGame({ winner: null, reason: "sennichite" }))).toBe(
            "引き分け (千日手)",
        );
    });
});
