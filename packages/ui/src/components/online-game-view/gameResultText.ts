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

/**
 * 研究ノートに保存する終局理由。保存した値は後で別の言語で開かれるので、表示言語によらず
 * 決まった値 (これまで保存してきた日本語) にし、画面に出すときに `translateSavedGameEndReason` で訳す
 */
const SAVED_GAME_END_REASONS: Record<string, string> = {
    resign: "投了",
    checkmate: "詰み",
    timeout: "時間切れ",
    sennichite: "千日手",
    oute_sennichite: "連続王手の千日手",
    illegal_move: "反則",
    disconnect: "切断不戦敗",
};

export function savedGameEndReason(result: GameResult): string {
    return Object.hasOwn(SAVED_GAME_END_REASONS, result.reason)
        ? SAVED_GAME_END_REASONS[result.reason]
        : result.reason;
}

/** 保存した終局理由を表示言語で出す。知らない値はそのまま */
export function translateSavedGameEndReason(value: string): string {
    const code = Object.keys(SAVED_GAME_END_REASONS).find(
        (key) => SAVED_GAME_END_REASONS[key] === value,
    );
    return code ? t(GAME_END_REASONS[code]) : value;
}

export function formatGameEndReason(result: GameResult): string {
    return Object.hasOwn(GAME_END_REASONS, result.reason)
        ? t(GAME_END_REASONS[result.reason])
        : result.reason;
}
