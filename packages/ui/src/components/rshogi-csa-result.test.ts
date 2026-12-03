import type { RshogiGameResult } from "@shogi/match-client";
import { describe, expect, it } from "vitest";
import { resolveDisplayedResult, rshogiReviewRecord } from "./rshogi-csa-result";

describe("rshogiReviewRecord", () => {
    const meta = { gameId: "kifu", senteName: "先手", goteName: "後手" };
    const resignation = { kind: "resignation", winner: "gote", endReason: "RESIGN" } as const;

    it("投了と後手勝ちを記録し、手番外の投了は勝者だけを書く", () => {
        expect(rshogiReviewRecord(meta, "startpos", 2, resignation)).toMatchObject({
            ending: { specialMove: "投了", summary: "後手の勝ち" },
        });
        expect(rshogiReviewRecord(meta, "startpos", 1, resignation)).toEqual({
            ...meta,
            ending: { summary: "後手の勝ち" },
        });
    });

    it("手番・勝者がある反則と、勝者のいない中断・千日手を区別する", () => {
        expect(
            rshogiReviewRecord(meta, "startpos", 1, {
                kind: "abort",
                winner: "sente",
                endReason: "ILLEGAL",
            }),
        ).toMatchObject({
            ending: { specialMove: "反則負け", summary: "後手の反則負け" },
        });
        expect(rshogiReviewRecord(meta, "startpos", 1, { kind: "abort" })).toMatchObject({
            ending: { specialMove: "中断", summary: "中断" },
        });
        expect(
            rshogiReviewRecord(meta, "startpos", 1, { kind: "draw", endReason: "SENNICHITE" }),
        ).toMatchObject({
            ending: { specialMove: "千日手", summary: "千日手" },
        });
    });

    it("勝者だけの記録から投了を補わず、対局中は終局行を作らない", () => {
        expect(
            rshogiReviewRecord(meta, "startpos", 2, { kind: "resignation", winner: "gote" }),
        ).toEqual({
            ...meta,
            ending: { summary: "後手の勝ち" },
        });
        expect(rshogiReviewRecord(meta, "startpos", 2)).toBe(meta);
    });

    it("ライブで反則終了だけが判明した場合は勝者を補わず理由を残す", () => {
        expect(
            rshogiReviewRecord(meta, "startpos", 2, { kind: "abort", endReason: "ILLEGAL" }),
        ).toEqual({
            ...meta,
            ending: { summary: "反則終了" },
        });
    });
});

describe("resolveDisplayedResult", () => {
    const resignation: RshogiGameResult = {
        kind: "resignation",
        endReason: "RESIGN",
        winner: "sente",
    };

    it("保存済み棋譜の明示的な投了は、最終局面が詰みでも保持する", () => {
        expect(resolveDisplayedResult(resignation, "gote")).toBe(resignation);
    });

    it("保存済み棋譜の理由が欠け、詰みと勝者が一致すると表示だけ詰みにする", () => {
        const withoutReason = { kind: "resignation", winner: "sente" } as const;
        expect(resolveDisplayedResult(withoutReason, "gote")).toEqual({
            ...withoutReason,
            kind: "checkmate",
        });
        expect(withoutReason.kind).toBe("resignation");
        expect(resolveDisplayedResult({ ...withoutReason, winner: "gote" }, "sente")?.kind).toBe(
            "checkmate",
        );
    });

    it("ライブの投了は、詰みと勝者が一致すると詰みと表示する", () => {
        expect(resolveDisplayedResult(resignation, "gote", "live")?.kind).toBe("checkmate");
    });

    it("詰みでない場合と勝者が食い違う場合は元の結果を返す", () => {
        const withoutReason = { kind: "resignation", winner: "sente" } as const;
        expect(resolveDisplayedResult(withoutReason, undefined)).toBe(withoutReason);
        expect(resolveDisplayedResult(withoutReason, "sente")).toBe(withoutReason);
        const unknownWinner = { ...withoutReason, winner: undefined };
        expect(resolveDisplayedResult(unknownWinner, "gote")).toBe(unknownWinner);
        expect(resolveDisplayedResult(undefined, "gote")).toBeUndefined();
    });

    it.each([
        { ...resignation, endReason: "ILLEGAL" },
        { ...resignation, kind: "time_expired", endReason: "TIME_UP" },
        { ...resignation, kind: "draw", endReason: "SENNICHITE" },
        { ...resignation, kind: "abort", endReason: "CHUDAN" },
        { ...resignation, kind: "jishogi", endReason: "JISHOGI" },
        { ...resignation, kind: "oute_sennichite", endReason: "OUTE_SENNICHITE" },
        { ...resignation, kind: "max_moves", endReason: "MAX_MOVES" },
        { ...resignation, kind: "abnormal", endReason: "ERROR" },
    ] satisfies RshogiGameResult[])("投了以外の結果は変更しない: $endReason", (result) => {
        expect(resolveDisplayedResult(result, "gote")).toBe(result);
    });
});
