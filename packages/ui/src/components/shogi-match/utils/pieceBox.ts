import type { PieceType, Player, PositionState, Square } from "@shogi/app-core";
import { cloneBoard, createEmptyHands, getAllSquares } from "@shogi/app-core";
import { countPieces, countTotalPieces } from "./boardUtils";
import { PIECE_CAP } from "./constants";

/** 駒箱に並べる順。 */
export const PIECE_BOX_ORDER: readonly PieceType[] = ["K", "R", "B", "G", "S", "N", "L", "P"];

/** 駒箱から組み立てる、並べ始めの形。 */
export type PieceBoxArrangement = "empty" | "tsume" | "twoKings";

const KING_SQUARES: Record<PieceBoxArrangement, Partial<Record<Player, Square>>> = {
    empty: {},
    tsume: { gote: "5a" },
    twoKings: { sente: "5i", gote: "5a" },
};

/** 駒箱に残っている枚数。玉は先手・後手に 1 枚ずつ、ほかの駒は両者で一組を分け合う。 */
export function remainingInBox(
    position: PositionState,
    owner: Player,
    pieceType: PieceType,
): number {
    const used =
        pieceType === "K" ? countPieces(position)[owner].K : countTotalPieces(position)[pieceType];
    return Math.max(0, PIECE_CAP[pieceType] - used);
}

/** 盤と駒台を空にして、並べ始めの形の玉だけを置く。詰将棋は攻め方（先手）から指す。 */
export function arrangeFromBox(
    position: PositionState,
    arrangement: PieceBoxArrangement,
): PositionState {
    const board = cloneBoard(position.board);
    for (const square of getAllSquares()) board[square] = null;
    for (const [owner, square] of Object.entries(KING_SQUARES[arrangement]) as [Player, Square][]) {
        board[square] = { owner, type: "K" };
    }
    return {
        ...position,
        board,
        hands: createEmptyHands(),
        turn: arrangement === "tsume" ? "sente" : position.turn,
        ply: 1,
    };
}

/** 盤上の駒を駒箱へ戻す（駒台には載せない）。 */
export function returnToBox(position: PositionState, square: Square): PositionState {
    return { ...position, board: { ...position.board, [square]: null } };
}
