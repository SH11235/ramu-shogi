import { parseStudySfen, positionToBookKey } from "@shogi/app-core";
import { describe, expect, it } from "vitest";
import {
    assess,
    boardPart,
    correct,
    draftFrom,
    handDifferences,
    inspect,
    matchesFor,
    readDraft,
    resolvePosition,
    reverseDraft,
    squares,
} from "./reading";

const board = "4k4/9/9/9/4+b4/9/9/9/4K4";
const start = `${board} w B3P2p`;
const draft = readDraft(draftFrom(parseStudySfen(start)).cells);
describe("reading", () => {
    it("preserves choice order, edits and the review queue through rotation", () => {
        const cells = draft.cells.map((c, i) => ({
            ...c,
            doubtful: i % 2 === 0,
            choices: [c.piece, "P", "+s"],
        }));
        const original = readDraft(cells);
        expect(original.queue).toHaveLength(41);
        const focused = inspect(inspect(original, "1i"), "8a");
        expect(focused.queue.slice(0, 3)).toEqual([1, 80, 0]);
        const rotated = reverseDraft(focused);
        expect(rotated.queue.slice(0, 3)).toEqual([79, 0, 80]);
        expect(rotated.cells[40].choices).toEqual(["+B", "p", "+S"]);
        expect(reverseDraft(rotated)).toEqual(focused);
        const fixed = correct(rotated, 79, "+L");
        expect(fixed.cells[79].piece).toBe("+L");
        expect(fixed.queue[0]).toBe(0);
        expect(original.cells[1].piece).toBe("");
        const cleared = fixed.queue.reduce((d, i) => correct(d, i, ""), fixed);
        expect(cleared.queue).toEqual([]);
        expect(cleared.cells.every((c) => !c.doubtful)).toBe(true);
    });
    it("round trips all 81 squares and hand counts", () => {
        expect(squares[0]).toBe("9a");
        expect(squares[80]).toBe("1i");
        const position = parseStudySfen(start);
        const current = draftFrom(position);
        expect(boardPart(current)).toBe(board);
        expect(positionToBookKey(resolvePosition(current, []))).toBe(start);
        expect(assess(current, position)).toMatchObject({
            remaining: { B: 0, P: 13 },
            line: { start, startPly: 1, moves: [] },
        });
    });
    it("only fills a unique match, respecting manual overrides", () => {
        const unique = matchesFor(board, [start, start, "9/9/9/9/9/9/9/9/9 b -"]);
        expect(positionToBookKey(resolvePosition(draft, unique))).toBe(start);
        const manual = resolvePosition({ ...draft, manual: { turn: "sente" } }, unique);
        expect(assess(draft, manual).line?.startPly).toBe(0);
        const many = matchesFor(board, [start, `${board} b Bp`]);
        expect(handDifferences(many)).toEqual({
            turn: true,
            hands: [
                { side: "sente", type: "P" },
                { side: "gote", type: "P" },
            ],
        });
        expect(positionToBookKey(resolvePosition(draft, many))).toBe(`${board} b -`);
        expect(assess(draft, resolvePosition(draft, [])).line).toEqual({
            start: `${board} b -`,
            startPly: 0,
            moves: [],
        });
    });
    it("infers hands and turn separately without overwriting edits", () => {
        const two = matchesFor(board, [`${board} b P`, `${board} w P`]);
        expect(positionToBookKey(resolvePosition(draft, two))).toBe(`${board} b P`);
        const split = matchesFor(board, [`${board} b P`, `${board} w p`]);
        const white = { ...draft, manual: { turn: "gote" as const } };
        expect(positionToBookKey(resolvePosition(white, split))).toBe(`${board} w p`);
        expect(
            positionToBookKey(
                resolvePosition({ ...draft, manual: { hands: { sente: {}, gote: {} } } }, two),
            ),
        ).toBe(`${board} b -`);
        expect(
            resolvePosition(draft, matchesFor(board, [`${board} w B`, `${board} w p`])).turn,
        ).toBe("gote");
    });
    it.each([
        [4, "", "missingKing"],
        [76, "", "missingKing"],
        [1, "K", "duplicateKing"],
        [80, "p", "deadPiece"],
        [0, "N", "deadPiece"],
    ] as const)("rejects %i %s", (i, piece, kind) => {
        const d = correct(draft, i, piece);
        expect(assess(d, resolvePosition(d, []))).toMatchObject({ line: null, problem: { kind } });
    });
    it("rejects a check against the side not to move until the turn or a piece changes", () => {
        const at = (sfen: string) => {
            const position = parseStudySfen(sfen);
            return assess(draftFrom(position), position);
        };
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
        expect(assess(d, resolvePosition(d, [])).problem?.kind).toBe("doublePawn");
        const promoted = correct(d, 9, "+P");
        expect(assess(promoted, resolvePosition(promoted, [])).remaining.P).toBe(16);
        const overflow = correct(correct(promoted, 10, "+B"), 11, "b");
        expect(assess(overflow, resolvePosition(overflow, []))).toMatchObject({
            line: null,
            extra: ["B"],
        });
        expect(assess(draft, parseStudySfen(`${board} b 2B19p`))).toMatchObject({
            line: null,
            extra: ["B", "P"],
        });
    });
});
