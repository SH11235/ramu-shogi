import type {
    GameRecordDetail,
    GameRecordSource,
    GameRecordSummary,
    GameRecordVisibility,
} from "@shogi/api-contract";
import { formatDateTime, type SimpleMessageId, t } from "@shogi/i18n";
import { formatKifEnding } from "@shogi/ui/components/shogi-match/utils/kifEnding";
import type { KifEnding } from "@shogi/ui/components/shogi-match/utils/kifFormat";
import { parseGameRecordDate } from "@shogi/ui/components/shogi-match/utils/kifFormat";

/** 公開設定の表示名（API の値をそのまま見せない）。 */
export const VISIBILITY_LABELS: Record<GameRecordVisibility, SimpleMessageId> = {
    private: "common.privateVisibilityLabel",
    unlisted: "games.visibility.unlistedLabel",
    public: "games.visibility.publicLabel",
};

/** 棋譜の出どころの表示名。 */
export const SOURCE_LABELS: Record<GameRecordSource, SimpleMessageId> = {
    online_room: "games.result.sourceOnlineLabel",
    local_app: "games.result.sourceLocalLabel",
    import: "games.result.sourceImportLabel",
    csa_relay: "games.result.sourceCsaLabel",
};

const RESULT_REASON_LABELS: Readonly<Partial<Record<string, SimpleMessageId>>> = {
    resign: "games.result.resignedLabel",
    timeout: "games.result.timeOutLabel",
    sennichite: "games.result.repetitionLabel",
    oute_sennichite: "games.result.perpetualCheckLabel",
    disconnect: "games.result.disconnectedLabel",
    checkmate: "games.result.mateLabel",
    illegal_move: "games.result.illegalMoveLabel",
};

const CSA_REASON_CODES: Record<string, string> = {
    投了: "resign",
    時間切れ: "timeout",
    千日手: "sennichite",
    連続王手の千日手: "oute_sennichite",
    切断: "disconnect",
    詰み: "checkmate",
    反則: "illegal_move",
    切れ負け: "timeout",
    反則負け: "illegal_move",
    反則勝ち: "illegal_move",
};

type GameResultRecord = GameRecordSummary & Partial<Pick<GameRecordDetail, "metadata">>;

export function isCsaNoContest(game: GameResultRecord): boolean {
    if (game.source !== "csa_relay" || game.result?.winner) return false;
    const metadata = game.metadata;
    return (
        game.result?.reason === "no_contest" ||
        (typeof metadata === "object" &&
            metadata !== null &&
            !Array.isArray(metadata) &&
            metadata.resultKind === "no_contest")
    );
}

export function formatGameResult(game: GameResultRecord): string {
    if (!game.result) return t("games.result.unknownLabel");
    const reasonCode = game.result.reason;
    const reasonId = Object.hasOwn(RESULT_REASON_LABELS, reasonCode)
        ? RESULT_REASON_LABELS[reasonCode]
        : undefined;
    const reason = reasonId ? t(reasonId) : game.result.reason;
    if (!game.result.winner) {
        if (isCsaNoContest(game)) {
            return game.result.reason === "no_contest"
                ? t("games.result.noContestLabel")
                : t("games.result.noContestWithReason", { reason });
        }
        return t("games.result.drawWithReason", { reason });
    }

    const winner = game.participants.find(
        (participant) => participant.seat === game.result?.winner,
    );
    return t("games.result.winWithReason", {
        winner:
            winner?.displayNameSnapshot ??
            t(game.result.winner === "b" ? "common.senteLabel" : "common.goteLabel"),
        reason,
    });
}

export function publicGameKifEnding(
    game: GameResultRecord,
    startSfen: string,
    moveCount: number,
): KifEnding | undefined {
    const result = game.result;
    if (!result) return;
    if (isCsaNoContest(game)) {
        if (result.reason === "中断") return { specialMove: "中断", summary: "無勝負" };
        return result.reason === "no_contest"
            ? { summary: "無勝負" }
            : { summary: "無勝負", comment: result.reason };
    }
    const reason =
        game.source === "csa_relay"
            ? (CSA_REASON_CODES[result.reason] ?? result.reason)
            : result.reason;
    if (result.winner || reason === "sennichite") {
        return formatKifEnding({ winner: result.winner, reason }, startSfen, moveCount);
    }
    return result.reason === "draw"
        ? { summary: "引き分け" }
        : { summary: "引き分け", comment: result.reason };
}

/** 一覧の行に出す、秒を落とした日時。 */
export function formatGameDateShort(
    value: string | null,
    missing = t("games.result.unknownDate"),
): string {
    const date = value ? parseGameRecordDate(value) : null;
    return date ? formatDateTime(date, { dateStyle: "short", timeStyle: "short" }) : missing;
}

export function formatGameDate(
    value: string | null,
    missing = t("games.result.unknownDate"),
): string {
    if (!value) return missing;
    const date = parseGameRecordDate(value);
    return date
        ? formatDateTime(date, {
              year: "numeric",
              month: "numeric",
              day: "numeric",
              hour: "numeric",
              minute: "numeric",
              second: "numeric",
          })
        : t("games.result.unknownDate");
}
