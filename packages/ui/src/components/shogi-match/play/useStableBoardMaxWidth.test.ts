import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
    boardSizeFor,
    fitsMyBarBelowBoard,
    useStableBoardMaxWidth,
} from "./useStableBoardMaxWidth";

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

describe("盤と一緒に駒台も伸びる並び", () => {
    // 盤のマスを c として、駒台 2 段が 34px か 0.8c+10 の大きい方、ほかの行が 214px の画面。
    const cell = (boardWidth: number) => (boardWidth - 33) / 9;
    const requiredHeight = (boardWidth: number) =>
        214 + 2 * Math.max(34, 0.8 * cell(boardWidth) + 10) + 9 * cell(boardWidth);

    it.each([
        [553, 375, 29],
        [640, 360, 34],
        [664, 390, 37],
        [812, 375, 36],
    ])("高さ %i・幅 %i のマスは %i で、全部が画面に入る", (height, width, expected) => {
        const { maxWidth = 0, spareHeight } = boardSizeFor(height, 8, width, requiredHeight);
        const boardWidth = Math.min(width - 16, maxWidth);
        expect(Math.floor(cell(boardWidth))).toBe(expected);
        expect(requiredHeight(boardWidth) + spareHeight).toBeLessThanOrEqual(height - 8);
        expect(requiredHeight(maxWidth + 1)).toBeGreaterThan(height - 8);
    });

    it("入りきらない高さでも、盤は最小の幅を保つ", () => {
        expect(boardSizeFor(400, 8, 375, requiredHeight)).toEqual({
            maxWidth: 267,
            spareHeight: 0,
        });
    });
});

describe("useStableBoardMaxWidth", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("描くたびに新しい式を渡しても、大きさが同じなら描き直し続けない", () => {
        const original = window.getComputedStyle.bind(window);
        vi.spyOn(window, "getComputedStyle").mockImplementation((element, pseudo) =>
            (element as HTMLElement).style.visibility === "hidden"
                ? ({ height: "640px", paddingBottom: "8px" } as CSSStyleDeclaration)
                : original(element, pseudo),
        );
        let renders = 0;
        const { result } = renderHook(() => {
            renders++;
            return useStableBoardMaxWidth((width) => width + 300);
        });
        expect(result.current.maxWidth).toBe(332);
        expect(renders).toBeLessThanOrEqual(3);
    });
});
