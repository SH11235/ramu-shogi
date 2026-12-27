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

it("最善との差が 30 以内の手を、上から決まった数まで出す", () => {
    expect(names(moves(0, 5, 30, 31, 40), 8)).toEqual(["m1", "m2", "m3"]);
    expect(names(moves(0, 1, 2, 3, 4), 2)).toEqual(["m1", "m2"]);
});

it("最善だけが離れて良くても、3 手は出す", () => {
    expect(names(moves(0, 100, 200, 300, 400), 8)).toEqual(["m1", "m2", "m3"]);
});

it("手順の手と棋譜の手は、下位でも出す", () => {
    const many = moves(0, 5, 100, 200, 300, 400, 500, 600);
    expect(names(many, 8, ["m7", null])).toEqual(["m1", "m2", "m3", "m7"]);
});

it("出す手の間に 2 手まで隠れるなら、順位が飛ばないようにその手も出す", () => {
    const many = moves(0, 5, 100, 200, 300, 400, 500, 600);
    expect(names(many, 8, ["m6"])).toEqual(["m1", "m2", "m3", "m4", "m5", "m6"]);
    expect(names(many, 8, ["m7"])).not.toContain("m4");
});

it("足した手は、最善から離れていても出す", () => {
    const many = moves(0, 5, 100, 200, 300, 400, 500, 600);
    const added = many.map((move, i) => (i === 6 ? { ...move, origin: "added" as const } : move));
    expect(names(added, 8)).toEqual(["m1", "m2", "m3", "m7"]);
});

it("残りが 1 手だけなら、まとめずに出す", () => {
    expect(names(moves(0, 5, 100), 8)).toEqual(["m1", "m2", "m3"]);
});

it("値の無い定跡では、書かれた順に出す", () => {
    expect(names(moves(null, null, null, null), 2)).toEqual(["m1", "m2"]);
});
