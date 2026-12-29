import { parseStudySfen, positionToBookKey } from "@shogi/app-core";
import { describe, expect, it } from "vitest";
import { placementOf } from "../place/placement";
import {
    assess,
    boardPart,
    correct,
    inspect,
    positionOf,
    readDraft,
    reverseDraft,
    type Settings,
    squares,
    unsettled,
} from "./reading";

const board = "4k4/9/9/9/4+b4/9/9/9/4K4";
const start = `${board} w B3P2p`;
const draftOf = (sfen: string) =>
    readDraft(
        placementOf(parseStudySfen(sfen)).map((piece) => ({ piece, choices: [], doubtful: false })),
    );
const draft = draftOf(start);

describe("reading", () => {
    it("直した升の行も読み取った駒も、盤を回しても残る", () => {
        const original = readDraft(
            draft.cells.map((cell, i) => ({
                ...cell,
                doubtful: i % 2 === 0,
                choices: [cell.piece, "P", "+s"],
            })),
        );
        expect(original.rows).toHaveLength(41);
        // もう行に出ている升を押しても、並びは変わらない。
        expect(inspect(original, "1i")).toBe(original);
        const inspected = inspect(original, "8a");
        expect(inspected.rows.slice(0, 2)).toEqual([1, 0]);

        const rotated = reverseDraft(inspected);
        expect(rotated.rows.slice(0, 2)).toEqual([79, 80]);
        expect(rotated.cells[40]).toMatchObject({ read: "+B", choices: ["+B", "p", "+S"] });
        expect(reverseDraft(rotated)).toEqual(inspected);

        const fixed = correct(correct(rotated, 40, "+R"), 80, "+L");
        expect(fixed.cells[40]).toMatchObject({ piece: "+R", read: "+B" });
        expect(fixed.rows).toEqual(rotated.rows);
        expect(unsettled(fixed)).toEqual(unsettled(rotated).filter((i) => i !== 40 && i !== 80));
        expect(correct(fixed, 40, "+B").cells[40].piece).toBe("+B");
    });
    it("盤を回すと、入れた手番と持ち駒の先後も替わり、入れていない手番は先手番のまま", () => {
        const { turn, hands } = parseStudySfen(start);
        const turned = (manual: Partial<Settings>) =>
            positionToBookKey(positionOf(reverseDraft({ ...draft, manual })));
        const back = "4k4/9/9/9/4+B4/9/9/9/4K4";
        expect(turned({ turn, hands })).toBe(`${back} b 2Pb3p`);
        expect(turned({ hands })).toBe(`${back} b 2Pb3p`);
        expect(turned({ turn: "sente" })).toBe(`${back} w -`);
    });
    it("81 升と、入れた手番と持ち駒を、局面にする", () => {
        expect([squares[0], squares[80]]).toEqual(["9a", "1i"]);
        expect(boardPart(draft)).toBe(board);
        expect(positionToBookKey(positionOf(draft))).toBe(`${board} b -`);
        const { turn, hands } = parseStudySfen(start);
        const set = { ...draft, manual: { turn, hands } };
        expect(assess(set, positionOf(set))).toMatchObject({
            remaining: { B: 0, P: 13 },
            line: { start, startPly: 1, moves: [] },
        });
    });
    it.each([
        [4, "", "missingKing"],
        [76, "", "missingKing"],
        [1, "K", "duplicateKing"],
        [80, "p", "deadPiece"],
        [0, "N", "deadPiece"],
    ] as const)("rejects %i %s", (i, piece, kind) => {
        const d = correct(draft, i, piece);
        expect(assess(d, positionOf(d))).toMatchObject({ line: null, problem: { kind } });
    });
    it("rejects a check against the side not to move until the turn or a piece changes", () => {
        const at = (sfen: string) => assess(draftOf(sfen), parseStudySfen(sfen));
        const rook = "4k4/9/9/9/4R4/9/9/9/4K4";
        expect(at(`${rook} b -`)).toMatchObject({
            line: null,
            problem: { kind: "inCheck", squares: [4] },
        });
        expect(at(`${rook} w -`)).toMatchObject({ problem: undefined, line: { startPly: 1 } });
        expect(at("4k4/4K4/9/9/9/9/9/9/9 w -").problem).toEqual({
            kind: "inCheck",
            squares: [13],
        });
    });
    it("rejects double pawns but counts promoted pieces only towards stock", () => {
        const d = correct(correct(draft, 9, "P"), 18, "P");
        expect(assess(d, positionOf(d)).problem?.kind).toBe("doublePawn");
        const promoted = correct(d, 9, "+P");
        expect(assess(promoted, positionOf(promoted)).remaining.P).toBe(16);
        const overflow = correct(correct(promoted, 10, "+B"), 11, "b");
        expect(assess(overflow, positionOf(overflow))).toMatchObject({ line: null, extra: ["B"] });
        expect(assess(draft, parseStudySfen(`${board} b 2B19p`))).toMatchObject({
            line: null,
            extra: ["B", "P"],
        });
    });
});
