import { createInitialPositionState, positionToBookKey } from "@shogi/app-core";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { BookBoard } from "./BookBoard";
import type { BoardOverride } from "./context";

const position = createInitialPositionState();

function arrowsOf(moves: { usi: string; loss: number | null }[], preview: string | null = null) {
    const { container } = render(
        <BookBoard
            cell={40}
            flipped={false}
            position={position}
            sfen={positionToBookKey(position)}
            lastMove={null}
            moves={moves.map((move) => ({
                ...move,
                value: move.loss,
                depth: 1,
                origin: "book",
            }))}
            marks={null}
            preview={preview}
            override={null}
            onMove={() => undefined}
        />,
    );
    return [...container.querySelectorAll("[data-arrow]")].map((arrow) =>
        arrow.getAttribute("data-arrow"),
    );
}

it("1 位と、差が 30 以内の 3 位までに矢印を引く", () => {
    expect(
        arrowsOf([
            { usi: "7g7f", loss: 0 },
            { usi: "2g2f", loss: 30 },
            { usi: "5g5f", loss: 31 },
            { usi: "9g9f", loss: 31 },
        ]),
    ).toHaveLength(2);
    expect(
        arrowsOf([
            { usi: "7g7f", loss: 0 },
            { usi: "2g2f", loss: 1 },
            { usi: "5g5f", loss: 2 },
            { usi: "9g9f", loss: 3 },
        ]),
    ).toHaveLength(3);
});

it("値の無い手には、1 位でも近い手でもないので、矢印を引かない", () => {
    const unscored = [
        { usi: "2g2f", loss: null },
        { usi: "5g5f", loss: null },
    ];
    expect(arrowsOf([{ usi: "7g7f", loss: 0 }, ...unscored])).toEqual(["primary"]);
    expect(arrowsOf(unscored)).toEqual([]);
    expect(arrowsOf(unscored, "5g5f")).toEqual(["primary"]);
});

it("成と不成は、矢印を 1 本にまとめる", () => {
    const moves = [
        { usi: "8h2b+", loss: 0 },
        { usi: "8h2b", loss: 0 },
    ];
    expect(arrowsOf(moves)).toEqual(["primary"]);
    expect(arrowsOf(moves, "8h2b")).toEqual(["primary"]);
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
            moves={[]}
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
            moves={[]}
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
