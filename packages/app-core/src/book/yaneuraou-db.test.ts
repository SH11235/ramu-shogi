import { describe, expect, it } from "vitest";
import { createInitialPositionState } from "../game/board";
import { positionToBookKey } from "./book";
import { applyUsiMoveStrict } from "./usi-move";
import { openYaneuraOuBook, YaneuraOuBookError } from "./yaneuraou-db";

const keyAfter = (...moves: string[]): string => {
    let state = createInitialPositionState();
    for (const move of moves) {
        const result = applyUsiMoveStrict(state, move);
        if (!result.ok) throw new Error(move);
        state = result.next;
    }
    return positionToBookKey(state);
};

/** 局面のキーの順に並べた .db の本文を作る（やねうら王が書き出す並び）。 */
const sortedBook = (entries: Record<string, string[]>, eol = "\n"): string =>
    [
        "#YANEURAOU-DB2016 1.00",
        ...Object.keys(entries)
            .sort()
            .flatMap((key) => [`sfen ${key} 1`, ...entries[key]]),
    ].join(eol) + eol;

const blob = (text: string) => new Blob([text]);

describe("openYaneuraOuBook", () => {
    const start = keyAfter();
    const afterP76 = keyAfter("7g7f");
    const entries = {
        [start]: ["7g7f none 30 20 12", "2g2f none 25 18 7"],
        [afterP76]: ["3c3d none -40 16 5"],
        // 引けるかを確かめるための、並びの途中に入る局面。
        [keyAfter("2g2f")]: ["8c8d none 10 0 0"],
        [keyAfter("5g5f")]: ["3c3d"],
    };

    it("局面のキーで定跡手を引き、値・深さ・頻度を読む", async () => {
        const book = await openYaneuraOuBook(blob(sortedBook(entries)));
        expect(await book.lookup(start)).toEqual([
            { usi: "7g7f", value: 30, depth: 20, count: 12 },
            { usi: "2g2f", value: 25, depth: 18, count: 7 },
        ]);
        expect(await book.lookup(afterP76)).toEqual([
            { usi: "3c3d", value: -40, depth: 16, count: 5 },
        ]);
        expect(await book.lookup(keyAfter("5g5f"))).toEqual([
            { usi: "3c3d", value: null, depth: null, count: null },
        ]);
        expect(await book.lookup(keyAfter("1g1f"))).toBeNull();
    });

    it("読む大きさが行より短くても、CRLF の改行でも引ける", async () => {
        const book = await openYaneuraOuBook(blob(sortedBook(entries, "\r\n")), { chunkBytes: 7 });
        for (const [key, lines] of Object.entries(entries))
            expect((await book.lookup(key))?.map((move) => move.usi)).toEqual(
                lines.map((line) => line.split(" ")[0]),
            );
    });

    it("同じ局面が続けて書かれていれば、手をまとめる", async () => {
        const text = [
            "#YANEURAOU-DB2016 1.00",
            `sfen ${start} 0`,
            "7g7f none 30 20 12",
            `sfen ${start} 1`,
            "7g7f none 99 1 1",
            "2g2f none 25 18 7",
        ].join("\n");
        const book = await openYaneuraOuBook(blob(text), { chunkBytes: 16 });
        expect((await book.lookup(start))?.map((move) => [move.usi, move.value])).toEqual([
            ["7g7f", 30],
            ["2g2f", 25],
        ]);
    });

    it("局面の順に並んでいないファイルは断る", async () => {
        const keys = Object.keys(entries).sort().reverse();
        const text = [
            "#YANEURAOU-DB2016 1.00",
            ...keys.flatMap((key) => [`sfen ${key} 1`, "7g7f none 0 0 0"]),
        ].join("\n");
        await expect(openYaneuraOuBook(blob(text), { chunkBytes: 32 })).rejects.toEqual(
            new YaneuraOuBookError("unsorted"),
        );
    });

    it("定跡でないファイルは断る", async () => {
        await expect(openYaneuraOuBook(blob('{"format":"x"}'))).rejects.toEqual(
            new YaneuraOuBookError("notBook"),
        );
        await expect(openYaneuraOuBook(blob("#YANEURAOU-DB2016 1.00\n"))).rejects.toEqual(
            new YaneuraOuBookError("notBook"),
        );
    });
});
