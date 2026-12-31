import {
    applyMoveWithState,
    getAllSquares,
    isCheckmate,
    isKingInCheck,
    listLegalMoves,
    type PositionState,
    type Square,
} from "@shogi/app-core";

/** 打つ駒を試す順。安い駒から使う */
const DROP_ORDER = "PLNSGBR";

/** 攻め方が次の 1 手で詰ませられるか */
function hasMateInOne(position: PositionState): boolean {
    return listLegalMoves(position).some((move) => {
        const { next } = applyMoveWithState(position, move);
        return isKingInCheck(next) && isCheckmate(next);
    });
}

/** 2 つのマスの離れ具合 (縦と横の大きいほう) */
const distance = (a: string, b: string): number =>
    Math.max(
        Math.abs(a.charCodeAt(0) - b.charCodeAt(0)),
        Math.abs(a.charCodeAt(1) - b.charCodeAt(1)),
    );

/**
 * 正解手順を外れた局面での、受け方の応手。次の 1 手で詰まされない手を、駒を取る手・玉が動く手・ほかの駒が動く手・
 * 駒を打つ手 (玉に近いマスから) の順に探す。どれも詰まされるなら、最初の手を返す。指せる手が無ければ null。
 */
export function chooseDefense(position: PositionState): string | null {
    const { board, turn } = position;
    const king = getAllSquares().find(
        (square) => board[square]?.type === "K" && board[square].owner === turn,
    );
    const priority = (move: string): number => {
        const to = move.slice(2, 4) as Square;
        if (move[1] === "*") {
            return 10 + distance(king ?? to, to) * 10 + DROP_ORDER.indexOf(move[0]);
        }
        if (board[to]) return 0;
        return board[move.slice(0, 2) as Square]?.type === "K" ? 1 : 2;
    };
    const moves = listLegalMoves(position).sort((a, b) => priority(a) - priority(b));
    const safe = moves.find((move) => !hasMateInOne(applyMoveWithState(position, move).next));
    return safe ?? moves[0] ?? null;
}
