import type { Square } from "@shogi/app-core";
import { correct, type Draft, squares } from "../image/reading";

/** 升の駒を `piece` にする。`from` があれば、その升から動かす。`""` なら消す。 */
export function put(draft: Draft, square: Square, piece: string, from?: Square): Draft {
    const to = squares.indexOf(square);
    // 玉は 1 枚ずつなので、置き直しは移動になる。
    const old =
        piece.toUpperCase() === "K"
            ? draft.cells.findIndex((cell) => cell.piece === piece)
            : from
              ? squares.indexOf(from)
              : to;
    if (draft.cells[to].piece === piece && (old < 0 || old === to)) return draft;
    return correct(old < 0 ? draft : correct(draft, old, ""), to, piece);
}

/** 置いてある駒を、成り・相手の駒と順に替える。 */
export function turnOver(draft: Draft, square: Square): Draft {
    const i = squares.indexOf(square);
    const code = draft.cells[i].piece;
    const type = code.slice(-1);
    if (!code.startsWith("+") && !"KkGg".includes(type)) return correct(draft, i, `+${type}`);
    return correct(draft, i, type === type.toUpperCase() ? type.toLowerCase() : type.toUpperCase());
}
