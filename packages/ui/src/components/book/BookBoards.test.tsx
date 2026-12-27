import { createInitialPositionState, STUDY_HIRATE_SFEN } from "@shogi/app-core";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ShogiBoard } from "../shogi-board";
import { boardToGrid } from "../shogi-match/utils/positionUtils";
import { BookHand, BookMiniBoard, handPieceOffset } from "./BookBoards";

afterEach(cleanup);

it("左の空きは省略時に残し、指定したときだけ隠す", () => {
    const grid = boardToGrid(createInitialPositionState().board);
    const view = render(<ShogiBoard grid={grid} showBoardLabels />);
    const left = () => view.container.firstElementChild?.children[1].firstElementChild;
    expect(left()?.classList.contains("hidden")).toBe(false);
    const original = view.container.innerHTML;
    view.rerender(<ShogiBoard grid={grid} showBoardLabels balanceLeftLabelSpace />);
    expect(view.container.innerHTML).toBe(original);
    view.rerender(<ShogiBoard grid={grid} showBoardLabels balanceLeftLabelSpace={false} />);
    expect(left()?.classList.contains("hidden")).toBe(true);
});

it("空の駒台と7種類で高さを保ち、向きと枚数を区別する", () => {
    const select = vi.fn();
    const v = render(<BookHand owner="gote" hand={{}} />);
    const height = v.container.firstElementChild?.className;
    expect(v.getByText("☖")).toBeTruthy();
    const hand = { R: 1, B: 1, G: 1, S: 1, L: 1, N: 1, P: 12 };
    v.rerender(<BookHand owner="gote" hand={hand} onSelect={select} />);
    expect(v.container.firstElementChild?.className).toBe(height);
    const first = () => v.getAllByRole("img")[0].getAttribute("src");
    expect(v.getAllByRole("img")).toHaveLength(7);
    expect(first()).toMatch(/^\/pieces\/white_/);
    fireEvent.click(v.getByText("12"));
    expect(select).toHaveBeenCalledWith("P");
    v.rerender(<BookHand owner="gote" hand={hand} flipBoard />);
    expect(v.container.firstElementChild?.className).toContain("flex-col-reverse");
    expect(first()).toMatch(/^\/pieces\/black_/);
});

it("駒台の駒の位置は、持っている駒だけを順に数え、マスが小さい画面では駒の高さを保つ", () => {
    const hand = { R: 1, S: 2, P: 3 };
    expect(handPieceOffset(hand, "R", 48)).toBeCloseTo(1);
    expect(handPieceOffset(hand, "P", 48)).toBeCloseTo(3);
    expect(handPieceOffset(hand, "S", 20)).toBeCloseTo(4.2);
});

it("小盤の反転で升と駒の向きが替わり、印は升と一緒に移る", () => {
    const props = { sfen: STUDY_HIRATE_SFEN, cellSize: 12, marked: new Set(["9a", "7f"]) };
    const v = render(<BookMiniBoard {...props} />);
    const cells = () => v.container.querySelectorAll("[data-cell]");
    expect(cells()).toHaveLength(81);
    expect(cells()[0].querySelector("img")?.src).toContain("/pieces/white_lance.webp");
    v.rerender(<BookMiniBoard {...props} flipBoard />);
    expect(cells()[80].getAttribute("data-cell")).toBe("9a");
    expect(cells()[80].querySelector("img")?.src).toContain("/pieces/black_lance.webp");
    expect(v.container.querySelectorAll(".border-shogi-selected-ring")).toHaveLength(2);
    expect(v.container.textContent).toBe("");
});

it("小盤は、大きさを省くと幅いっぱいになり、最後の手の升と矢印を描く", () => {
    const lastMove = { from: "2g", to: "2f" };
    const arrow = { from: "8c", to: "8d", side: "gote", emphasis: "primary" } as const;
    const v = render(<BookMiniBoard sfen={STUDY_HIRATE_SFEN} lastMove={lastMove} arrow={arrow} />);
    const board = v.container.firstElementChild as HTMLElement;
    expect(board.style.width).toBe("100%");
    expect(v.container.querySelectorAll("[data-cell]")).toHaveLength(81);
    expect(v.container.querySelector("svg")).not.toBeNull();
    v.rerender(<BookMiniBoard sfen={STUDY_HIRATE_SFEN} cellSize={12} />);
    expect(v.container.querySelector("svg")).toBeNull();
});
