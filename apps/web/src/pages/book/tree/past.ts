import type { BookMove } from "@shogi/book-client";
import { rankOf } from "../moves/rankOf";
import type { BookView } from "../view";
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

/** 局面 `from` で指せる手。指した手と棋譜の手が定跡に無ければ、先頭に足す。 */
export function pastMoves(from: ViewerPosition, chosen: string, played: string | null): PastMove[] {
    const known = from.moves.map(({ usi }) => usi);
    const outside = [...new Set([chosen, played])].filter(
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

/** 最善のほかの手を、自分で選んだ手数。開いた手順と渡された棋譜の手は、選んだ手に数えない。 */
export function forkPlies(line: readonly ViewerPosition[], ply: number, view: BookView): number[] {
    const { opened } = view;
    const shares = opened.line.start === view.line.start;
    const route = shares ? opened.shown : [];
    const parted = line.slice(1).findIndex(({ move }, i) => move !== route[i]);
    if (parted < 0) return [];
    return line.flatMap(({ ply: at, move }, i) => {
        if (i <= parted || at > ply) return [];
        const [best] = line[i - 1].moves;
        return best && best.usi !== move ? [at] : [];
    });
}
