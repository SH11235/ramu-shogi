import { describe, expect, it } from "vitest";
import { initialConditions, largeShare } from "./conditions";

describe("initialConditions", () => {
    const small = { positions: 2_000_000, bytes: 2 ** 40 };

    it("どちらの手番も全部の手を残して、最後までたどる", () => {
        expect(initialConditions(small)).toEqual({
            margins: { sente: null, gote: null },
            maxPlies: null,
        });
    });

    it("待てない大きさの定跡だけ、最善に近い手に絞る", () => {
        expect(initialConditions({ ...small, positions: 2_000_001 }).margins).toEqual({
            sente: 30,
            gote: 30,
        });
    });

    it.each([
        [2_000_001, 1, 20],
        [null, 200 * 2 ** 20 + 1, 20],
        [null, 200 * 2 ** 20, null],
    ])("局面数 %s・%s バイトの定跡は %s 手先までから始める", (positions, bytes, maxPlies) => {
        expect(initialConditions({ positions, bytes }).maxPlies).toBe(maxPlies);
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
