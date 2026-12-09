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
