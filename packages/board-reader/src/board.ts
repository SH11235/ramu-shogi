import type { PieceCode } from "./types";

const totals: Record<string, number> = { P: 18, L: 4, N: 4, S: 4, G: 4, B: 2, R: 2, K: 2 };
export const basePiece = (piece: PieceCode) => piece.replace("+", "").toUpperCase();
type Board = readonly PieceCode[];
export interface BoardIssue {
    kind: "doublePawn" | "missingKing" | "duplicateKing" | "deadPiece" | "tooMany";
    piece: PieceCode;
    squares: number[];
}

export function* issues(board: Board): Generator<BoardIssue> {
    const groups: Record<string, number[]> = {};
    const byFile: Record<string, number[]> = {};
    const kings: Record<string, number[]> = { K: [], k: [] };
    for (const [i, piece] of board.entries()) {
        if (!piece) continue;
        const upper = piece.toUpperCase(),
            row = Math.floor(i / 9),
            depth = piece === upper ? row : 8 - row;
        if (((upper === "P" || upper === "L") && depth === 0) || (upper === "N" && depth < 2))
            yield { kind: "deadPiece", piece, squares: [i] };
        const kind = basePiece(piece);
        groups[kind] ??= [];
        groups[kind].push(i);
        if (upper === "P") {
            const key = piece + (i % 9);
            byFile[key] ??= [];
            const squares = byFile[key];
            squares.push(i);
            if (squares.length === 2) yield { kind: "doublePawn", piece, squares };
        }
        if (upper === "K") {
            const squares = kings[piece];
            squares.push(i);
            if (squares.length === 2) yield { kind: "duplicateKing", piece, squares };
        }
    }
    for (const [piece, squares] of Object.entries(groups)) {
        if (squares.length > totals[piece]) yield { kind: "tooMany", piece, squares };
    }
    // 玉の欠落は画像から置き場所を特定できないので、自動補正の対象外。
    for (const piece of ["K", "k"])
        if (!kings[piece].length) yield { kind: "missingKing", piece, squares: [] };
}

export function validateBoard(board: Board): BoardIssue[] {
    return Array.from(issues(board));
}
export function missingPieces(board: Board): Record<string, number> {
    const remaining = { ...totals };
    for (const piece of board) {
        if (!piece) continue;
        const kind = basePiece(piece);
        remaining[kind] = Math.max(0, remaining[kind] - 1);
    }
    return remaining;
}
export function toSfen(b: Board) {
    const rows = [];
    for (let r = 0; r < 9; r++) {
        let s = "",
            n = 0;
        for (const c of b.slice(r * 9, r * 9 + 9))
            if (c === "") n++;
            else {
                s += (n || "") + c;
                n = 0;
            }
        rows.push(s + (n || ""));
    }
    return rows.join("/");
}
export const rotate = (b: Board) =>
    b.map((c) => (c === c.toUpperCase() ? c.toLowerCase() : c.toUpperCase())).reverse();
