import type { BoardState, Player, Square } from "./board";
import { canMoveOnBoard } from "./csa-move";
import { canPromoteOnMove } from "./move-notation";

const SQUARE = /^[1-9][a-i]$/;
const MOVE = /^([1-9][a-i])([1-9][a-i])(\+)?$/;
const DROP = /^[PLNSGBR]\*([1-9][a-i])$/;

export function numericSquare(square: string): string {
    return SQUARE.test(square) ? `${square[0]}${square.charCodeAt(1) - 96}` : square;
}

/** 表示専用。移動前の盤で駒と捕獲を確かめ、盤がない場合は元のUSIを保つ。 */
export function formatWesternMove(usi: string, mover: Player, board?: BoardState): string {
    const drop = DROP.exec(usi);
    if (drop) return `${usi[0]}*${numericSquare(drop[1])}`;
    const parsed = MOVE.exec(usi);
    if (!parsed || !board) return usi;
    const from = parsed[1] as Square;
    const to = parsed[2] as Square;
    const piece = board[from];
    const target = board[to];
    if (!piece || piece.owner !== mover || target?.owner === mover) return usi;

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
