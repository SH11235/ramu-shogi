import type { Square } from "@shogi/app-core";
import { correct, type Draft, squares } from "../image/reading";

export function place(draft: Draft, square: Square, picked: string | null) {
    const i = squares.indexOf(square);
    const code = draft.cells[i].piece;
    if (picked !== null) return correct(draft, i, picked);
    if (!code) return draft;
    const type = code.slice(-1);
    if (!code.startsWith("+") && !"KkGg".includes(type)) return correct(draft, i, `+${type}`);
    return correct(draft, i, type === type.toUpperCase() ? type.toLowerCase() : type.toUpperCase());
}
