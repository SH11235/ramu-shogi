import type { Square } from "@shogi/app-core";
import { correct, type Draft, squares } from "../image/reading";

/** 升に `picked` を置く。`""` なら消し、null なら置いてある駒を成り・相手の駒と順に替える。 */
export function place(draft: Draft, square: Square, picked: string | null) {
    const i = squares.indexOf(square);
    const code = draft.cells[i].piece;
    if (picked !== null) {
        // 玉は 1 枚ずつなので、置き直しは移動になる。
        const old =
            picked.toUpperCase() === "K" ? draft.cells.findIndex((c) => c.piece === picked) : -1;
        return correct(old < 0 ? draft : correct(draft, old, ""), i, picked);
    }
    if (!code) return draft;
    const type = code.slice(-1);
    if (!code.startsWith("+") && !"KkGg".includes(type)) return correct(draft, i, `+${type}`);
    return correct(draft, i, type === type.toUpperCase() ? type.toLowerCase() : type.toUpperCase());
}
