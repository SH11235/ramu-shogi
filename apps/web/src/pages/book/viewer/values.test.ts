import { expect, it } from "vitest";
import type { ViewerPosition } from "./context";
import { lastBookPly } from "./values";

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
