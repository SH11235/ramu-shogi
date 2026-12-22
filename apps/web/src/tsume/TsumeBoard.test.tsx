import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { TsumeBoard } from "./TsumeBoard";
import { parseTsumeProblem } from "./tsumePlay";

const PROBLEM = parseTsumeProblem(
    "8k/6n2/7L1/9/9/9/9/9/9 b Rr2b4g4s3n3l18p 1|R*2a 1a1b 2a2b+|2c2a+:1a2a 2c2b+:1a2b R*1b:1a1b/2a2b:1b1c",
);

const square = (id: string) => {
    const found = document.querySelector(`[data-square="${id}"]`);
    if (!found) throw new Error(`マスが無い: ${id}`);
    return found;
};
const click = (element: Element) => fireEvent.click(element);
/** 相手の応手を待ってから、連打とみなされない間を置く */
const wait = () => {
    act(() => vi.advanceTimersByTime(1000));
    act(() => vi.advanceTimersByTime(600));
};
const rook = () => screen.getByRole("button", { name: /飛 1枚/ });
const button = (name: string) => screen.getByRole("button", { name });

const status = () => screen.getByRole("status").textContent;

beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
});
afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

function renderBoard() {
    const onSolved = vi.fn();
    render(
        <TsumeBoard
            problem={PROBLEM}
            onSolved={onSolved}
            onLeave={() => {}}
            next={() => <button type="button">次</button>}
        />,
    );
    return onSolved;
}

it("正解を指すと受け方が応じ、詰ませると次へ進める", () => {
    const onSolved = renderBoard();
    click(rook());
    click(square("2a"));
    wait();
    click(square("2a"));
    click(square("2b"));
    click(button("成る"));
    expect(onSolved).toHaveBeenCalledOnce();
    expect(status()).toContain("詰み");
    expect(button("次")).toBeTruthy();
});

it("詰まない王手は受け方が逃れ、盤を押すか「1手戻す」で指し直せる", () => {
    const onSolved = renderBoard();
    click(rook());
    click(square("1b"));
    wait();
    expect(status()).toMatch(/後手/);
    expect(status()).toContain("詰みません");
    click(square("5e"));
    expect(rook()).toBeTruthy();
    click(square("2c"));
    click(square("2a"));
    wait();
    click(button("1手戻す"));
    expect(square("2c").querySelector("img")).toBeTruthy();
    expect(onSolved).not.toHaveBeenCalled();
});

it("答えを見ても、解いたことにはしない", () => {
    const onSolved = renderBoard();
    wait();
    click(button("答え"));
    for (let i = 0; i < 4; i++) wait();
    expect(status()).toContain("詰み");
    expect(onSolved).not.toHaveBeenCalled();
    click(button("もう一度"));
    expect(rook().hasAttribute("disabled")).toBe(false);
});

it("手を戻した直後の連打で、答えを始めない", () => {
    renderBoard();
    click(rook());
    click(square("5e"));
    expect(status()).toContain("王手ではない手");
    click(square("5e"));
    expect(status()).toContain("王手ではない手");
    click(button("1手戻す"));
    click(button("答え"));
    expect(rook().hasAttribute("disabled")).toBe(false);
});

it("誤った手のあとに持ち駒を押すと、手を戻してその駒を選ぶ", () => {
    renderBoard();
    click(square("2c"));
    click(square("2b"));
    click(button("成らない"));
    wait();
    click(rook());
    expect(rook().getAttribute("aria-pressed")).toBe("true");
    expect(square("2c").querySelector("img")).toBeTruthy();
});
