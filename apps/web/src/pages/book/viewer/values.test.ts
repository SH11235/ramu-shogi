import { expect, it } from "vitest";
import { openLine, startView } from "../view";
import type { ViewerPosition } from "./context";
import { gameLine, lastBookPly } from "./values";

/** `x` は候補手に無い手、`o` は載っている手。 */
const line = (marks: string) =>
    [...` ${marks}`].map((_, ply) => ({
        ply,
        move: ply ? `m${ply}` : null,
        moves: marks[ply] === "o" ? [{ usi: `m${ply + 1}` }] : [],
    })) as unknown as ViewerPosition[];

it.each([
    ["oox", 2],
    ["ooxx", 2],
    // 途中で定跡に戻る手順では、「ここまで」と言えない。
    ["oxo", null],
    ["xx", null],
    ["ooo", null],
])("手順が %s のとき、続けて定跡に載っているのは %s 手目まで", (marks, last) => {
    expect(lastBookPly(line(marks))).toBe(last);
});

it("棋譜の線は、棋譜の手までとする。先へ動かした手と、定跡から延ばした続きは数えない", () => {
    const game = { start: "s", startPly: 0, moves: ["m1", "m2"] };
    const { view } = openLine(startView({ ...game, moves: [] }), game, "kifu");
    const plies = (at: typeof view) => gameLine(at, line("ooox"))?.map(({ ply }) => ply);
    expect(plies(view)).toEqual([0, 1, 2]);
    const longer = { ...game, moves: ["m1", "m2", "m3", "m4"] };
    expect(plies({ ...view, line: longer })).toEqual([0, 1, 2]);
    expect(plies({ ...view, line: { ...game, moves: ["m1", "x"] } })).toBeUndefined();
});
