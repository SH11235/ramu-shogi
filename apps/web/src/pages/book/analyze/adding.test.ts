import type { AddedGroup, AheadMove, BookMove } from "@shogi/book-client";
import { describe, expect, it } from "vitest";
import { HIRATE, testGroup } from "../book-test-support";
import { walkLine } from "../positions";
import type { ViewerPosition } from "../viewer/context";
import { addAction, stepsBefore } from "./adding";
import type { AnalysisRow } from "./reading";

const MOVES = ["2g2f", "8c8d", "2f2e", "8d8e", "6i7h", "4a3b"];

const candidate = (usi: string, origin: BookMove["origin"] = "book"): BookMove => ({
    usi,
    value: 40,
    loss: 0,
    depth: 10,
    origin,
});

/** `book[i]` は `i` 手目の局面の候補手。null は、まだ引いていない局面。 */
function lineOf(book: (string[] | null)[], moves = MOVES): ViewerPosition[] {
    return walkLine({ start: HIRATE, startPly: 0, moves }).map((point, i) => {
        const usis = book[i] === undefined ? [] : book[i];
        return {
            ...point,
            known: usis === null ? null : usis.length > 0,
            moves: (usis ?? []).map((usi) => candidate(usi)),
            passed: true,
        };
    });
}

const played = (steps: { ply: number; usi: string }[] | null) =>
    steps?.map(({ ply, usi }) => `${ply}:${usi}`) ?? null;

describe("stepsBefore", () => {
    it("定跡にある局面では、途中の手は無い", () => {
        expect(stepsBefore(lineOf([["2g2f"], ["8c8d"]]), 1)).toEqual([]);
    });

    it("候補手に載っている手で定跡から出たら、その次の手から足す", () => {
        const steps = stepsBefore(lineOf([["2g2f"], ["8c8d"]]), 5);
        expect(played(steps)).toEqual(["2:2f2e", "3:8d8e", "4:6i7h"]);
        expect(steps?.every(({ value }) => value === null)).toBe(true);
    });

    it("候補手に無い手で定跡から出たら、その手も足す", () => {
        expect(played(stepsBefore(lineOf([["2g2f"], ["3c3d"]]), 3))).toEqual(["1:8c8d", "2:2f2e"]);
    });

    it("さかのぼっても定跡に着かなければ、途中の手は足さない", () => {
        expect(stepsBefore(lineOf([]), 5)).toEqual([]);
    });

    it("途中の局面を引き終えるまでは決めない", () => {
        expect(stepsBefore(lineOf([["2g2f"], null]), 4)).toBeNull();
    });
});

