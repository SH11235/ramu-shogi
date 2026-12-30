import type { Piece, PieceType, Player, PositionState, Square } from "@shogi/app-core";
import type { MutableRefObject } from "react";
import {
    arrangeFromBox,
    type PieceBoxArrangement,
    remainingInBox,
    returnToBox,
} from "../utils/pieceBox";

export interface PieceBoxConfig {
    /** これから置く駒の持ち主 */
    owner: Player;
    setOwner: (owner: Player) => void;
    /** 駒箱から選んで、置くマスを待っている駒。選んでいなければ null */
    picked: PieceType | null;
    pick: (pieceType: PieceType) => void;
    /** 盤の上で選んで、動かす先を待っている駒。選んでいなければ null */
    moving: { square: Square; piece: Piece } | null;
    toggleMovingPromotion: () => void;
    returnMoving: () => void;
    /** 選んでいる駒を放す */
    release: () => void;
    arrange: (arrangement: PieceBoxArrangement) => void;
}

/** 開始局面の編集で、駒箱の駒を選ぶ・盤の駒を駒箱へ戻す・並べ始めの形にする操作。 */
export function usePieceBox({
    editAllowed,
    position,
    positionRef,
    owner,
    setOwner,
    picked,
    setPicked,
    fromSquare,
    setFromSquare,
    applyEditedPosition,
    setPiecePromotion,
    showSenteSide,
}: {
    editAllowed: boolean;
    position: PositionState;
    positionRef: MutableRefObject<PositionState>;
    owner: Player;
    setOwner: (owner: Player) => void;
    picked: PieceType | null;
    setPicked: (pieceType: PieceType | null) => void;
    fromSquare: Square | null;
    setFromSquare: (square: Square | null) => void;
    applyEditedPosition: (next: PositionState) => unknown;
    setPiecePromotion: (square: Square, promoted: boolean) => void;
    /** 先手が手前に来る向きにする */
    showSenteSide: () => void;
}): PieceBoxConfig {
    const movingPiece = fromSquare ? position.board[fromSquare] : null;
    const moving = fromSquare && movingPiece ? { square: fromSquare, piece: movingPiece } : null;
    // 盤に置いても駒台に足しても駒箱の駒は減るので、残りが無くなったらその場で選択を外す。
    if (picked && remainingInBox(position, owner, picked) === 0) setPicked(null);
    const release = () => {
        setPicked(null);
        setFromSquare(null);
    };

    return {
        owner,
        setOwner,
        picked,
        pick: (pieceType) => {
            setFromSquare(null);
            setPicked(pieceType);
        },
        moving,
        toggleMovingPromotion: () => {
            if (!editAllowed || !moving) return;
            // 選んだまま残すと、次に別のマスを押したときにこの駒が動いてしまう。
            release();
            setPiecePromotion(moving.square, !moving.piece.promoted);
        },
        returnMoving: () => {
            if (!editAllowed || !moving) return;
            release();
            applyEditedPosition(returnToBox(positionRef.current, moving.square));
        },
        release,
        arrange: (arrangement) => {
            if (!editAllowed) return;
            release();
            applyEditedPosition(arrangeFromBox(positionRef.current, arrangement));
            // 詰将棋は攻め方の先手を手前にして読む。
            if (arrangement === "tsume") showSenteSide();
        },
    };
}
