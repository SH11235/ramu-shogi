import { createEmptyHands, createInitialBoard, type PositionState } from "@shogi/app-core";
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ShogiBoardPiece } from "../../shogi-board";
import type { DropTarget } from "../dnd/types";
import { canDragPlayMove, usePlayMoveDnd } from "./usePlayMoveDnd";

let target: DropTarget | null = null;
vi.mock("../dnd/hitDetection", () => ({
    getDropTarget: () => target,
    dropTargetEquals: (a: unknown, b: unknown) => a === b,
}));

const human = { role: "human" as const };
const engine = { role: "engine" as const, engineId: "internal" };
const pawn: ShogiBoardPiece = { owner: "sente", type: "P" };

function setup(enabled = true) {
    const position: PositionState = {
        board: createInitialBoard(),
        hands: createEmptyHands(),
        turn: "sente",
        ply: 1,
    };
    const setSelection = vi.fn();
    const onSquareSelect = vi.fn();
    const { result, rerender } = renderHook(
        ({ positionKey }) =>
            usePlayMoveDnd({ enabled, position, positionKey, setSelection, onSquareSelect }),
        { initialProps: { positionKey: "1" } },
    );
    const at = (type: string, clientX: number, init: MouseEventInit = {}) =>
        Object.defineProperty(
            new MouseEvent(type, { bubbles: true, clientX, clientY: 0, ...init }),
            "pointerId",
            { value: 1 },
        );
    const down = {
        pointerId: 1,
        pointerType: "mouse",
        isPrimary: true,
        clientX: 0,
        clientY: 0,
        target: document.body,
        currentTarget: document.body,
        preventDefault: () => {},
        stopPropagation: () => {},
    } as unknown as React.PointerEvent;
    /** 掴んで、離す所まで動かす。離した所は `to`（盤と駒台の外なら null）。 */
    const drag = (grab: () => void, to: DropTarget | null, whileHolding = () => {}) => {
        act(() => {
            grab();
            target = to;
            document.dispatchEvent(at("pointermove", 40));
        });
        whileHolding();
        act(() => {
            document.dispatchEvent(at("pointerup", 40));
        });
    };
    return {
        setSelection,
        onSquareSelect,
        down,
        changePosition: () => rerender({ positionKey: "2" }),
        drag,
        grabSquare: (square: string, piece: ShogiBoardPiece) => () =>
            result.current.handlePiecePointerDown(square, piece, down),
        grabHand: (owner: "sente" | "gote") => () =>
            result.current.handleHandPiecePointerDown(owner, "P", down),
    };
}

afterEach(() => {
    target = null;
});

describe("canDragPlayMove", () => {
    const base = { isMatchRunning: true, sides: { sente: human, gote: engine }, turn: "sente" };
    it.each([
        ["自分の番", {}, true],
        ["AI の番", { turn: "gote" }, false],
        ["一時停止中・終局後", { isMatchRunning: false }, false],
        ["成るかどうかを選んでいる間", { promotionSelection: {} }, false],
    ])("%s", (_, overrides, expected) => {
        const args = { promotionSelection: null, ...base, ...overrides };
        expect(canDragPlayMove(args as Parameters<typeof canDragPlayMove>[0])).toBe(expected);
    });
});

describe("usePlayMoveDnd", () => {
    it("掴んだ駒を選び、離したマスを押したのと同じ道で指す", () => {
        const t = setup();
        t.drag(t.grabSquare("7g", pawn), { type: "board", square: "7f" });
        const picked = { kind: "square", square: "7g" };
        expect(t.setSelection).toHaveBeenCalledExactlyOnceWith(picked);
        expect(t.onSquareSelect).toHaveBeenCalledExactlyOnceWith("7f", false, picked);
    });

    it("持ち駒も掴んで打てる", () => {
        const t = setup();
        t.drag(t.grabHand("sente"), { type: "board", square: "5e" });
        const picked = { kind: "hand", piece: "P" };
        expect(t.setSelection).toHaveBeenCalledExactlyOnceWith(picked);
        expect(t.onSquareSelect).toHaveBeenCalledExactlyOnceWith("5e", false, picked);
    });

    it.each<[string, DropTarget | null]>([
        ["盤の外", null],
        ["駒台", { type: "hand", owner: "sente" }],
        ["元のマス", { type: "board", square: "7g" }],
    ])("%sで離したら、選んだままにして指さない", (_, to) => {
        const t = setup();
        t.drag(t.grabSquare("7g", pawn), to);
        expect(t.setSelection).toHaveBeenCalledOnce();
        expect(t.onSquareSelect).not.toHaveBeenCalled();
    });

    it("掴んでいる間に局面が替わったら、離しても指さない", () => {
        const t = setup();
        t.drag(t.grabSquare("7g", pawn), { type: "board", square: "7f" }, t.changePosition);
        expect(t.setSelection).toHaveBeenCalledOnce();
        expect(t.onSquareSelect).not.toHaveBeenCalled();
    });

    it("掴んでいる間に Esc を押したら、選択を外し、離しても指さない", () => {
        const t = setup();
        t.drag(t.grabSquare("7g", pawn), { type: "board", square: "7f" }, () =>
            act(() => {
                document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
            }),
        );
        expect(t.setSelection).toHaveBeenLastCalledWith(null);
        expect(t.onSquareSelect).not.toHaveBeenCalled();
    });

    it("相手の駒と、使えない間の自分の駒は掴めない", () => {
        const t = setup();
        t.drag(t.grabSquare("3c", { owner: "gote", type: "P" }), { type: "board", square: "3d" });
        t.drag(t.grabHand("gote"), { type: "board", square: "5e" });
        const disabled = setup(false);
        disabled.drag(disabled.grabSquare("7g", pawn), { type: "board", square: "7f" });
        for (const { setSelection, onSquareSelect } of [t, disabled]) {
            expect(setSelection).not.toHaveBeenCalled();
            expect(onSquareSelect).not.toHaveBeenCalled();
        }
    });
});
