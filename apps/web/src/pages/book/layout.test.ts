import { describe, expect, it } from "vitest";
import { bookLayout } from "./layout";

describe("bookLayout", () => {
    it.each([
        [1920, 950, "wide", 71, 641, 20, 20],
        [1440, 900, "wide", 57, 515, 18, 18],
        [1280, 800, "wide", 53, 479, 16, 16],
        [1265, 800, "wide", 52, 470, 16, 16],
        [1180, 820, "wide", 50, 452, 16, 16],
        [1600, 900, "wide", 69, 623, 18, 18],
        [1366, 650, "wide", 43, 389, 12, 12],
        [1180, 746, "wide", 50, 452, 15, 15],
        [1024, 768, "middle", 51, 461, 9, 5],
        [795, 746, "middle", 36, 326, 9, 5],
        [844, 390, "middle", 28, 254, 5, 3],
        [820, 1180, "tall", 60, 542, 8, 8],
        [820, 1106, "tall", 56, 506, 7, 7],
        [810, 1000, "tall", 51, 461, 6, 6],
        [810, 1006, "tall", 51, 461, 6, 6],
        [768, 1024, "tall", 52, 470, 6, 6],
        [768, 950, "tall", 50, 452, 5, 5],
        [795, 820, "tall", 38, 344, 5, 5],
        [590, 746, "phone", 36, 326, 5, 1],
        [390, 844, "phone", 33, 299, 8, 1],
        [390, 664, "phone", 32, 290, 4, 1],
        [360, 640, "phone", 29, 263, 4, 1],
        [412, 430, "phone", 28, 254, 2, 1],
        [375, 553, "phone", 28, 254, 2, 1],
    ])("%i×%i は %s", (w, h, kind, cell, board, moveRows, lineRows) => {
        const layout = bookLayout(w, h);
        expect(layout).toMatchObject({ kind, cell, moveRows, lineRows });
        expect(9 * layout.cell + 2).toBe(board);
    });

    it("低い窓でだけページを縦に送る", () => {
        expect(bookLayout(412, 430).pageHeight).toBe(549);
        expect(bookLayout(844, 390).pageHeight).toBe(515);
        expect(bookLayout(390, 664).pageHeight).toBe(664);
        expect(bookLayout(1280, 800).pageHeight).toBe(800);
    });

    it("右の 2 つの欄の幅と順位の列", () => {
        const pc = bookLayout(1280, 800);
        expect([Math.round(pc.movesWidth), pc.lineWidth, pc.columns]).toEqual([330, 262, 4]);
        const ipad = bookLayout(1180, 820);
        expect([Math.round(ipad.movesWidth), ipad.lineWidth, ipad.columns]).toEqual([312, 212, 3]);
        const large = bookLayout(1920, 950);
        expect([large.movesWidth, large.lineWidth, large.columns]).toEqual([480, 312, 5]);
        expect(Math.round((1920 - large.contentWidth) / 2)).toBe(141);
        const tall = bookLayout(820, 1180);
        expect([tall.movesWidth, tall.lineWidth, tall.columns]).toEqual([410, 358, 4]);
    });

    it("縦長で高さが足りないときは、候補手 5 行を残して評価値の線を縮める", () => {
        expect(bookLayout(820, 1180).graphHeight).toBe(72);
        const low = bookLayout(795, 820);
        expect(low.graphHeight).toBeGreaterThanOrEqual(40);
        expect(low.graphHeight).toBeLessThan(72);
    });

    it("どの窓でも評価値の線は押せる高さを持ち、欄が横にはみ出さない", () => {
        for (let w = 320; w <= 2000; w += 13) {
            for (let h = 360; h <= 1400; h += 41) {
                const layout = bookLayout(w, h);
                expect(layout.graphHeight).toBeGreaterThanOrEqual(40);
                expect(layout.contentWidth).toBeLessThanOrEqual(w);
                expect(layout.movesWidth).toBeGreaterThan(250);
                if (layout.kind !== "phone") {
                    expect(layout.boardWidth).toBeLessThanOrEqual(w - 32);
                    expect(layout.lineRows).toBeGreaterThanOrEqual(3);
                }
            }
        }
    });
});
