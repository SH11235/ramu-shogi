import { describe, expect, it } from "vitest";
import { initialConditions, largeShare } from "./conditions";

describe("initialConditions", () => {
    it("手番の側を最善だけ、もう一方を広めにする", () => {
        expect(initialConditions("gote").margins).toEqual({ sente: 30, gote: 0 });
        expect(initialConditions("sente").margins).toEqual({ sente: 0, gote: 30 });
    });
});

describe("largeShare", () => {
    const size = { positions: 620, bytes: 10 };

    it("半分を超えたときだけ割合を返す", () => {
        expect(largeShare(size, { positions: 1000, bytes: 1000 })).toBe(62);
        expect(largeShare(size, { positions: 1240, bytes: 1000 })).toBeNull();
    });

    it("局面数が分からなければ大きさで比べる", () => {
        expect(largeShare(size, { positions: null, bytes: 16 })).toBe(63);
        expect(largeShare(size, { positions: null, bytes: 1000 })).toBeNull();
    });
});
