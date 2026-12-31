import {
    applyMoveWithState,
    isCheckmate,
    isKingInCheck,
    listLegalMoves,
    type PositionState,
} from "@shogi/app-core";

/** 攻め方が次の 1 手で詰ませられるか */
function hasMateInOne(position: PositionState): boolean {
    return listLegalMoves(position).some((move) => {
        const { next } = applyMoveWithState(position, move);
        return isKingInCheck(next) && isCheckmate(next);
    });
}

/**
 * 正解手順を外れた局面での、受け方の応手。次の 1 手で詰まされない手を、駒を取る手・玉が動く手・ほかの駒が動く手・
 * 駒を打つ手の順に探す。どれも詰まされるなら、最初の手を返す。指せる手が無ければ null。
 */
export function chooseDefense(position: PositionState): string | null {
    const { board } = position;
    const rank = (move: string): number => {
        if (move[1] === "*") return 3;
        if (board[move.slice(2, 4) as keyof typeof board]) return 0;
        return board[move.slice(0, 2) as keyof typeof board]?.type === "K" ? 1 : 2;
    };
    const moves = listLegalMoves(position).sort((a, b) => rank(a) - rank(b));
    const safe = moves.find((move) => !hasMateInOne(applyMoveWithState(position, move).next));
    return safe ?? moves[0] ?? null;
}
