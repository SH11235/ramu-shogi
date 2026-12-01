import type {
    GameRecordDetail,
    GameRecordSource,
    GameRecordSummary,
    GameRecordVisibility,
    JsonValue,
} from "@shogi/api-contract";
import { formatKifEnding } from "@shogi/ui/components/shogi-match/utils/kifEnding";
import type { KifEnding } from "@shogi/ui/components/shogi-match/utils/kifFormat";
import { parseGameRecordDate } from "@shogi/ui/components/shogi-match/utils/kifFormat";

/** 公開設定の表示名（API の値をそのまま見せない）。 */
export const VISIBILITY_LABELS: Record<GameRecordVisibility, string> = {
    private: "非公開",
    unlisted: "限定公開",
    public: "公開",
};

/** 棋譜の出どころの表示名。 */
export const SOURCE_LABELS: Record<GameRecordSource, string> = {
    online_room: "オンライン対局",
    local_app: "アプリでの対局",
    import: "取り込み",
    csa_relay: "CSA 中継",
};

const RESULT_REASON_LABELS: Record<string, string> = {
    resign: "投了",
    timeout: "時間切れ",
    sennichite: "千日手",
    oute_sennichite: "連続王手の千日手",
    disconnect: "切断",
    checkmate: "詰み",
    illegal_move: "反則",
};

const CSA_REASON_CODES: Record<string, string> = {
    ...Object.fromEntries(
        Object.entries(RESULT_REASON_LABELS).map(([code, label]) => [label, code]),
    ),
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
    if (!game.result) return "結果不明";
    const reason = RESULT_REASON_LABELS[game.result.reason] ?? game.result.reason;
    if (!game.result.winner) {
        if (isCsaNoContest(game)) {
            return reason === "no_contest" ? "無勝負" : `無勝負 (${reason})`;
        }
        return `引き分け (${reason})`;
    }

    const winner = game.participants.find(
        (participant) => participant.seat === game.result?.winner,
    );
    return `${winner?.displayNameSnapshot ?? (game.result.winner === "b" ? "先手" : "後手")} 勝ち (${reason})`;
}

/** 消費時間を記録しないサーバーが保存した棋譜の metadata には無い。中身の検証は KIF を作る側で行う */
export function savedMoveElapsedMs(metadata: JsonValue): JsonValue | undefined {
    if (typeof metadata !== "object" || metadata === null || Array.isArray(metadata)) {
        return undefined;
    }
    return metadata.moveElapsedMs;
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

export function formatGameDate(value: string | null, missing = "不明"): string {
    return value ? (parseGameRecordDate(value)?.toLocaleString("ja-JP") ?? "不明") : missing;
}
