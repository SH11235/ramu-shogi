import { type SimpleMessageId, t } from "@shogi/i18n";
import type { GameResult } from "@shogi/match-client";

const GAME_END_REASONS: Record<string, SimpleMessageId> = {
    resign: "onlineGame.result.resignationReason",
    checkmate: "onlineGame.result.checkmateReason",
    timeout: "onlineGame.result.timeoutReason",
    sennichite: "onlineGame.result.repetitionReason",
    oute_sennichite: "onlineGame.result.perpetualCheckReason",
    illegal_move: "onlineGame.result.illegalMoveReason",
    disconnect: "onlineGame.result.disconnectReason",
};

export function formatGameResultTitle(
    result: GameResult,
    playerNames: { b: string; w: string },
): string {
    const winnerName =
        result.winner === "b" ? playerNames.b : result.winner === "w" ? playerNames.w : null;
    return winnerName
        ? t("onlineGame.result.winnerMessage", { winnerName })
        : t("onlineGame.result.drawMessage");
}

export function formatGameEndReason(result: GameResult): string {
    return Object.hasOwn(GAME_END_REASONS, result.reason)
        ? t(GAME_END_REASONS[result.reason])
        : result.reason;
}
