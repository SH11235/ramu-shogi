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
    );
    expect(rows.map(({ at, move }) => [at, move])).toEqual([
        ["0手目", "☗2六歩"],
        ["1手目", "☖8四歩"],
    ]);
});
