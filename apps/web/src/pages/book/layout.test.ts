import { BOOK_COLUMNS_HEIGHT } from "@shogi/ui/components/book/BookCandidate";
import { describe, expect, it } from "vitest";
import {
    BOOK_GAP,
    bookLayout,
    CARD_BORDER,
    SHOWN_MOVES,
    shownRule,
    tableWidth,
    treeColumns,
} from "./layout";

describe("bookLayout", () => {
    it.each([
        [1920, 1080, "wide", 85, 480, 300, 52],
        [1440, 900, "wide", 59, 418, 279, 54],
        [1366, 650, "wide", 52, 418, 279, 45],
        [1280, 800, "wide", 52, 366, 245, 46],
        [1160, 700, "wide", 45, 339, 226, 45],
        [1024, 768, "middle", 53, 360, 360, 44],
        [820, 1180, "tall", 60, 455, 317, 46],
        [768, 1024, "tall", 57, 425, 295, 48],
        [767, 1024, "phone", 68, 767, 767, 41],
        [390, 844, "phone", 33, 390, 390, 40],
        [390, 664, "phone", 32, 390, 390, 42],
        [360, 640, "phone", 29, 360, 360, 43],
    ])("%i×%i は %s", (w, h, kind, cell, moves, line, row) => {
        const layout = bookLayout(w, h);
        expect(layout).toMatchObject({ kind, cell, moveRow: row });
        expect([layout.movesWidth, layout.lineWidth].map(Math.round)).toEqual([moves, line]);
    });

    it("次の手と棋譜を並べる幅では、欄の下端をそろえ、余りが 1 行に満たないように行を並べる", () => {
        for (const [w, h] of [
            [1920, 1080],
            [1280, 800],
            [820, 1180],
        ]) {
            const { movesHeight, lineHeight, headHeight, moveRow } = bookLayout(w, h);
            expect(lineHeight).toBe(movesHeight);
            const room = movesHeight - CARD_BORDER - headHeight - BOOK_COLUMNS_HEIGHT;
            expect(room % moveRow).toBeLessThan(Math.floor(room / moveRow));
        }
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

describe("treeColumns", () => {
    it.each([
        [1920, 1080, 2],
        [1280, 800, 2],
        [820, 1180, 2],
    ])("%i×%i では、次の候補を表と同じ幅にし、棋譜の場所に %i 列置く", (w, h, count) => {
        const layout = bookLayout(w, h);
        const columns = treeColumns(layout);
        expect(columns).toMatchObject({ count, next: tableWidth(layout) });
        expect(columns.count * columns.width).toBe(BOOK_GAP + layout.lineWidth);
    });

    it.each([
        [390, 664, 120],
        [360, 640, 112],
        [1024, 768, 110],
    ])("%i×%i では 1 列にし、検討のボタンまで入る幅を次の候補に残す", (w, h, width) => {
        const layout = bookLayout(w, h);
        const columns = treeColumns(layout);
        expect([columns.count, Math.floor(columns.width)]).toEqual([1, width]);
        expect(columns.next).toBeGreaterThanOrEqual(248);
        expect(columns.width + columns.next).toBe(tableWidth(layout));
    });
});

it("初めに出す手は、スマホでは最善に近いものを、ほかでは「ほか n」と一緒に欄の高さに入る数にする", () => {
    expect(shownRule(bookLayout(390, 664), 400)).toEqual({ limit: SHOWN_MOVES, near: true });
    const layout = bookLayout(1280, 800);
    const { limit, near } = shownRule(layout, layout.movesHeight);
    expect(near).toBe(false);
    const above = CARD_BORDER + layout.headHeight + BOOK_COLUMNS_HEIGHT;
    expect(above + (limit + 1) * layout.moveRow).toBeLessThanOrEqual(layout.movesHeight);
    expect(above + (limit + 2) * layout.moveRow).toBeGreaterThan(layout.movesHeight);
    // 上に帯を置くと、その分だけ減る。
    expect(shownRule(layout, layout.movesHeight, layout.moveRow).limit).toBe(limit - 1);
});
