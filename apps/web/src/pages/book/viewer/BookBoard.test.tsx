import { createInitialPositionState, positionToBookKey } from "@shogi/app-core";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { BookBoard } from "./BookBoard";
import type { BoardOverride } from "./context";

const position = createInitialPositionState();

function arrowsOf(best: string | null, preview: string | null = null) {
    const { container } = render(
        <BookBoard
            cell={40}
            flipped={false}
            position={position}
            sfen={positionToBookKey(position)}
            lastMove={null}
            best={best}
            marks={null}
            preview={preview}
            override={null}
            onMove={() => undefined}
        />,
    );
    return [...container.querySelectorAll("[data-arrow]")]
        .map((arrow) => arrow.getAttribute("data-arrow"))
        .sort();
}

it.each([
    ["最善の手に太い矢印を 1 本だけ引く", "7g7f", null, ["primary"]],
    ["見ている行の手には、細い矢印を 1 本足す", "7g7f", "2g2f", ["primary", "secondary"]],
    ["最善の手の行を見ても、矢印は増えない", "7g7f", "7g7f", ["primary"]],
    ["成と不成は、矢印を 1 本にまとめる", "8h2b+", "8h2b", ["primary"]],
    ["最善の手が無くても、見ている行の手には引く", null, "5g5f", ["secondary"]],
    ["最善の手も見ている行も無ければ引かない", null, null, []],
] as const)("%s", (_, best, preview, expected) => {
    expect(arrowsOf(best, preview)).toEqual(expected);
});

it("マウスで押した後の矢印と Esc は、盤のフォーカスに取られない", () => {
    const onMove = vi.fn();
    const { container } = render(
        <BookBoard
            cell={40}
            flipped={false}
            position={position}
            sfen={positionToBookKey(position)}
            lastMove={null}
            best={null}
            marks={null}
            preview={null}
            override={null}
            onMove={onMove}
        />,
    );
    const square = (name: string) =>
        container.querySelector<HTMLElement>(`button[data-square="${name}"]`) as HTMLElement;
    const press = (name: string, detail: number) => {
        square(name).focus();
        fireEvent.click(square(name), { detail });
    };
    press("7g", 1);
    expect(document.activeElement).toBe(document.body);
    fireEvent.keyDown(document.body, { key: "Escape" });
    press("7f", 1);
    expect(onMove).not.toHaveBeenCalled();

    press("7g", 1);
    press("7f", 1);
    expect(onMove).toHaveBeenCalledWith("7g7f");

    // キーボードで選んだ駒は、そのまま盤の上を矢印で動かす。
    press("2g", 0);
    expect(document.activeElement).toBe(square("2g"));
    expect(screen.queryByRole("dialog")).toBeNull();
});

it("別の欄が選んだ駒は、盤にフォーカスが無くても Esc で放せる", () => {
    const onCancel = vi.fn();
    const board = (override: BoardOverride) => (
        <BookBoard
            cell={40}
            flipped={false}
            position={position}
            sfen={positionToBookKey(position)}
            lastMove={null}
            best={null}
            marks={null}
            preview={null}
            override={override}
            onMove={vi.fn()}
        />
    );
    const { rerender } = render(board({ position, onCancel }));
    // 放した Esc で、欄まで閉じない。
    expect(fireEvent.keyDown(document.body, { key: "Escape" })).toBe(false);
    expect(onCancel).toHaveBeenCalledOnce();
    rerender(board({ position }));
    expect(fireEvent.keyDown(document.body, { key: "Escape" })).toBe(true);
});
