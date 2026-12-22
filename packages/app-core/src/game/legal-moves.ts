import {
    applyMoveWithState,
    type BoardState,
    getAllSquares,
    type PieceType,
    type PositionState,
    type Square,
} from "./board";
import {
    canReach,
    fileOf,
    hasUnpromotedPawnOnFile,
    inPromotionZone,
    isCheckmate,
    isDeadEnd,
    isKingAttacked,
    PROMOTABLE,
} from "./csa-move";

const HAND_TYPES: readonly PieceType[] = ["R", "B", "G", "S", "N", "L", "P"];

/**
 * 手番側の合法手 (USI、不成を含み、パスを除く)。エンジンを読み込まずに指せる画面で使う。
 *
 * 玉の無い側がある局面 (詰将棋の攻め方) も扱う。局面ごとに全部の手を試すので、探索には使わない。
 */
export function listLegalMoves(position: PositionState): string[] {
    const { board, hands, turn } = position;
    const squares = getAllSquares();
    const keepsKingSafe = (changes: Partial<BoardState>): boolean =>
        !isKingAttacked({ ...board, ...changes }, turn);

    const boardMoves = squares.flatMap((from) => {
        const piece = board[from];
        if (!piece || piece.owner !== turn) return [];
        return squares.flatMap((to) => {
            const target = board[to];
            if (target && (target.owner === turn || target.type === "K")) return [];
            if (!canReach(board, from, to, piece)) return [];
            const canPromote =
                !piece.promoted &&
                PROMOTABLE.has(piece.type) &&
                (inPromotionZone(from, turn) || inPromotionZone(to, turn));
            const mustPromote = !piece.promoted && isDeadEnd(piece.type, to, turn);
            const moves = [
                ...(canPromote ? [`${from}${to}+`] : []),
                ...(mustPromote ? [] : [`${from}${to}`]),
            ];
            // 成りの有無で自玉への利きは変わらない
            return keepsKingSafe({ [from]: null, [to]: piece }) ? moves : [];
        });
    });

    const canDrop = (type: PieceType, to: Square): boolean => {
        if (board[to] || isDeadEnd(type, to, turn)) return false;
        if (type === "P" && hasUnpromotedPawnOnFile(board, fileOf(to), turn)) return false;
        if (!keepsKingSafe({ [to]: { owner: turn, type } })) return false;
        // 歩を打って詰ます手は反則 (打ち歩詰め)
        return type !== "P" || !isCheckmate(applyMoveWithState(position, `P*${to}`).next);
    };
    const drops = HAND_TYPES.filter((type) => (hands[turn][type] ?? 0) > 0).flatMap((type) =>
        squares.filter((to) => canDrop(type, to)).map((to) => `${type}*${to}`),
    );
    return [...boardMoves, ...drops];
}
