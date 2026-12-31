import { createEmptyHands, createInitialBoard, type PositionState } from "@shogi/app-core";
import { act, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { usePositionEditHistory } from "./usePositionEditHistory";

const start: PositionState = {
    board: createInitialBoard(),
    hands: createEmptyHands(),
    turn: "sente",
    ply: 1,
};
const withHand = (P: number): PositionState => ({ ...start, hands: { sente: { P }, gote: {} } });

function render(position: PositionState) {
    const applyEditedPosition = vi.fn();
    const hook = renderHook(usePositionEditHistory, {
        initialProps: { editing: true, position, applyEditedPosition },
    });
    const show = (next: PositionState, editing = true) =>
        hook.rerender({ editing, position: next, applyEditedPosition });
    return { hook, show, applyEditedPosition };
}

it("取り下げられた編集は、戻す対象に残さない", () => {
    const { hook, show, applyEditedPosition } = render(start);
    const first = withHand(1);
    show(first);
    show(withHand(2));
    show(first);
    act(() => hook.result.current.undo?.());
    expect(applyEditedPosition).toHaveBeenCalledExactlyOnceWith(start);
    show(start);
    expect(hook.result.current.undo).toBeNull();
});

it("続けて戻したあとで取り下げられても、1 つずつ戻せる", () => {
    const { hook, show, applyEditedPosition } = render(start);
    const first = withHand(1);
    const second = withHand(2);
    show(first);
    show(second);
    act(() => hook.result.current.undo?.());
    show(first);
    act(() => hook.result.current.undo?.());
    show(start);
    show(second);
    act(() => hook.result.current.undo?.());
    expect(applyEditedPosition).toHaveBeenLastCalledWith(first);
});

it("同じ中身の作り直しは数えず、編集を閉じると控えを捨てる", () => {
    const { hook, show } = render(start);
    show({ ...start });
    expect(hook.result.current.undo).toBeNull();
    show(withHand(1));
    expect(hook.result.current.undo).not.toBeNull();
    show(withHand(1), false);
    show(withHand(1));
    expect(hook.result.current.undo).toBeNull();
});

it("さかのぼれる手数を超えて編集しても、始めたときの局面を覚えている", () => {
    const { hook, show } = render(start);
    expect(hook.result.current.original).toBeNull();
    for (let count = 1; count <= 250; count++) show(withHand(count));
    expect(hook.result.current.original).toBe(start);
    show({ ...start });
    expect(hook.result.current.original).toBeNull();
});
