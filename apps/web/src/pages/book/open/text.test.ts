import { expect, it } from "vitest";
import { HIRATE } from "../book-test-support";
import { seenPlace } from "../link";
import { sampleLine } from "../sample";
import { type BookView, openLine, startView } from "../view";
import { placeName, startText } from "./text";

const BOOK = { id: "a1", name: "my-book.ybb" };
const LOOSE = { start: HIRATE.replace(" b ", " w "), startPly: 7, moves: ["8c8d"] };
const first = startView(sampleLine("yagura"));
const place = (view: BookView) => seenPlace({ ...view, given: "1" });

it("似た局面は、それを探した棋譜の名前で呼び、始まりを開始局面と書かない", () => {
    const names: [string, string] = ["甲", "乙"];
    const kifu = openLine(first, sampleLine("yagura"), "kifu", { ply: 4, names }).view;
    const similar = place(openLine(kifu, LOOSE, "similar").view);
    expect(placeName(similar, BOOK).join("")).toBe("甲 対 乙");
    expect(startText(similar, BOOK)).toBe("似た局面");
});

it("局面から始めた手順の始まりは、手番で言う", () => {
    const pasted = (startPly: number) =>
        startText(place(openLine(first, { ...LOOSE, startPly }, "pasted").view), BOOK);
    expect([pasted(6), pasted(7)]).toEqual(["先手番", "後手番"]);
    expect(startText(place(first), BOOK)).toBe("開始局面");
});

it("名前の無い棋譜は、長さで呼ぶ", () => {
    const line = sampleLine("yagura");
    const kifu = place(openLine(first, line, "kifu", { ply: 4 }).view);
    expect(placeName(kifu, BOOK)).toEqual([`${line.moves.length}手の棋譜`]);
});
