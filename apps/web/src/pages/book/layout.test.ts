import { BOOK_COLUMNS_HEIGHT } from "@shogi/ui/components/book/BookCandidate";
import { describe, expect, it } from "vitest";
import { bookLayout, CARD_BORDER, SHOWN_MOVES } from "./layout";

describe("bookLayout", () => {
    it.each([
        [1920, 1080, "wide", 85, 480, 300, 52],
        [1440, 900, "wide", 59, 418, 279, 52],
        [1366, 650, "wide", 52, 418, 279, 44],
        [1280, 800, "wide", 52, 366, 245, 44],
        [1160, 700, "wide", 45, 339, 226, 44],
        [1024, 768, "middle", 53, 360, 360, 44],
        [820, 1180, "tall", 60, 455, 317, 44],
        [768, 1024, "tall", 57, 425, 295, 44],
        [767, 1024, "phone", 68, 767, 767, 41],
        [390, 844, "phone", 33, 390, 390, 40],
        [390, 664, "phone", 32, 390, 390, 42],
        [360, 640, "phone", 29, 360, 360, 43],
    ])("%i×%i は %s", (w, h, kind, cell, moves, line, row) => {
        const layout = bookLayout(w, h);
        expect(layout).toMatchObject({ kind, cell, moveRow: row });
        expect([layout.movesWidth, layout.lineWidth].map(Math.round)).toEqual([moves, line]);
    });

    it("低い窓でだけページを縦に送る", () => {
        expect(bookLayout(412, 430).pageHeight).toBeGreaterThan(430);
        expect(bookLayout(844, 390).pageHeight).toBeGreaterThan(390);
        expect(bookLayout(390, 664).pageHeight).toBe(664);
        expect(bookLayout(1366, 650).pageHeight).toBe(650);
    });

    it.each([
        [1920, 1080],
        [1366, 650],
        [1280, 800],
        [1024, 768],
        [820, 1180],
        [390, 844],
    ])("%i×%i では、8 手が送らずに入る", (w, h) => {
        const { kind, movesHeight, headHeight, moveRow } = bookLayout(w, h);
        const border = kind === "phone" ? 0 : CARD_BORDER;
        expect(movesHeight - border - headHeight - BOOK_COLUMNS_HEIGHT).toBeGreaterThanOrEqual(
            SHOWN_MOVES * moveRow,
        );
    });

    it("小さいスマホでは、4 手の下に次の行の途中が見える", () => {
        for (const [w, h] of [
            [390, 664],
            [375, 667],
            [360, 640],
        ]) {
            const { movesHeight, headHeight, moveRow } = bookLayout(w, h);
            const rows = (movesHeight - headHeight - BOOK_COLUMNS_HEIGHT) / moveRow;
            expect(rows).toBeGreaterThan(4.3);
            expect(rows % 1).toBeLessThan(0.9);
        }
    });

    it("どの窓でも、欄が横にはみ出さない", () => {
        for (let w = 320; w <= 2600; w += 13) {
            for (let h = 360; h <= 1500; h += 41) {
                const layout = bookLayout(w, h);
                expect(layout.contentWidth).toBeLessThanOrEqual(w);
                expect(layout.movesWidth).toBeGreaterThan(250);
                expect(layout.lineWidth).toBeGreaterThan(200);
                if (layout.kind !== "phone") {
                    expect(layout.boardWidth).toBeLessThanOrEqual(w - 32);
                }
            }
        }
    });
});
