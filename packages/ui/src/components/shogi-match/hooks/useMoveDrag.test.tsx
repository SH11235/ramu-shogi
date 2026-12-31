import { createEmptyHands, createInitialBoard, type PositionState } from "@shogi/app-core";
import { act, render } from "@testing-library/react";
import { useState } from "react";
import { expect, it, vi } from "vitest";
import { ShogiBoard } from "../../shogi-board";
import { grabPiece } from "../dnd/drag-test-support";
import type { Selection } from "../types";
import { boardToGrid } from "../utils/positionUtils";
import { useMoveDrag } from "./useMoveDrag";

const position: PositionState = {
    board: createInitialBoard(),
    hands: createEmptyHands(),
    turn: "sente",
    ply: 1,
};

function Screen({ onRender }: { onRender: () => void }) {
    onRender();
    const [selection, setSelection] = useState<Selection | null>(null);
    const { handlers, layer } = useMoveDrag({
        enabled: true,
        position,
        positionKey: "1",
        setSelection,
        onSquareSelect: () => {},
        flipBoard: false,
    });
    return (
        <>
            {layer}
            <ShogiBoard
                grid={boardToGrid(position.board)}
                selectedSquare={selection?.kind === "square" ? selection.square : null}
                onPiecePointerDown={handlers.onPiecePointerDown}
            />
        </>
    );
}

it("掴んだ駒を動かしている間は、盤のある画面を描き直さない", async () => {
    const onRender = vi.fn();
    const { container } = render(<Screen onRender={onRender} />);
    const square = (id: string) => container.querySelector(`[data-square="${id}"]`) as Element;
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
        callback(0);
        return 1;
    });
    const drop = await grabPiece(square("7g"), square("7f"));
    onRender.mockClear();
    for (const id of ["7e", "7d", "7c"]) {
        document.elementFromPoint = () => square(id);
        await act(async () => {
            document.dispatchEvent(
                new PointerEvent("pointermove", { pointerId: 1, clientX: 60, clientY: 0 }),
            );
        });
    }
    expect(document.querySelector(".z-drag img")).not.toBeNull();
    expect(onRender).not.toHaveBeenCalled();
    await drop();
    vi.restoreAllMocks();
});
