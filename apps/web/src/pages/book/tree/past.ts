import type { BookMove } from "@shogi/book-client";
import { rankOf } from "../moves/rankOf";
import type { ViewerPosition } from "../viewer/context";

/** いままでの手の列に並べる、1 つの手。 */
export interface PastMove {
    usi: string;
    /** 定跡に載っていない手は null。 */
    book: BookMove | null;
    /** 定跡の順位。評価値の同じ手は、同じ順位。 */
    rank: number | null;
    /** 渡された棋譜で指した手。 */
    played: boolean;
}

/**
 * 局面 `from` で指せる手。指した手 `chosen`・棋譜の手 `played`・指すと定跡の局面に着く手 `returning` が定跡に
 * 無ければ、この順で先頭に足す。
 */
export function pastMoves(
    from: ViewerPosition,
    chosen: string,
    played: string | null,
    returning: readonly string[] = [],
): PastMove[] {
    const known = from.moves.map(({ usi }) => usi);
    const outside = [...new Set([chosen, played, ...returning])].filter(
        (usi) => usi !== null && !known.includes(usi),
    );
    return [...outside, ...known].flatMap((usi) =>
        usi === null
            ? []
            : {
                  usi,
                  book: from.moves.find((move) => move.usi === usi) ?? null,
                  rank: rankOf(from.moves, usi),
                  played: usi === played,
              },
    );
}
