import { expect, it } from "vitest";
import { HIRATE } from "../book-test-support";
import { openLine, startView } from "../view";
import { readGivenText } from "./read";
import { isOpenRecord } from "./receive";

const read = (text: string) => {
    const given = readGivenText(text);
    if (given.kind !== "record") throw new Error("棋譜として読めない");
    return given.record;
};
const GAME = read("position startpos moves 7g7f 3c3d");
const POSITION = read(`sfen ${HIRATE.replace("1B5R1", "1B4R2")} 1`);
const first = startView({ start: HIRATE, startPly: 0, moves: ["2g2f"] });

it("渡した棋譜は、そこから分岐しても開いているとみなし、短い棋譜は別のものとみなす", () => {
    expect(isOpenRecord(first, GAME)).toBe(false);
    const { view } = openLine(first, GAME.line, "kifu");
    expect(isOpenRecord(view, GAME)).toBe(true);
    const branched = openLine(view, first.line, "book").view;
    expect(isOpenRecord(branched, GAME)).toBe(true);
    expect(isOpenRecord(view, read("position startpos moves 7g7f"))).toBe(false);
});

it("渡した局面は、手を進めても開いているとみなす", () => {
    expect(isOpenRecord(first, POSITION)).toBe(false);
    const { view } = openLine(first, POSITION.line, "pasted");
    const moved = { ...view, line: { ...view.line, moves: ["7g7f"] } };
    expect(isOpenRecord(moved, POSITION)).toBe(true);
});
