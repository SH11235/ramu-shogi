import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { HIRATE } from "../book-test-support";
import { walkLine } from "../positions";
import { startView } from "../view";
import type { ViewerPosition } from "../viewer/context";
import { lineRows, originRows, topOfPly } from "./lineRows";

const MOVES = "2g2f 8c8d 7g7f 8d8e 8h7g 3c3d 7i8h 2b7g+ 8h7g 3a4b".split(" ");
/** 手数 `until` の局面までが定跡にある手順。 */
function lineUntil(until: number): ViewerPosition[] {
    return walkLine({ start: HIRATE, startPly: 0, moves: MOVES }).map((at) => ({
        ...at,
        passed: true,
        known: at.ply <= until,
        moves:
            at.ply <= until
                ? [{ usi: MOVES[at.ply], value: 10, loss: 0, depth: 1, origin: "book" as const }]
                : [],
    }));
}
const options = (line: ViewerPosition[]) => ({
    line,
    ply: 2,
    columns: 4 as const,
    from: 0,
    to: Infinity,
    view: startView({ start: HIRATE, startPly: 0, moves: MOVES }, 2),
    onSelect: vi.fn(),
    onMore: vi.fn(),
});

it("手数ごとに 1 行出す", () => {
    const rows = lineRows(options(lineUntil(10)));
    expect(rows.map(({ key }) => key)).toEqual(MOVES.map((_, i) => `ply ${i + 1}`));
    expect(topOfPly(rows, 3)).toBe(80);
});

/** 定跡に無い局面が `count` 手続く手順。 */
function longLine(count: number): ViewerPosition[] {
    const [start, ...rest] = lineUntil(3);
    const repeated = Array.from({ length: count + 3 }, (_, i) => rest[i % rest.length]);
    return [start, ...repeated].map((at, ply) => ({
        ...at,
        ply,
        known: ply <= 3,
        moves: ply <= 3 ? start.moves : [],
    }));
}

it("定跡に無い所は、20 手まで 1 手 1 行で出す", () => {
    const rows = lineRows(options(longLine(20)));
    expect(rows.map(({ key }) => key)).toEqual(
        Array.from({ length: 23 }, (_, i) => `ply ${i + 1}`),
    );
    render(rows[10].node());
    expect(screen.getAllByRole("button")).toHaveLength(1);
});

it("定跡に無い所がそれより長いと、区切りの下に 4 手ずつ詰める", () => {
    const rows = lineRows(options(longLine(23)));
    const packed = [5, 9, 13, 17, 21].map((ply) => `ply ${ply} 4`);
    expect(rows.map(({ key }) => key)).toEqual([
        "ply 1",
        "ply 2",
        "ply 3",
        "ply 4",
        "outside 5",
        ...packed,
        "ply 25 2",
    ]);
    expect(topOfPly(rows, 7)).toBe(topOfPly(rows, 5));
    expect(topOfPly(rows, 26)).toBe(topOfPly(rows, 25));
    render(rows[5].node());
    expect(screen.getAllByRole("button")).toHaveLength(4);
    expect(screen.getByRole("button", { name: /^5手目/ }).textContent).toMatch(/^5/);
});

it("元の手順の行は、その手数で選んだ手と、その手数の局面を渡す", () => {
    const actions = { chooseInOrigin: vi.fn(), backToOrigin: vi.fn() };
    const line = lineUntil(10);
    const others = ["7g7f", "9g9f", "1g1f"].map((usi) => ({ ...line[2].moves[0], usi }));
    line[2] = { ...line[2], moves: [...others, { ...others[0], usi: "2f2e" }] };
    const rows = originRows({ origin: line, columns: 3, actions });
    render(rows[2].node());
    fireEvent.click(screen.getByRole("button", { name: "3手目 2位 9六歩" }));
    expect(actions.chooseInOrigin).toHaveBeenCalledWith("9g9f", 2);
    fireEvent.click(screen.getByRole("button", { name: "3手目 ほか1" }));
    expect(actions.backToOrigin).toHaveBeenCalledWith(2);
    expect(originRows({ origin: [], columns: 3, actions })).toEqual([]);
});

it("通った手が候補手に無いときは、順位を付けずに出す", () => {
    const line = lineUntil(10);
    line[1] = { ...line[1], moves: [{ ...line[1].moves[0], usi: "3c3d" }] };
    const rows = lineRows(options(line));
    render(rows[1].node());
    expect(screen.getByRole("button", { pressed: true }).textContent).toBe("8四歩");
    expect(screen.getByRole("button", { pressed: false }).textContent).toBe("3四歩");
});
