import { describe, expect, it } from "vitest";
import {
    loadTsumeDay,
    parseTsumeDateKey,
    TSUME_DAY_COUNT,
    tsumeDate,
    tsumeDateKey,
    tsumeDayOf,
} from "./dailyTsume";

describe("日付と問題の番号", () => {
    it("端末の暦で日が変わると次の問題になる", () => {
        expect(tsumeDayOf(new Date(2026, 11, 1, 0, 0))).toBe(0);
        expect(tsumeDayOf(new Date(2026, 11, 1, 23, 59))).toBe(0);
        expect(tsumeDayOf(new Date(2026, 11, 2, 0, 0))).toBe(1);
        expect(tsumeDayOf(new Date(2020, 0, 1))).toBe(0);
    });

    it("番号・日付・URL の文字を行き来できる", () => {
        const day = tsumeDayOf(new Date(2027, 2, 28));
        expect(tsumeDayOf(tsumeDate(day))).toBe(day);
        expect(tsumeDateKey(day)).toBe("2027-03-28");
        expect(parseTsumeDateKey("2027-03-28", day)).toBe(day);
    });

    it.each([undefined, "2026-13-99", "2026-11-30", "2027-01-01", "きのう"])(
        "開けない日付 %s は今日にする",
        (key) => {
            expect(parseTsumeDateKey(key, 5)).toBe(5);
        },
    );

    it("用意した日数を過ぎると最初の問題に戻る", async () => {
        expect(await loadTsumeDay(TSUME_DAY_COUNT)).toEqual(await loadTsumeDay(0));
    });
});
