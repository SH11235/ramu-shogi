import type { PieceType, Player } from "@shogi/app-core";
import type { PointerEvent, ReactElement, Ref, RefObject } from "react";
import { useImperativeHandle, useRef } from "react";
import type { ShogiBoardPiece } from "../../shogi-board";
import { DragGhost } from "../dnd/DragGhost";
import { type PlayMoveDndOptions, usePlayMoveDnd } from "./usePlayMoveDnd";

interface MoveDragOptions extends PlayMoveDndOptions {
    flipBoard: boolean;
}

interface MoveDragHandlers {
    onPiecePointerDown?: (square: string, piece: ShogiBoardPiece, event: PointerEvent) => void;
    onHandPiecePointerDown?: (owner: Player, pieceType: PieceType, event: PointerEvent) => void;
}

/**
 * 駒を押して指せる盤を、駒を掴んで動かしても指せるようにする。`handlers` を盤と駒台に渡し（指せない間は
 * 空）、`layer` を画面のどこかに 1 つ置く。
 */
export function useMoveDrag(options: MoveDragOptions): {
    handlers: MoveDragHandlers;
    layer: ReactElement;
} {
    const layerRef = useRef<Required<MoveDragHandlers>>(null);
    return {
        handlers: options.enabled
            ? {
                  onPiecePointerDown: (...grab) => layerRef.current?.onPiecePointerDown(...grab),
                  onHandPiecePointerDown: (...grab) =>
                      layerRef.current?.onHandPiecePointerDown(...grab),
              }
            : {},
        layer: <MoveDragLayer {...options} ref={layerRef} />,
    };
}

/** 掴んだ駒の影。動かしている間の状態をここだけに持ち、盤と画面を描き直さない。 */
function MoveDragLayer({
    ref,
    flipBoard,
    ...options
}: MoveDragOptions & { ref: Ref<Required<MoveDragHandlers>> }): ReactElement {
    const { dndController, handlePiecePointerDown, handleHandPiecePointerDown } =
        usePlayMoveDnd(options);
    useImperativeHandle(ref, () => ({
        onPiecePointerDown: handlePiecePointerDown,
        onHandPiecePointerDown: handleHandPiecePointerDown,
    }));
    return (
        <DragGhost
            ref={dndController.ghostRef as RefObject<HTMLDivElement>}
            dndState={dndController.state}
            ownerOrientation={flipBoard ? "gote" : "sente"}
        />
    );
}
