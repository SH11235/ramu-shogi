import { describe, expect, it } from "vitest";
import { boardSizeFor } from "./useStableBoardMaxWidth";

describe("boardSizeFor", () => {
    it("背の高い画面では盤が幅で決まり、盤の下に自分の帯の入る高さが残る", () => {
        // 375×812（ブラウザのバーを畳んだ Android Chrome など）。
        expect(boardSizeFor(812, 8, 375)).toEqual({ maxWidth: 473, spareHeight: 114 });
    });

    it("盤が高さで決まる画面では、盤の下に高さは残らない", () => {
        // iPhone Safari でバーが出ているときの 390×664、iPhone SE の 375×553。
        expect(boardSizeFor(664, 8, 390).spareHeight).toBe(0);
        expect(boardSizeFor(553, 8, 375)).toEqual({ maxWidth: 267, spareHeight: 0 });
    });
});
