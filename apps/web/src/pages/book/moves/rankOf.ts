import type { BookMove } from "@shogi/book-client";

/** 定跡の順位。評価値の同じ手は、同じ順位にする。定跡に無い手は null。 */
export function rankOf(moves: readonly BookMove[], usi: string): number | null {
    const move = moves.find((move) => move.usi === usi);
    if (!move) return null;
    const first = move.value === null ? move : moves.find(({ value }) => value === move.value);
    return moves.indexOf(first ?? move) + 1;
}
