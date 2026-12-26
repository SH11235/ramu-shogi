import { describe, expect, it } from "vitest";
import { exportPercent, stageOf } from "./progress";

describe("exportPercent", () => {
    it("時間のかかる段に幅を多く割り振り、書き終えるまで 100% にしない", () => {
        const full = { method: "full", done: 50, total: 100 } as const;
        expect(exportPercent({ ...full, phase: "read" }, 0)).toBe(6);
        expect(exportPercent({ ...full, phase: "link" }, 6)).toBe(50);
        expect(exportPercent({ ...full, phase: "solve" }, 50)).toBe(88);
        expect(exportPercent({ ...full, phase: "save", done: 100 }, 88)).toBe(99);
        expect(exportPercent({ ...full, method: "partial", phase: "save" }, 0)).toBe(54);
    });

    it("全体の量が分からないときと、段をやり直したときに、前へ戻らない", () => {
        const at = { method: "full", done: 7, total: 0 } as const;
        expect(exportPercent({ ...at, phase: "link" }, 72)).toBe(72);
        expect(exportPercent({ ...at, phase: "read", done: 0, total: 100 }, 40)).toBe(40);
    });

    it("読むのとつなぐのは、どちらも合流として見せる", () => {
        expect((["read", "link", "solve", "save"] as const).map(stageOf)).toEqual([
            "merge",
            "merge",
            "solve",
            "save",
        ]);
    });
});
