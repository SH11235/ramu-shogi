import type { RshogiGameResult } from "@shogi/match-client";

const RESULT_KIND_LABEL: Record<RshogiGameResult["kind"], string> = {
    resignation: "投了",
    checkmate: "詰み",
    time_expired: "時間切れ",
    draw: "千日手",
    jishogi: "入玉勝ち",
    oute_sennichite: "連続王手千日手",
    abort: "中断",
    max_moves: "最大手数",
    abnormal: "異常終了",
};

export function rshogiResultReason(result: RshogiGameResult): string {
    return result.endReason === "ILLEGAL" ? "反則" : (RESULT_KIND_LABEL[result.kind] ?? "終局");
}

export function isRshogiDraw(result: RshogiGameResult): boolean {
    return result.kind === "draw" || result.kind === "max_moves";
}
