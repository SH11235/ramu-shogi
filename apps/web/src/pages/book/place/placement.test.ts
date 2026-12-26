import { expect, it } from "vitest";
import { draftFrom } from "../image/reading";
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
