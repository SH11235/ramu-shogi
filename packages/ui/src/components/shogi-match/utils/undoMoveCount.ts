import type { Player } from "@shogi/app-core";
import type { SideSetting } from "../types";

/**
 * 「待った」で戻す手数（使えなければ 0）。自分の指した最後の手を取り消す。
 * 人 対 人と、AI が考えている間は直前の手がそれに当たる。自分の番では、AI の返した手も戻す。
 * `playedMoves` は、この対局で指した手の数。
 */
export function undoMoveCount(
    sides: Record<Player, Pick<SideSetting, "role">>,
    turn: Player,
    playedMoves: number,
): 0 | 1 | 2 {
    const isAi = { sente: sides.sente.role === "engine", gote: sides.gote.role === "engine" };
    if (isAi.sente && isAi.gote) return 0;
    const count = isAi[turn] || (!isAi.sente && !isAi.gote) ? 1 : 2;
    return playedMoves >= count ? count : 0;
}
