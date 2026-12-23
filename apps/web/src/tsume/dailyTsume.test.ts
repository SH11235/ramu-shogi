import { readFile } from "node:fs/promises";
import path from "node:path";
import { isKingInCheck } from "@shogi/app-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    loadTsumeDay,
    parseTsumeDateKey,
    TSUME_DAY_COUNT,
    tsumeDate,
    tsumeDateKey,
    tsumeDayOf,
} from "./dailyTsume";
import { solutionStates, startTsume } from "./tsumePlay";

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
});

describe("日ごとの問題", () => {
    beforeEach(() => {
        vi.stubGlobal("fetch", async (url: string) => {
            const name = url.match(/problems\/\d+\.json/)?.[0];
            return new Response(await readFile(path.join(import.meta.dirname, name ?? "")));
        });
    });
    afterEach(() => vi.unstubAllGlobals());

    const boardOf = async (day: number) => startTsume((await loadTsumeDay(day))[3]).position.board;

    it("用意した問題を出し切ると左右を入れ替えて出し、そのあと最初の問題に戻る", async () => {
        const first = await boardOf(0);
        const mirrored = await boardOf(TSUME_DAY_COUNT / 2);
        const flip = (square: string) => `${10 - Number(square[0])}${square[1]}`;
        expect(mirrored).toEqual(
            Object.fromEntries(
                Object.entries(first).map(([square, piece]) => [flip(square), piece]),
            ),
        );
        expect(mirrored).not.toEqual(first);
        expect(await loadTsumeDay(TSUME_DAY_COUNT)).toEqual(await loadTsumeDay(0));
    });

    it("どのファイルの正解手順も、左右を入れ替えても、王手の連続で最後まで指せる", async () => {
        for (let day = 0; day < TSUME_DAY_COUNT; day += 29) {
            for (const problem of Object.values(await loadTsumeDay(day))) {
                const states = solutionStates(problem);
                states.forEach(({ position }, ply) => {
                    if (ply % 2 === 1 && !isKingInCheck(position)) {
                        throw new Error(`${tsumeDateKey(day)} ${problem.sfen} ${ply} 手目`);
                    }
                });
            }
        }
    });

    it("問題のファイルを取れなければ失敗にする", async () => {
        vi.stubGlobal("fetch", async () => new Response(null, { status: 503 }));
        await expect(loadTsumeDay(0)).rejects.toThrow("503");
    });

    it("用意した問題は 360 日分あり、日付の割り当ては 30 日ずつ進む", async () => {
        expect(TSUME_DAY_COUNT).toBe(720);
        const requested: string[] = [];
        const read = globalThis.fetch;
        vi.stubGlobal("fetch", (url: string) => {
            requested.push(url.match(/problems\/(\d+)\.json/)?.[1] ?? "");
            return read(url);
        });
        for (const day of [119, 120, 359, 360, 719, 720]) await loadTsumeDay(day);
        expect(requested).toEqual(["3", "4", "11", "0", "11", "0"]);
    });
});
