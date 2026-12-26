import type { AddedGroup } from "@shogi/book-client";
import { expect, it } from "vitest";
import { HIRATE, testGroup } from "../book-test-support";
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
const group = (
    id: string,
    steps: AddedGroup["steps"],
    line: AddedGroup["line"],
    rest: Partial<AddedGroup> = {},
) =>
    testGroup({
        id,
        steps,
        line,
        status: steps.map(({ value }) => ({ connected: true, value })),
        ...rest,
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

it("後から足した同じ手に替わったものは出さず、値は伝え直した後のものを出す", () => {
    const rows = addedRows(
        [
            group("a", [step(start, 0, "9g9f", 10)], null, { used: [false] }),
            group("b", [step(start, 0, "9g9f", 90)], null),
            group("c", [step(start, 0, "2g2f", 123)], null, {
                status: [{ connected: true, value: -200 }],
            }),
            group("d", [step(after, 1, "8c8d", -200)], line, { status: null }),
        ],
        "japanese",
        3,
    );
    expect(rows.map(({ move, value }) => [move, value])).toEqual([
        ["☗9六歩", 90],
        ["☗2六歩", -200],
        ["☖8四歩", null],
    ]);
});

it("途中の手だけが使われていれば、その最後の手を、そこまでの手順で出す", () => {
    const rows = addedRows(
        [
            group("a", [step(start, 0, "2g2f", null), step(after, 1, "8c8d", 38)], line, {
                used: [true, false],
            }),
        ],
        "japanese",
        3,
    );
    expect(rows.map(({ at, move }) => [at, move])).toEqual([["0手目", "☗2六歩"]]);
});
