import { expect, it } from "vitest";
import { draftFrom, squares } from "../image/reading";
import { place } from "./placement";

it("places, cycles, replaces and clears", () => {
    let d = draftFrom();
    for (const [picked, result] of [
        ["P", "P"],
        [null, "+P"],
        [null, "p"],
        [null, "+p"],
        [null, "P"],
        ["k", "k"],
        [null, "K"],
        ["G", "G"],
        [null, "g"],
        ["", ""],
        [null, ""],
    ] as const) {
        d = place(d, "5e", picked);
        expect(d.cells[40].piece).toBe(result);
    }
});

it("moves the king instead of adding another", () => {
    const placed = place(place(draftFrom(), "5i", "K"), "5h", "K");
    expect(placed.cells.map(({ piece }) => piece).filter(Boolean)).toEqual(["K"]);
    expect(placed.cells[squares.indexOf("5h")].piece).toBe("K");
});
