import { describe, expect, it, vi } from "vitest";
import { type BookView, choose, goTo, openLine, openSimilar, startView } from "../view";
import type { BookViewer } from "./context";
import { stepsOf } from "./steps";

const line = (...moves: string[]) => ({ start: "start", startPly: 0, moves });
const RECORD = ["x", "y", "z"];
/** 1 位の手で、棋譜の先へ 2 手延ばして見せている。 */
const SHOWN = [...RECORD, "book1", "book2"];

function at(view: BookView, moves: readonly string[]) {
    const actions = { goTo: vi.fn(), backToOrigin: vi.fn() };
    const { startPly } = view.line;
    const points = [null, ...moves].map((move, i) => ({ move, ply: startPly + i }));
    const viewer = { view, line: points, current: { ply: view.ply }, actions };
    return { ...actions, steps: stepsOf(viewer as unknown as BookViewer) };
}

describe("棋譜の上", () => {
    const kifu = (ply: number) =>
        goTo(openLine(startView(line()), line(...RECORD), "kifu").view, ply, SHOWN).view;

    it("全体の手数を棋譜の長さで書き、終わりで 1 度止める", () => {
        const { steps, goTo } = at(kifu(1), SHOWN);
        expect(steps.position).toBe("1 / 3");
        steps.toEnd();
        steps.by(10);
        expect(goTo.mock.calls).toEqual([[3], [3]]);
    });

    it("終わりから先は、定跡の続きの終わりまで送る", () => {
        const { steps, goTo } = at(kifu(3), SHOWN);
        expect([steps.position, steps.canGoForward]).toEqual(["3 / 3", true]);
        steps.toEnd();
        expect(goTo).toHaveBeenCalledWith(5);
    });
});

describe("途中で止めた棋譜の上", () => {
    const { view } = openLine(startView(line()), line("x", "y"), "kifu", {
        ply: 2,
        cut: { usi: "z" },
    });

    it("止めた手より先へは、延ばした先があっても送らない", () => {
        const { steps, goTo } = at(view, ["x", "y", "book1"]);
        expect(steps.canGoForward).toBe(false);
        steps.by(1);
        expect(goTo).toHaveBeenLastCalledWith(2);
    });

    it("終わりから自分で指した先では、1 手ずつ送れる", () => {
        const first = choose(view, "p", ["x", "y"]).view;
        const own = choose(first, "q", ["x", "y", "p"]).view;
        const { steps, goTo } = at(own, ["x", "y", "p", "q", "book1"]);
        expect([own.ply, steps.position, steps.canGoForward]).toEqual([4, "4手目", true]);
        steps.by(-1);
        expect(goTo).toHaveBeenLastCalledWith(3);
        steps.by(1);
        expect(goTo).toHaveBeenLastCalledWith(5);
    });
});

it("棋譜でない手順では、延ばした長さを全体の手数に見せない", () => {
    const { steps } = at(startView(line("a", "b"), 1), ["a", "b", "c"]);
    expect(steps.position).toBe("1手目");
});

it("似た局面を開いた所から、探した元の手順へ手送りで戻れる", () => {
    const from = startView(line("a", "b"), 2);
    const found = { sfen: "found", turn: "sente", squares: [] } as never;
    const { view } = openSimilar(from, [found], 0);
    const { steps, backToOrigin, goTo } = at(view, ["p", "q"]);
    expect(steps.canGoBack).toBe(true);
    steps.by(-1);
    expect(backToOrigin).toHaveBeenLastCalledWith(2);
    steps.toStart();
    expect(backToOrigin).toHaveBeenLastCalledWith(0);
    steps.by(1);
    expect(goTo).toHaveBeenCalledWith(view.ply + 1);
});