describe("addAction", () => {
    const read = { usi: "3c3d", score: { kind: "cp", value: 82 }, depth: 24, pv: [] } as const;
    const ahead = (part: Partial<AheadMove>): AheadMove => ({
        usi: "3c3d",
        count: 0,
        replies: [],
        end: "stop",
        ...part,
    });
    const fresh: AnalysisRow = { usi: "3c3d", read: { ...read, pv: [] }, book: null };
    const inBook: AnalysisRow = { ...fresh, book: candidate("3c3d") };
    const line = lineOf([["2g2f"], ["8c8d", "3c3d"]]);

    const actionOf = (part: Partial<Parameters<typeof addAction>[0]>) =>
        addAction({
            line,
            index: 1,
            row: fresh,
            ahead: undefined,
            groups: [],
            writable: true,
            ...part,
        });
    const groupAt = (index: number, usis: string[], from: AddedGroup["line"]) =>
        testGroup({
            id: usis.join(),
            steps: usis.map((usi, i) => ({
                sfen: line[index + i].sfen,
                ply: index + i,
                usi,
                value: 1,
                depth: 1,
            })),
            line: from,
        });

    it("定跡に無い手は、検討の値と深さで足す", () => {
        expect(actionOf({})).toEqual({
            kind: "add",
            through: 0,
            ready: true,
            steps: [{ sfen: line[1].sfen, ply: 1, usi: "3c3d", value: 82, depth: 24 }],
        });
    });

    it("手順が定跡から出ていたら、途中の手も一緒に足す", () => {
        const action = actionOf({ index: 4, row: { ...fresh, usi: "5g5f" } });
        expect(action).toMatchObject({ kind: "add", through: 2, ready: true });
        expect(action?.kind === "add" && played(action.steps)).toEqual([
            "2:2f2e",
            "3:8d8e",
            "4:5g5f",
        ]);
    });

    it("いまの局面を引き終えるまでは足せない", () => {
        expect(actionOf({ line: lineOf([["2g2f"], null]) })).toMatchObject({ ready: false });
    });

    it.each([
        ["この先が届くまでは押せない", undefined, { kind: "revise", value: 82, ready: false }],
        ["この先が無ければ替える", ahead({}), { kind: "revise", value: 82, ready: true }],
        ["先が続けば足せない", ahead({ count: 3 }), { kind: "derived" }],
        [
            "行き先が載っていれば、使える手が無くても足せない",
            ahead({ empty: true }),
            { kind: "derived" },
        ],
        [
            "手順の先の、定跡にある局面へ合流するなら足せない",
            ahead({ end: "merge", mergePly: 1 }),
            { kind: "derived" },
        ],
        [
            "合流する局面が定跡に無ければ替えられる",
            ahead({ end: "merge", mergePly: 3 }),
            { kind: "revise", ready: true },
        ],
    ])("定跡にある手: %s", (_, result, expected) => {
        expect(actionOf({ row: inBook, ahead: result })).toMatchObject(expected);
    });

    it.each([
        ["定跡にある局面へ戻る手は足せない", ["2h3h"], { kind: "derived" }],
        ["定跡に無い局面へ戻る手は替えられる", [], { kind: "revise", ready: true }],
    ])("千日手: %s", (_, atStart, expected) => {
        const loop = lineOf([atStart, ["8b7b"], ["3h2h"], ["7b8b"]], ["2h3h", "8b7b", "3h2h"]);
        const back = { ...read, usi: "7b8b", pv: [] };
        const row = { usi: "7b8b", read: back, book: candidate("7b8b") };
        const action = actionOf({
            line: loop,
            index: 3,
            row,
            ahead: ahead({ usi: "7b8b", end: "repetition" }),
        });
        expect(action).toMatchObject(expected);
    });

    it("検討が読んでいない候補手は、足す値が無い", () => {
        const row = { ...inBook, read: null };
        expect(actionOf({ row, ahead: ahead({}) })).toBeNull();
        expect(actionOf({ row, ahead: ahead({ count: 1 }) })).toBeNull();
    });

    const via = { start: HIRATE, startPly: 0, moves: MOVES.slice(0, 1) };

    it("選んで足した手は取り消せる。途中の手は、先の手順から決まる", () => {
        const chosen = groupAt(1, ["3c3d"], via);
        const row = { ...inBook, book: candidate("3c3d", "added") };
        expect(actionOf({ row, groups: [chosen] })).toMatchObject({ kind: "undo", group: chosen });
        const through = groupAt(1, ["3c3d", "2f2e"], via);
        expect(actionOf({ row, groups: [through], ahead: ahead({ count: 1 }) })).toEqual({
            kind: "derived",
        });
    });

    it("読み込んだファイルの 1 手からは、ファイルの全部を取り消さない", () => {
        const imported = groupAt(0, ["2g2f", "3c3d"], null);
        const row = { ...inBook, book: candidate("3c3d", "added") };
        expect(actionOf({ row, groups: [imported], ahead: ahead({}) })).toMatchObject({
            kind: "revise",
        });
    });

    it("同じ手を 2 回足していたら、後の方を取り消す", () => {
        const before = { ...groupAt(1, ["3c3d"], via), used: [false] };
        const groups = [before, { ...groupAt(1, ["3c3d"], via), id: "後" }];
        expect(actionOf({ row: inBook, groups })).toMatchObject({
            kind: "undo",
            group: { id: "後" },
        });
    });

    it("後から読み込んだ同じ手に替わっていたら、前に足したまとまりは取り消さない", () => {
        const before = { ...groupAt(1, ["8c8d", "3c3d"], via), used: [true, false] };
        const steps = before.steps.map((step) => ({ ...step, sfen: line[1].sfen }));
        const loaded = groupAt(1, ["3c3d", "2f2e"], null);
        const groups = [{ ...before, steps }, loaded];
        expect(actionOf({ row: inBook, groups, ahead: ahead({}) })).toMatchObject({
            kind: "revise",
        });
    });

    it.each([
        ["深く読んで値が変わったら替えられる", 82, 30, {}, 82],
        ["同じ深さなら替えない", 82, 1, {}, null],
        ["値が同じなら替えない", 1, 30, {}, null],
        ["値が先の手順から決まるなら替えない", 82, 30, { count: 2 }, null],
    ])("足した手: %s", (_, value, depth, end, expected) => {
        const through = groupAt(1, ["8c8d", "3c3d"], via);
        const steps = through.steps.map((step) => ({ ...step, sfen: line[1].sfen }));
        const row: AnalysisRow = {
            ...inBook,
            read: { ...read, pv: [], score: { kind: "cp", value }, depth },
        };
        const action = actionOf({ row, groups: [{ ...through, steps }], ahead: ahead(end) });
        const replacement = expected && {
            value: expected,
            steps: [steps[0], { ...steps[1], value: expected, depth }],
        };
        expect(action).toMatchObject({ kind: "undo", replacement });
    });

    it("別のタブで足している間は、どの手も足せない", () => {
        for (const row of [fresh, inBook]) {
            expect(actionOf({ row, writable: false })).toEqual({ kind: "readOnly" });
        }
    });
});
