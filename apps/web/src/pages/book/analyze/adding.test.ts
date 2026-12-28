import type { AddedGroup, AheadMove, BookMove } from "@shogi/book-client";
import { describe, expect, it } from "vitest";
import { HIRATE, testGroup } from "../book-test-support";
import { asSenteMove, walkLine } from "../positions";
import type { ViewerPosition } from "../viewer/context";
import { type MoveRow, rowActions, stepsBefore } from "./adding";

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

describe("rowActions", () => {
    const via = { start: HIRATE, startPly: 0, moves: MOVES.slice(0, 1) };
    const read = { usi: "3c3d", score: { kind: "cp", value: 82 }, depth: 24, pv: [] } as const;
    const ahead = (part: Partial<AheadMove>): AheadMove => ({
        usi: "3c3d",
        count: 0,
        replies: [],
        end: "stop",
        ...part,
    });
    const fresh: MoveRow = { usi: "3c3d", read: { ...read, pv: [] }, book: null, rank: null };
    const inBook: MoveRow = { ...fresh, book: candidate("3c3d"), rank: 1 };
    const line = lineOf([["2g2f"], ["8c8d", "3c3d"]]);

    const actionsOf = (part: Partial<Parameters<typeof rowActions>[0]>) =>
        rowActions({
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
        const steps = [{ sfen: line[1].sfen, ply: 1, usi: "3c3d", value: 82, depth: 24 }];
        const put = { kind: "add", steps, lands: null };
        expect(actionsOf({})).toEqual({ put, undo: null, source: null });
        // 指すと定跡の局面に戻る手には、読んだ値の代わりに入る値を添える。
        expect(actionsOf({ lands: 12 }).put).toEqual({ ...put, lands: 12 });
    });

    it("手順が定跡から出ていたら、途中の手も一緒に足す", () => {
        const { put } = actionsOf({ index: 4, row: { ...fresh, usi: "5g5f" } });
        expect(played(put?.steps ?? null)).toEqual(["2:2f2e", "3:8d8e", "4:5g5f"]);
    });

    it("いまの局面を引き終えるまでは足せない", () => {
        expect(actionsOf({ line: lineOf([["2g2f"], null]) }).put).toBeNull();
    });

    it.each([
        ["この先が届くまでは決めない", undefined, { put: null, source: null }],
        [
            "この先が無ければ替える",
            ahead({}),
            { put: { kind: "revise", steps: [{ value: 82 }] }, source: null },
        ],
        [
            "先が続けば、値を決めている手の手数を出す",
            ahead({ count: 3 }),
            { put: null, source: { ply: 5 } },
        ],
        [
            "続きが長くて数え切れていなければ、手数は決めない",
            ahead({ count: 3, end: "limit" }),
            { put: null, source: { ply: null } },
        ],
        [
            "千日手になる続きなら、替えられる手は無い",
            ahead({ count: 3, end: "repetition" }),
            { put: null, source: "repetition" },
        ],
        [
            "行き先が載っていて使える手が無ければ、替えることも、行き先も出さない",
            ahead({ empty: true }),
            { put: null, source: null },
        ],
    ])("定跡にある手: %s", (_, result, expected) => {
        expect(actionsOf({ row: inBook, ahead: result })).toMatchObject(expected);
    });

    it("値が定跡と同じ間は、替えるボタンを出さない", () => {
        const score = { kind: "cp", value: 40 } as const;
        const row = { ...inBook, read: { ...read, pv: [], score } };
        expect(actionsOf({ row, ahead: ahead({}) }).put).toBeNull();
    });

    it.each([
        ["定跡にある局面へ戻る手には出さない", ["2h3h"], undefined],
        ["定跡に無い局面へ戻る手は替えられる", [], "revise"],
    ])("千日手: %s", (_, atStart, expected) => {
        const loop = lineOf([atStart, ["8b7b"], ["3h2h"], ["7b8b"]], ["2h3h", "8b7b", "3h2h"]);
        const back = { ...read, usi: "7b8b", pv: [] };
        const { put } = actionsOf({
            line: loop,
            index: 3,
            row: { usi: "7b8b", read: back, book: candidate("7b8b") },
            ahead: ahead({ usi: "7b8b", end: "repetition" }),
        });
        expect(put?.kind).toBe(expected);
    });

    it("検討がまだ読んでいない手には、足す値が無い。足した手なら取り消せる", () => {
        const unread = { ...inBook, read: null };
        const none = { put: null, undo: null, source: null };
        expect(actionsOf({ row: unread, ahead: ahead({}) })).toEqual(none);
        const groups = [groupAt(1, ["3c3d"], via)];
        expect(actionsOf({ row: unread, groups })).toMatchObject({
            put: null,
            undo: { kind: "undo" },
        });
    });

    it("足した手は取り消せる。一緒に足した途中の手では、まとめて消える数を添える", () => {
        const chosen = groupAt(1, ["3c3d"], via);
        const row = { ...inBook, book: candidate("3c3d", "added") };
        expect(actionsOf({ row, groups: [chosen], ahead: ahead({}) }).undo).toEqual({
            kind: "undo",
            id: chosen.id,
            count: 1,
        });
        const through = groupAt(1, ["3c3d", "2f2e"], via);
        expect(actionsOf({ row, groups: [through], ahead: ahead({ count: 1 }) })).toEqual({
            put: null,
            undo: { kind: "undo", id: through.id, count: 2 },
            source: { ply: 3 },
        });
    });

    it("足した手は、足したときより深く読めば、取り消すのと並べて値も替えられる", () => {
        const chosen = groupAt(1, ["3c3d"], via);
        const row = { ...inBook, book: candidate("3c3d", "added") };
        const part = { row, groups: [chosen], ahead: ahead({}) };
        const undo = { kind: "undo", id: chosen.id };
        expect(actionsOf(part)).toMatchObject({ put: { kind: "revise" }, undo });
        const shallow = { ...row, read: { ...read, pv: [], depth: 1 } };
        expect(actionsOf({ ...part, row: shallow })).toMatchObject({ put: null, undo });
    });

    it("続けて足した手があれば、一緒に消える数に入れる", () => {
        const chosen = groupAt(1, ["3c3d"], via);
        const next = groupAt(2, ["8d8e"], { ...via, moves: [...via.moves, "3c3d"] });
        const reached = walkLine({ ...via, moves: [...via.moves, "3c3d"] })[2].sfen;
        const status = [{ connected: true, known: false, value: 1, before: null }];
        const follower = { ...next, steps: [{ ...next.steps[0], sfen: reached }], status };
        const row = { ...inBook, book: candidate("3c3d", "added") };
        const undo = { kind: "undo", id: chosen.id };
        expect(actionsOf({ row, groups: [chosen] }).undo).toEqual({ ...undo, count: 1 });
        expect(actionsOf({ row, groups: [chosen, follower] }).undo).toEqual({ ...undo, count: 2 });
    });

    it("読み込んだファイルの 1 手からは、ファイルの全部を取り消さない", () => {
        const imported = groupAt(0, ["2g2f", "3c3d"], null);
        const row = { ...inBook, book: candidate("3c3d", "added") };
        expect(actionsOf({ row, groups: [imported], ahead: ahead({}) })).toMatchObject({
            put: { kind: "revise" },
            undo: null,
        });
    });

    it("同じ手を 2 回足していたら、後の方を取り消す", () => {
        const before = { ...groupAt(1, ["3c3d"], via), used: [false] };
        const groups = [before, { ...groupAt(1, ["3c3d"], via), id: "後" }];
        expect(actionsOf({ row: inBook, groups }).undo).toMatchObject({ id: "後" });
    });

    it("盤を回した同じ局面で値を替えていたら、その値を取り消す", () => {
        const { steps } = groupAt(1, ["3c3d"], via);
        const turned = testGroup({
            id: "回した局面",
            steps: steps.map((step) => ({ ...step, ...asSenteMove(step), depth: 24 })),
        });
        const { put, undo } = actionsOf({ row: inBook, ahead: ahead({}), groups: [turned] });
        expect(undo).toEqual({ kind: "undo", id: "回した局面", count: 1 });
        // 深さも、回した局面で足したときのものと比べる。
        expect(put).toBeNull();
    });

    it("後から読み込んだ同じ手に替わっていたら、前に足したまとまりは取り消さない", () => {
        const before = { ...groupAt(1, ["8c8d", "3c3d"], via), used: [true, false] };
        const steps = before.steps.map((step) => ({ ...step, sfen: line[1].sfen }));
        const loaded = groupAt(1, ["3c3d", "2f2e"], null);
        const groups = [{ ...before, steps }, loaded];
        expect(actionsOf({ row: inBook, groups, ahead: ahead({}) })).toMatchObject({
            put: { kind: "revise" },
            undo: null,
        });
    });

    it("別のタブで足している間は、どの手にも出さない", () => {
        for (const row of [fresh, inBook]) {
            const actions = actionsOf({ row, ahead: ahead({ count: 1 }), writable: false });
            expect(actions).toEqual({ put: null, undo: null, source: null });
        }
    });
});
