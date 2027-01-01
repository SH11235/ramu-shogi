import type { PieceType, Player, PositionState, Square } from "@shogi/app-core";
import type { ShogiBoardPiece } from "../../shogi-board";
import type { DropResult } from "../dnd/types";
import { usePieceDnd } from "../dnd/usePieceDnd";
import type { PromotionSelection, Selection, SideSetting } from "../types";

/** 対局中、いまの手番の駒をドラッグで動かせるか。盤に受け口を渡すかどうかも、これで決める。 */
export function canDragPlayMove({
    isMatchRunning,
    sides,
    turn,
    promotionSelection,
}: {
    isMatchRunning: boolean;
    sides: Record<Player, SideSetting>;
    turn: Player;
    promotionSelection: PromotionSelection | null;
}): boolean {
    return isMatchRunning && sides[turn].role === "human" && promotionSelection === null;
}

export interface PlayMoveDndOptions {
    /** 盤で手を指せる間か（成るかどうかを選んでいる間は含めない） */
    enabled: boolean;
    position: Pick<PositionState, "board" | "turn"> | null;
    /** 局面を表すキー。掴んでいる間に替わったら掴むのをやめる */
    positionKey: string;
    setSelection: (selection: Selection | null) => void;
    onSquareSelect: (square: string, shiftKey: boolean, picked: Selection) => void;
}

/**
 * 駒をドラッグして指す操作。掴んだ駒を選んだ状態にし、離したマスを押したのと同じ道で指すので、
 * 合法手の判定・成りの選択・指せない理由の知らせは、押して指すときと変わらない。
 */
export function usePlayMoveDnd({
    enabled,
    position,
    positionKey,
    setSelection,
    onSquareSelect,
}: PlayMoveDndOptions) {
    const selectionOf = ({ origin }: Pick<DropResult, "origin">): Selection =>
        origin.type === "board"
            ? { kind: "square", square: origin.square }
            : { kind: "hand", piece: origin.pieceType };

    const dndController = usePieceDnd({
        disabled: !enabled,
        positionKey,
        // 盤と駒台の外で離しても、駒は消さずに選んだままにする。
        config: { outsideAreaBehavior: "cancel" },
        onStart: (origin) => setSelection(selectionOf({ origin })),
        onCancel: (_, reason) => {
            if (reason === "escape" || reason === "secondPointer") setSelection(null);
        },
        onDrop: ({ origin, payload, target }) => {
            if (target.type !== "board") return;
            if (origin.type === "board" && origin.square === target.square) return;
            const wasPromoted =
                origin.type === "board" && position?.board[origin.square]?.promoted === true;
            // Shift を押しながら運ぶと成った駒の影になる。押して指すときの Shift と同じ意味にする。
            onSquareSelect(
                target.square,
                payload.isPromoted && !wasPromoted,
                selectionOf({ origin }),
            );
        },
    });

    return {
        dndController,
        handlePiecePointerDown: (
            square: string,
            piece: ShogiBoardPiece,
            event: React.PointerEvent,
        ) => {
            if (!enabled || piece.owner !== position?.turn) return;
            dndController.startDrag(
                { type: "board", square: square as Square },
                {
                    owner: piece.owner,
                    pieceType: piece.type as PieceType,
                    isPromoted: piece.promoted ?? false,
                },
                event,
            );
        },
        handleHandPiecePointerDown: (
            owner: Player,
            pieceType: PieceType,
            event: React.PointerEvent,
        ) => {
            if (!enabled || owner !== position?.turn) return;
            dndController.startDrag(
                { type: "hand", owner, pieceType },
                { owner, pieceType, isPromoted: false },
                event,
            );
        },
    };
}
