import type { AddedGroup } from "@shogi/book-client";
import { expect, it } from "vitest";
import { HIRATE } from "../book-test-support";
import { walkLine } from "../positions";
import { addedRows } from "./addedRows";

const line = { start: HIRATE, startPly: 0, moves: ["2g2f"] };
const [start, after] = walkLine(line).map(({ sfen }) => sfen);
const step = (sfen: string, ply: number, usi: string, value: number | null) => ({
    sfen,
    ply,
    usi,
    value,
    depth: 20,
});
const group = (id: string, steps: AddedGroup["steps"], from: AddedGroup["line"]): AddedGroup => ({
    id,
    addedAt: 0,
    steps,
    line: from,
    connected: true,
});

it("一緒に足した途中の手は出さず、手数の順に並べる", () => {
    const rows = addedRows(
        [
            group("a", [step(start, 0, "2g2f", null), step(after, 1, "8c8d", 38)], line),
            group("b", [step(start, 0, "7g7f", 40)], { ...line, moves: [] }),
        ],
        "japanese",
        3,
    );
    expect(rows.map(({ at, move, value }) => [at, move, value])).toEqual([
        ["0手目", "☗7六歩", 40],
        ["1手目 ☗2六歩 の次", "☖8四歩", 38],
    ]);
});

it("ファイルから読み込んだ手は、つながりが無いので全部を出す", () => {
    const rows = addedRows(
        [group("a", [step(start, 0, "2g2f", 12), step(after, 1, "8c8d", 38)], null)],
        "japanese",
        3,
    );
    expect(rows.map(({ at, move }) => [at, move])).toEqual([
        ["0手目", "☗2六歩"],
        ["1手目", "☖8四歩"],
    ]);
});

it("同じ手は使われる最後の値の 1 行にし、値が先の手から決まる手には値を出さない", () => {
    const rows = addedRows(
        [
            group("a", [step(start, 0, "9g9f", 10)], null),
            group("b", [step(start, 0, "9g9f", 90)], null),
            group("c", [step(start, 0, "2g2f", 123)], { ...line, moves: [] }),
            group("d", [step(after, 1, "8c8d", -200)], line),
        ],
        "japanese",
        3,
    );
    expect(rows.map(({ move, value }) => [move, value])).toEqual([
        ["☗9六歩", 90],
        ["☗2六歩", null],
        ["☖8四歩", -200],
    ]);
});
