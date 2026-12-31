import type { BoardState, Player, Square } from "./board";
import { canMoveOnBoard } from "./csa-move";
import { canPromoteOnMove } from "./move-notation";

const SQUARE = /^[1-9][a-i]$/;
const MOVE = /^([1-9][a-i])([1-9][a-i])(\+)?$/;
const DROP = /^[PLNSGBR]\*([1-9][a-i])$/;

export function numericSquare(square: string): string {
    return SQUARE.test(square) ? `${square[0]}${square.charCodeAt(1) - 96}` : square;
}

/**
 * 表示専用。移動前の盤で駒と捕獲を確かめる。盤と合わない手は、駒を推し量らずに移動元と移動先だけを
 * 数字で示し（例: 77-76）、読めない手は「?」にする（内部の座標の書き方は見せない）。
 */
export function formatWesternMove(usi: string, mover: Player, board?: BoardState): string {
    if (usi.toLowerCase() === "pass") return "pass";
    const drop = DROP.exec(usi);
    if (drop) return `${usi[0]}*${numericSquare(drop[1])}`;
    const parsed = MOVE.exec(usi);
    if (!parsed) return "?";
    const from = parsed[1] as Square;
    const to = parsed[2] as Square;
    const piece = board?.[from];
    const target = board?.[to];
    if (!board || !piece || piece.owner !== mover || target?.owner === mover) {
        return `${numericSquare(from)}-${numericSquare(to)}${parsed[3] ?? ""}`;
    }

    // ピンされた駒を数えず、すでに成った駒と未成の同種駒も区別する。
    const ambiguous = (Object.keys(board) as Square[]).some((alternate) => {
        if (alternate === from) return false;
        const other = board[alternate];
        return (
            other?.owner === mover &&
            other.type === piece.type &&
            Boolean(other.promoted) === Boolean(piece.promoted) &&
            canMoveOnBoard(board, alternate, to)
        );
    });
    const pieceName = piece.promoted ? `+${piece.type}` : piece.type;
    const origin = ambiguous ? numericSquare(from) : "";
    const completion = parsed[3] ?? (canPromoteOnMove(board, from, to) ? "=" : "");
    return `${pieceName}${origin}${target ? "x" : "-"}${numericSquare(to)}${completion}`;
}
