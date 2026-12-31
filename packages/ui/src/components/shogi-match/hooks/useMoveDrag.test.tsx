import { createEmptyHands, createInitialBoard, type PositionState } from "@shogi/app-core";
import { act, render } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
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

function Screen({
    onRender = () => {},
    onSquareSelect = () => {},
}: {
    onRender?: () => void;
    onSquareSelect?: (square: string) => void;
}) {
    onRender();
    const [selection, setSelection] = useState<Selection | null>(null);
    const { handlers, layer } = useMoveDrag({
        enabled: true,
        position,
        positionKey: "1",
        setSelection,
        onSquareSelect,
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

describe("2 本の指", () => {
    afterEach(() => vi.useRealTimers());

    const setup = () => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        const onSquareSelect = vi.fn();
        const { container } = render(<Screen onSquareSelect={onSquareSelect} />);
        const square = (id: string) => container.querySelector(`[data-square="${id}"]`) as Element;
        document.elementFromPoint = () => square("7f");
        const send = (type: string, pointerId: number, on: Element, clientX = 0) =>
            act(async () => {
                on.dispatchEvent(
                    new PointerEvent(type, {
                        bubbles: true,
                        cancelable: true,
                        pointerId,
                        pointerType: "touch",
                        isPrimary: pointerId === 1,
                        clientX,
                    }),
                );
            });
        return {
            onSquareSelect,
            square,
            touch: (pointerId: number, on: Element) => send("pointerdown", pointerId, on),
            hold: () => act(async () => vi.advanceTimersByTime(300)),
            /** 掴んでいれば 7f に指す動き */
            moveAndRelease: async (pointerId: number) => {
                await send("pointermove", pointerId, document.body, 40);
                await send("pointerup", pointerId, document.body, 40);
            },
            held: () => document.querySelector(".z-drag img"),
        };
    };

    it("1 本だけなら、長押しで掴んで指せる", async () => {
        const t = setup();
        await t.touch(1, t.square("7g"));
        await t.hold();
        expect(t.held()).not.toBeNull();
        await t.moveAndRelease(1);
        expect(t.onSquareSelect).toHaveBeenCalledOnce();
    });

    it.each(["5e", "3c", "盤の外"])(
        "1 本目が %s に触れている間は、2 本目で自駒を長押ししても掴めない",
        async (first) => {
            const t = setup();
            await t.touch(1, first === "盤の外" ? document.body : t.square(first));
            await t.touch(2, t.square("7g"));
            await t.hold();
            expect(t.held()).toBeNull();
            await t.moveAndRelease(2);
            expect(t.onSquareSelect).not.toHaveBeenCalled();
        },
    );

    describe.each(["掴むのを待つ間", "掴んだ後"])("%s", (when) => {
        it.each(["5e", "3c", "2g"])(
            "2 本目が %s に触れたら、どちらを離しても指さない",
            async (second) => {
                const t = setup();
                await t.touch(1, t.square("7g"));
                if (when === "掴んだ後") await t.hold();
                await t.touch(2, t.square(second));
                await t.hold();
                expect(t.held()).toBeNull();
                await t.moveAndRelease(2);
                await t.moveAndRelease(1);
                expect(t.onSquareSelect).not.toHaveBeenCalled();
            },
        );
    });
});
