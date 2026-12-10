import { describe, expect, it } from "vitest";
import { boardSizeFor, fitsMyBarBelowBoard } from "./useStableBoardMaxWidth";

describe("boardSizeFor", () => {
    it("背の高い画面では盤が幅で決まり、盤の下に自分の帯の入る高さが残る", () => {
        // svh が 812px の 375 幅（ホーム画面に追加したときなど）。
        expect(boardSizeFor(812, 8, 375)).toEqual({ maxWidth: 473, spareHeight: 114 });
    });

    it("盤が高さで決まる画面では、盤の下に高さは残らない", () => {
        // iPhone Safari でバーが出ているときの 390×664、iPhone SE の 375×553。
        expect(boardSizeFor(664, 8, 390).spareHeight).toBe(0);
        expect(boardSizeFor(553, 8, 375)).toEqual({ maxWidth: 267, spareHeight: 0 });
    });

    it("267px より狭い欄でも、盤は 267px として残りの高さを見積もる", () => {
        expect(boardSizeFor(700, 8, 280).spareHeight).toBe(361 - 267);
    });

    it("自分の帯は、帯と盤との間の 44px が残るときだけ盤の下に入る", () => {
        expect(fitsMyBarBelowBoard(43)).toBe(false);
        expect(fitsMyBarBelowBoard(44)).toBe(true);
    });
});
