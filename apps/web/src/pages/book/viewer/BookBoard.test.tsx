import { createInitialPositionState, parseStudySfen, positionToBookKey } from "@shogi/app-core";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { type ArrowMoves, BookBoard } from "./BookBoard";
import type { BoardOverride } from "./context";

const position = createInitialPositionState();

const NO_ARROWS: ArrowMoves = { best: null, played: null, preview: null };

function show(moves: Partial<ArrowMoves>, at = position, cell = 40) {
    const { container } = render(
        <BookBoard
            cell={cell}
            flipped={false}
            position={at}
            sfen={positionToBookKey(at)}
            lastMove={null}
            arrows={{ ...NO_ARROWS, ...moves }}
            marks={null}
            narrow={false}
            override={null}
            onMove={() => undefined}
        />,
    );
    return [...container.querySelectorAll("[data-arrow]")];
}

it.each([
    ["最善の手に塗った矢印を 1 本だけ引く", { best: "7g7f" }, ["primary"]],
    [
        "棋譜で指した手には、中を抜いた矢印を引く",
        { best: "7g7f", played: "2g2f" },
        ["outline", "primary"],
    ],
    ["棋譜の手が最善なら、塗った矢印だけにする", { best: "7g7f", played: "7g7f" }, ["primary"]],
    [
        "行の手を見ている間は、その手の矢印だけにする",
        { best: "7g7f", played: "3g3f", preview: "2g2f" },
        ["primary"],
    ],
    ["最善の手の行を見ても、矢印は増えない", { best: "7g7f", preview: "7g7f" }, ["primary"]],
    ["成と不成は、矢印を 1 本にまとめる", { best: "8h2b+", preview: "8h2b" }, ["primary"]],
    ["最善の手が無くても、見ている行の手には引く", { preview: "5g5f" }, ["primary"]],
    ["最善の手も見ている行も無ければ引かない", {}, []],
])("%s", (_, moves, expected) => {
    const arrows = show(moves).map((arrow) => arrow.getAttribute("data-arrow"));
    expect(arrows.sort()).toEqual(expected);
});

it("駒打ちの矢印は、駒台のその駒から引く", () => {
    const held = parseStudySfen("4k4/9/9/9/9/9/9/9/4K4 b RP");
    const [drop] = show({ best: "P*5e" }, held);
    // 右の駒台の、下から 2 つ目の駒。盤の右端は 9。
    const [x] = (drop.querySelector("path")?.getAttribute("d") ?? "").match(/[\d.]+/g) ?? [];
    expect(drop.hasAttribute("data-drop")).toBe(true);
    expect(Number(x)).toBeGreaterThan(9);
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
            arrows={null}
            marks={null}
            narrow={false}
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
            arrows={null}
            marks={null}
            narrow={false}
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
