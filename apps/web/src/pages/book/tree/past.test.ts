import { expect, it } from "vitest";
import { createTestBook, HIRATE } from "../book-test-support";
import type { ViewerPosition } from "../viewer/context";
import { pastMoves } from "./past";

const { book } = createTestBook({ "": "2g2f:44 7g7f:44 1g1f:30" });

it("指した手と棋譜の手が定跡に無ければ先頭に足し、順位は定跡のものだけに付ける", async () => {
    const { positions } = await book.line({ start: HIRATE, startPly: 0, moves: [] });
    const [from] = positions as unknown as ViewerPosition[];
    const moves = pastMoves(from, "9g9f", "7g7f");
    expect(moves.map(({ usi, rank, played }) => [usi, rank, played])).toEqual([
        ["9g9f", null, false],
        ["2g2f", 1, false],
        ["7g7f", 1, true],
        ["1g1f", 3, false],
    ]);
    expect(moves[0].book).toBeNull();
});
