import type { Player } from "@shogi/app-core";
import type { RshogiGameMeta, RshogiGameResult } from "@shogi/match-client";
import { formatKifEnding } from "./shogi-match/utils/kifEnding";
import type { KifEnding } from "./shogi-match/utils/kifFormat";

const kifReasons = new Map<string, { reason: string; summary: string }>([
    ["RESIGN", { reason: "resign", summary: "投了" }],
    ["TIME_UP", { reason: "timeout", summary: "時間切れ" }],
    ["ILLEGAL", { reason: "illegal_move", summary: "反則終了" }],
    ["OUTE_SENNICHITE", { reason: "oute_sennichite", summary: "連続王手の千日手" }],
    ["SENNICHITE", { reason: "sennichite", summary: "千日手" }],
]);

function observedEnding(result: RshogiGameResult, startSfen: string, plyCount: number): KifEnding {
    const winner = result.winner === "sente" ? "b" : result.winner === "gote" ? "w" : null;
    const ending =
        result.kind === "checkmate"
            ? { reason: "checkmate", summary: "詰み" }
            : kifReasons.get(result.endReason ?? "");
    if (ending) {
        return winner || ending.reason === "sennichite"
            ? formatKifEnding({ winner, reason: ending.reason }, startSfen, plyCount)
            : { summary: ending.summary };
    }
    if (winner) {
        const summary = winner === "b" ? "先手の勝ち" : "後手の勝ち";
        return result.kind === "jishogi" ? { summary, comment: "入玉勝ち" } : { summary };
    }
    if (result.kind === "draw") return { summary: "引き分け" };
    if (result.kind === "max_moves") return { summary: "最大手数" };
    if (result.kind === "abnormal") return { summary: "異常終了" };
    if (result.kind === "abort") return { specialMove: "中断", summary: "中断" };
    return { summary: "終局" };
}

export function rshogiReviewRecord(
    meta: RshogiGameMeta,
    startSfen: string,
    plyCount: number,
    result = meta.result,
) {
    return result ? { ...meta, ending: observedEnding(result, startSfen, plyCount) } : meta;
}

/** ライブの CSA 終局通知では、詰まされた側が投了して対局が終わる。 */
export function resolveDisplayedResult(
    result: RshogiGameResult | undefined,
    checkmatedSide: Player | undefined,
    source: "recorded" | "live" = "recorded",
): RshogiGameResult | undefined {
    if (
        result?.kind === "resignation" &&
        result.endReason === (source === "live" ? "RESIGN" : undefined) &&
        checkmatedSide !== undefined &&
        result.winner === (checkmatedSide === "sente" ? "gote" : "sente")
    ) {
        return { ...result, kind: "checkmate" };
    }
    return result;
}
