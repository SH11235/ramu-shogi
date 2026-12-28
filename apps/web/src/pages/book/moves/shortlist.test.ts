import type { BookMove } from "@shogi/book-client";
import { expect, it } from "vitest";
import { shortlist } from "./shortlist";

const moves = (...losses: (number | null)[]): BookMove[] =>
    losses.map((loss, i) => ({
        usi: `m${i + 1}`,
        value: loss === null ? null : -loss,
        loss,
        depth: 1,
        origin: "book",
    }));
const names = (...args: Parameters<typeof shortlist>) => shortlist(...args).map(({ usi }) => usi);
/** 3 手しか入らない低い欄で、最善に近い手を `limit` 手まで。 */
const near = (limit: number) => ({ fits: Math.min(3, limit), near: limit });
/** 欄の高さに入る `fits` 手。 */
const fit = (fits: number) => ({ fits, near: 0 });

it("最善との差が 30 以内の手を、上から決まった数まで出す", () => {
    expect(names(moves(0, 5, 30, 31, 40), near(8))).toEqual(["m1", "m2", "m3"]);
    expect(names(moves(0, 1, 2, 3, 4), near(2))).toEqual(["m1", "m2"]);
});

it("最善だけが離れて良くても、3 手は出す", () => {
    expect(names(moves(0, 100, 200, 300, 400), near(8))).toEqual(["m1", "m2", "m3"]);
});

it("手順の手と棋譜の手は、下位でも出す", () => {
    const many = moves(0, 5, 100, 200, 300, 400, 500, 600);
    expect(names(many, near(8), ["m7", null])).toEqual(["m1", "m2", "m3", "m7"]);
});

it("出す手の間に 2 手まで隠れるなら、順位が飛ばないようにその手も出す", () => {
    const many = moves(0, 5, 100, 200, 300, 400, 500, 600);
    expect(names(many, near(8), ["m6"])).toEqual(["m1", "m2", "m3", "m4", "m5", "m6"]);
    expect(names(many, near(8), ["m7"])).not.toContain("m4");
});

it("足した手は、最善から離れていても出す", () => {
    const many = moves(0, 5, 100, 200, 300, 400, 500, 600);
    const added = many.map((move, i) => (i === 6 ? { ...move, origin: "added" as const } : move));
    expect(names(added, near(8))).toEqual(["m1", "m2", "m3", "m7"]);
});

it("残りが 1 手だけなら、まとめずに出す", () => {
    expect(names(moves(0, 5, 100), near(8))).toEqual(["m1", "m2", "m3"]);
});

it("値の無い定跡では、書かれた順に出す", () => {
    expect(names(moves(null, null, null, null), near(2))).toEqual(["m1", "m2"]);
});

it("高さで決めた数だけ、最善から離れた手も上から出し、足した手と手順の手もその数に入れる", () => {
    const many = moves(0, 100, 200, 300, 400, 500, 600);
    expect(names(many, fit(4))).toEqual(["m1", "m2", "m3", "m4"]);
    expect(names(many, fit(4), ["m6"])).toEqual(["m1", "m2", "m3", "m6"]);
    expect(names(many, fit(6))).toHaveLength(7);
});

it("最善に近い手が少なくても、欄に入る数までは、離れた手も出す", () => {
    const many = moves(0, 5, 100, 200, 300, 400, 500, 600);
    expect(names(many, { fits: 5, near: 8 })).toEqual(["m1", "m2", "m3", "m4", "m5"]);
    const close = moves(0, 1, 2, 3, 4, 5, 200, 300);
    expect(names(close, { fits: 5, near: 8 })).toEqual(["m1", "m2", "m3", "m4", "m5", "m6"]);
});

it("足した手と手順の手だけで数が埋まっても、1 位の手は出す", () => {
    const many = moves(0, 100, 200, 300, 400, 500, 600);
    expect(names(many, fit(3), ["m3", "m4", "m5", "m6"])).toEqual(["m1", "m3", "m4", "m5", "m6"]);
    expect(names(many, fit(3), ["m4", "m5", "m6"])).toEqual(["m1", "m4", "m5", "m6"]);
    expect(names(many, fit(3), ["m1", "m5"])).toEqual(["m1", "m2", "m5"]);
});
