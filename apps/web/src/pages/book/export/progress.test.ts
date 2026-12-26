import { describe, expect, it } from "vitest";
import { exportPercent } from "./progress";

describe("exportPercent", () => {
    it("段が進むほど大きくなり、書き終えるまで 100% にしない", () => {
        expect(exportPercent({ phase: "merge", done: 50, total: 100 }, 0)).toBe(16);
        expect(exportPercent({ phase: "solve", done: 50, total: 100 }, 16)).toBe(50);
        expect(exportPercent({ phase: "save", done: 100, total: 100 }, 50)).toBe(99);
    });

    it("全体の量が分からないときと、段をやり直したときに、前へ戻らない", () => {
        expect(exportPercent({ phase: "solve", done: 7, total: 0 }, 40)).toBe(40);
        expect(exportPercent({ phase: "merge", done: 0, total: 100 }, 40)).toBe(40);
    });
});
