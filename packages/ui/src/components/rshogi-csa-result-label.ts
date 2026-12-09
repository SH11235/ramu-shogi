import { type SimpleMessageId, t } from "@shogi/i18n";
import type { RshogiGameResult } from "@shogi/match-client";

const RESULT_KIND_LABEL: Record<RshogiGameResult["kind"], SimpleMessageId> = {
    resignation: "viewer.result.resignationLabel",
    checkmate: "viewer.result.checkmateLabel",
    time_expired: "viewer.result.timeoutLabel",
    draw: "viewer.result.repetitionLabel",
    jishogi: "viewer.result.enteringKingLabel",
    oute_sennichite: "viewer.result.perpetualCheckLabel",
    abort: "viewer.result.abortLabel",
    max_moves: "viewer.result.moveLimitLabel",
    abnormal: "viewer.result.abnormalLabel",
};

export function rshogiResultReason(result: RshogiGameResult): string {
    return result.endReason === "ILLEGAL"
        ? t("viewer.result.illegalLabel")
        : t(RESULT_KIND_LABEL[result.kind] ?? "viewer.result.finishedLabel");
}

export function isRshogiDraw(result: RshogiGameResult): boolean {
    return result.kind === "draw" || result.kind === "max_moves";
}
