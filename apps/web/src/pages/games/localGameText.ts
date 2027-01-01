import { type SimpleMessageId, t } from "@shogi/i18n";
import { formatListDateTime } from "@shogi/ui/components/list-date-time";
import { type PlayRecord, playRecordNames } from "@shogi/ui/record/play";
import type { LocalGame } from "../../lib/localGames";

const REASON_LABELS = {
    resignation: "games.result.resignedLabel",
    time_expired: "games.result.timeOutLabel",
    checkmate: "games.result.mateLabel",
    repetition: "games.result.repetitionLabel",
    perpetual_check: "games.result.perpetualCheckLabel",
    win_declaration: "games.result.declarationLabel",
} satisfies Record<NonNullable<PlayRecord["result"]>["reason"]["kind"], SimpleMessageId>;

export function localGameTitle(record: PlayRecord): string {
    const names = playRecordNames(record);
    return `${names.sente} vs ${names.gote}`;
}

/** 結果の 1 行。同じ名前どうしの対局では、勝った側を先手・後手で書く。 */
export function localGameResult({ result, moves, sides, players, nnue }: PlayRecord): string {
    if (!result) return t("games.local.unfinishedLabel", { count: moves.length });
    const reason = t(REASON_LABELS[result.reason.kind]);
    if (result.winner === null) return t("games.result.drawWithReason", { reason });
    const names = playRecordNames({ sides, players, nnue });
    const winner =
        names.sente === names.gote
            ? t(result.winner === "sente" ? "common.senteLabel" : "common.goteLabel")
            : names[result.winner];
    if (winner === t("match.matchConditions.youLabel")) {
        return t("games.result.youWinWithReason", { reason });
    }
    return t("games.result.winWithReason", { winner, reason });
}

export const localGameDate = (game: LocalGame): string =>
    formatListDateTime(game.updatedAt) ?? t("games.result.unknownDate");
