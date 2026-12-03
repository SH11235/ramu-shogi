import type { Player } from "./board";

/**
 * 終局理由
 */
type GameEndReason =
    | { kind: "time_expired"; loser: Player }
    | { kind: "resignation"; loser: Player }
    | { kind: "checkmate"; loser: Player }
    | { kind: "repetition" }
    | { kind: "perpetual_check"; loser: Player }
    | { kind: "win_declaration"; winner: Player };

/**
 * 対局結果
 */
export interface GameResult {
    /** 勝者 */
    winner: Player | null;
    /** 終了理由 */
    reason: GameEndReason;
    /** 終局時点での手数 */
    totalMoves: number;
}

/**
 * 終局理由を日本語で取得
 */
export function getReasonText(reason: GameEndReason): string {
    const playerLabel = (player: Player) => (player === "sente" ? "先手" : "後手");

    switch (reason.kind) {
        case "time_expired":
            return `${playerLabel(reason.loser)}が時間切れ`;
        case "resignation":
            return `${playerLabel(reason.loser)}が投了`;
        case "checkmate":
            return `${playerLabel(reason.loser)}が詰み`;
        case "win_declaration":
            return `${playerLabel(reason.winner)}が勝利宣言`;
        case "repetition":
            return "千日手";
        case "perpetual_check":
            return `${playerLabel(reason.loser)}の連続王手の千日手`;
    }
}

/**
 * 勝者ラベルを取得
 */
export function getWinnerLabel(winner: Player | null): string {
    if (winner === null) return "引き分け";
    return winner === "sente" ? "先手の勝ち" : "後手の勝ち";
}
