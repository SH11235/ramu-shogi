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

it("手順の手と棋譜の手は、下位でも出す", () => {
    expect(names(moves(0, 5, 100, 200, 300), 8, ["m4", null])).toEqual(["m1", "m2", "m4"]);
});

it("足した手は、最善から離れていても出す", () => {
    const [best, near, far, added, last] = moves(0, 5, 100, 200, 300);
    expect(names([best, near, far, { ...added, origin: "added" }, last], 8)).toEqual([
        "m1",
        "m2",
        "m4",
    ]);
});

it("残りが 1 手だけなら、まとめずに出す", () => {
    expect(names(moves(0, 5, 100), 8)).toEqual(["m1", "m2", "m3"]);
});

it("値の無い定跡では、書かれた順に出す", () => {
    expect(names(moves(null, null, null, null), 2)).toEqual(["m1", "m2"]);
});
