import { describe, expect, it } from "vitest";
import { initialConditions, largeShare } from "./conditions";

describe("initialConditions", () => {
    const small = { positions: 2_000_000, bytes: 2 ** 40 };

    it("手番の側を最善だけ、もう一方を広めにして、最後までたどる", () => {
        expect(initialConditions("gote", small)).toEqual({
            margins: { sente: 30, gote: 0 },
            maxPlies: null,
        });
        expect(initialConditions("sente", small).margins).toEqual({ sente: 0, gote: 30 });
    });

    it.each([
        [2_000_001, 1, 20],
        [null, 200 * 2 ** 20 + 1, 20],
        [null, 200 * 2 ** 20, null],
    ])("局面数 %s・%s バイトの定跡は %s 手先までから始める", (positions, bytes, maxPlies) => {
        expect(initialConditions("sente", { positions, bytes }).maxPlies).toBe(maxPlies);
    });
});

describe("largeShare", () => {
    const cut = { positions: 620, file: new File(["0123456789"], "cut.ybb") };

    it("半分を超えたときだけ割合を返す", () => {
        expect(largeShare(cut, { positions: 1000, bytes: 1000 })).toBe(62);
        expect(largeShare(cut, { positions: 1240, bytes: 1000 })).toBeNull();
    });

    it("局面数が分からなければ大きさで比べる", () => {
        expect(largeShare(cut, { positions: null, bytes: 16 })).toBe(63);
        expect(largeShare(cut, { positions: null, bytes: 1000 })).toBeNull();
    });
});
