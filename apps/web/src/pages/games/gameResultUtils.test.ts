import type { GameRecordSummary } from "@shogi/api-contract";
import { describe, expect, it } from "vitest";
import {
    formatGameDate,
    formatGameResult,
    isCsaNoContest,
    publicGameKifEnding,
} from "./gameResultUtils";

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

describe("公開棋譜をKIFでコピーしたときの終局", () => {
    it("日本語で終局理由が届いたCSAにもKIFの終局手を書く", () => {
        const game = {
            ...finishedGame({ winner: null, reason: "千日手" }),
            source: "csa_relay" as const,
        };
        expect(publicGameKifEnding(game, "startpos", 12)).toEqual({
            specialMove: "千日手",
            summary: "千日手",
        });
        expect(
            publicGameKifEnding(
                { ...game, result: { winner: "w", reason: "投了" } },
                "startpos",
                2,
            ),
        ).toEqual({ specialMove: "投了", summary: "後手の勝ち" });
    });

    it("手番外に投了した対局では記録上の勝者だけを書く", () => {
        expect(
            publicGameKifEnding(finishedGame({ winner: "b", reason: "resign" }), "startpos", 2),
        ).toEqual({
            summary: "先手の勝ち",
        });
    });

    it("千日手と勝敗が未記録の棋譜を区別する", () => {
        expect(
            publicGameKifEnding(
                finishedGame({ winner: null, reason: "sennichite" }),
                "startpos",
                12,
            ),
        ).toEqual({
            specialMove: "千日手",
            summary: "千日手",
        });
        expect(publicGameKifEnding(finishedGame(null), "startpos", 0)).toBeUndefined();
    });

    it("CSAの無勝負には記録された中断だけを書く", () => {
        const csa = {
            ...finishedGame({ winner: null, reason: "中断" }),
            source: "csa_relay" as const,
            metadata: { resultKind: "no_contest" },
        };
        expect(publicGameKifEnding(csa, "startpos", 1)).toEqual({
            specialMove: "中断",
            summary: "無勝負",
        });
        expect(
            publicGameKifEnding(
                { ...csa, result: { winner: null, reason: "no_contest" } },
                "startpos",
                1,
            ),
        ).toEqual({ summary: "無勝負" });
    });
});

describe("formatGameDate", () => {
    it("過去の棋譜のミリ秒とISO時刻を同じ現地日時にする", () => {
        const millis = 1742033100000;
        const date = new Date(millis);
        for (const value of [String(millis), millis.toFixed(1), date.toISOString()]) {
            expect(formatGameDate(value)).toBe(date.toLocaleString("ja-JP"));
        }
    });
    it("記録のない日時と読み取れない日時を区別する", () => {
        expect(formatGameDate(null, "未完了")).toBe("未完了");
        for (const value of ["時刻不詳", "99999999999999999.0", "1.5", "2026-02-30T03:04:00Z"]) {
            expect(formatGameDate(value, "未完了")).toBe("不明");
        }
    });
});
