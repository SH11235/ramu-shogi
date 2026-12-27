import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { HIRATE } from "../book-test-support";
import { walkLine } from "../positions";
import type { ViewerPosition } from "../viewer/context";
import { lineRows } from "./lineRows";

const MOVES = "2g2f 8c8d 7g7f 8d8e 8h7g 3c3d".split(" ");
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
    start: "開始局面",
    notation: "japanese" as const,
    height: 32,
    onSelect: vi.fn(),
    onMore: vi.fn(),
});
const textOf = (line: ViewerPosition[], ply: number) => {
    const { container, unmount } = render(lineRows(options(line))[ply].node());
    const { textContent } = container.querySelector("button") as HTMLElement;
    unmount();
    return textContent;
};

it("始まりの局面から、1 手に 1 行出す", () => {
    const rows = lineRows(options(lineUntil(10)));
    expect(rows.map(({ key }) => key)).toEqual(["0", "1", "2", "3", "4", "5", "6"]);
    expect(textOf(lineUntil(10), 0)).toBe("0開始局面");
    expect(textOf(lineUntil(10), 1)).toBe("1☗2六歩+10");
});

it("取り返す手は「同」と書く", () => {
    const moves = ["2g2f", "2c2d", "2f2e", "2d2e"];
    const line = walkLine({ start: HIRATE, startPly: 0, moves }).map((at) => ({
        ...at,
        passed: true,
        known: false,
        moves: [],
    }));
    expect(textOf(line, 3)).toMatch(/^3☗2五歩/);
    expect(textOf(line, 4)).toMatch(/^4☖同歩/);
});

it("行を押すとその手数へ、「別の手 n」を押すとその手の候補へ移る", () => {
    const line = lineUntil(10);
    const [best] = line[1].moves;
    line[1] = { ...line[1], moves: [{ ...best, usi: "3c3d" }, best, { ...best, usi: "1c1d" }] };
    const given = options(line);
    render(lineRows(given)[2].node());
    fireEvent.click(screen.getByRole("button", { name: "2手目 ☖8四歩 評価値 +10" }));
    expect(given.onSelect).toHaveBeenCalledWith(2);
    fireEvent.click(screen.getByRole("button", { name: "2手目 別の手2" }));
    expect(given.onMore).toHaveBeenCalledWith(2);
});

it("値の無い手には、そう書く", () => {
    const line = lineUntil(10);
    const [best] = line[1].moves;
    line[1] = { ...line[1], moves: [{ ...best, value: null }] };
    expect(textOf(line, 2)).toBe("2☖8四歩—値なし");
});

it("定跡から外れた手にだけ「定跡にない」と書き、その先の手には何も書かない", () => {
    const line = lineUntil(2);
    line[2] = { ...line[2], moves: [{ ...line[2].moves[0], usi: "9g9f" }] };
    expect(textOf(line, 3)).toBe("3☗7六歩定跡にない");
    expect(textOf(line, 4)).toBe("4☖8五歩");
    // 後で定跡の局面に戻る手順なら、そこで終わりに見えないように書く。
    line[4] = lineUntil(10)[4];
    expect(textOf(line, 3)).toBe("3☗7六歩一度外れる");
});
