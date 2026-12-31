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

/** 詰まされないかを調べる応手の数。どう受けても詰む局面で全部の合駒を調べると、画面が数秒止まる */
const MAX_TRIED = 48;

const mates = (position: PositionState, move: string): boolean => {
    const { next } = applyMoveWithState(position, move);
    return isKingInCheck(next) && isCheckmate(next);
};

/** 2 つのマスの離れ具合 (縦と横の大きいほう) */
const distance = (a: string, b: string): number =>
    Math.max(
        Math.abs(a.charCodeAt(0) - b.charCodeAt(0)),
        Math.abs(a.charCodeAt(1) - b.charCodeAt(1)),
    );

/**
 * 正解手順を外れた局面での、受け方の応手。次の 1 手で詰まされない手を、駒を取る手・玉が動く手・ほかの駒が動く手・
 * 駒を打つ手 (玉に近いマスから) の順に探す。見つからなければ、最初の手を返す。指せる手が無ければ null。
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
    // 1 つの応手を詰ませた手は、ほかの応手もたいてい詰ませるので先に試す
    let threat: string | undefined;
    const safe = moves.slice(0, MAX_TRIED).find((move) => {
        const { next } = applyMoveWithState(position, move);
        const attacks = listLegalMoves(next);
        if (threat && attacks.includes(threat) && mates(next, threat)) return false;
        threat = attacks.find((attack) => mates(next, attack));
        return !threat;
    });
    return safe ?? moves[0] ?? null;
}
