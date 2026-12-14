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

    it("日本語のコメント行や BOM があっても、局面の位置がずれずに引ける", async () => {
        const text =
            "\uFEFF" +
            [
                "#YANEURAOU-DB2016 1.00",
                // ▲7六歩の後の局面のキーは、平手の局面のキーより文字の順で前にある。
                `sfen ${afterP76} 1`,
                "// 角道を開ける",
                "3c3d none -40 16 5",
                `sfen ${start} 0`,
                "// 序盤の定跡（コメント）",
                "7g7f none 30 20 12",
            ].join("\n");
        const book = await openYaneuraOuBook(blob(text), { chunkBytes: 11 });
        expect((await book.lookup(start))?.map((move) => move.usi)).toEqual(["7g7f"]);
        expect((await book.lookup(afterP76))?.map((move) => move.usi)).toEqual(["3c3d"]);
    });

    it("日本語のコメントの後ろの、どの局面にも属さない手を拾わない", async () => {
        const text = [
            "#YANEURAOU-DB2016 1.00",
            `# ${"あ".repeat(62)}`,
            "2g2f none 999 10 5",
            `sfen ${start} 0`,
            "7g7f none 30 20 12",
        ].join("\n");
        const book = await openYaneuraOuBook(blob(text));
        expect((await book.lookup(start))?.map((move) => move.usi)).toEqual(["7g7f"]);
    });

    it("逆順の局面の後ろに長いコメントがあっても、最後の局面まで比べて断る", async () => {
        const text = [
            "#YANEURAOU-DB2016 1.00",
            `sfen ${start} 0`,
            "7g7f none 0 0 0",
            `sfen ${afterP76} 1`,
            "3c3d none 0 0 0",
            `# ${"x".repeat(20_000)}`,
        ].join("\n");
        await expect(openYaneuraOuBook(blob(text))).rejects.toEqual(
            new YaneuraOuBookError("unsorted"),
        );
    });

    it("局面の間に長いコメントがあっても、二分探索で同じ範囲を何度も読まない", async () => {
        const comment = `# ${"x".repeat(1_000_000)}`;
        const text = [sortedBook(entries).trimEnd(), comment, ""].join("\n");
        let bytesRead = 0;
        const counting = blob(text);
        const slice = counting.slice.bind(counting);
        counting.slice = (begin?: number, end?: number) => {
            bytesRead += (end ?? counting.size) - (begin ?? 0);
            return slice(begin, end);
        };
        const book = await openYaneuraOuBook(counting);
        // 局面の行の無い区間は、そこに局面が無いことを確かめるため一度は読む。読む量はその長さに比例する。
        for (const key of [start, keyAfter("1g1f")]) {
            bytesRead = 0;
            await book.lookup(key);
            expect(bytesRead).toBeLessThan(comment.length * 2.5);
        }
    });

    it("局面として読めない sfen の行があれば、定跡のファイルとして開かない", async () => {
        await expect(
            openYaneuraOuBook(blob("#YANEURAOU-DB2016 1.00\nsfen nonsense x y\nfoo\n")),
        ).rejects.toEqual(new YaneuraOuBookError("notBook"));
    });

    it("ヘッダーの無い BOM 付きのファイルでも、先頭の局面を引ける", async () => {
        const text = `\uFEFFsfen ${afterP76} 1\n3c3d none 0 0 0\nsfen ${start} 0\n7g7f none 0 0 0\n`;
        const book = await openYaneuraOuBook(blob(text));
        expect((await book.lookup(afterP76))?.map((move) => move.usi)).toEqual(["3c3d"]);
        expect((await book.lookup(start))?.map((move) => move.usi)).toEqual(["7g7f"]);
    });

    it("末尾に長いコメントがあっても、開くときに同じ範囲を何度も読まない", async () => {
        const comment = `# ${"x".repeat(1_000_000)}`;
        const counting = blob([sortedBook(entries).trimEnd(), comment, ""].join("\n"));
        let bytesRead = 0;
        const slice = counting.slice.bind(counting);
        counting.slice = (begin?: number, end?: number) => {
            bytesRead += (end ?? counting.size) - (begin ?? 0);
            return slice(begin, end);
        };
        await openYaneuraOuBook(counting);
        expect(bytesRead).toBeLessThan(comment.length * 4);
    });

    it("手数の欄が壊れた sfen の行や、末尾の壊れた sfen の行があれば開かない", async () => {
        await expect(
            openYaneuraOuBook(blob(`#YANEURAOU-DB2016 1.00\nsfen ${start} bad\n7g7f\n`)),
        ).rejects.toEqual(new YaneuraOuBookError("notBook"));
        await expect(
            openYaneuraOuBook(blob(`#YANEURAOU-DB2016 1.00\nsfen ${start} 0\n7g7f\nsfen broken\n`)),
        ).rejects.toEqual(new YaneuraOuBookError("notBook"));
    });

    it("ヘッダーの無い BOM 付きのファイルで、先頭の局面の行が読む範囲の境目をまたいでも引ける", async () => {
        const text = `\uFEFFsfen ${afterP76} 1\n3c3d none 0 0 0\nsfen ${start} 0\n7g7f none 0 0 0\n`;
        const book = await openYaneuraOuBook(blob(text), { chunkBytes: 16 });
        expect((await book.lookup(afterP76))?.map((move) => move.usi)).toEqual(["3c3d"]);
        expect((await book.lookup(start))?.map((move) => move.usi)).toEqual(["7g7f"]);
    });

    it("標本に入らなかった壊れた sfen の行に引くときに当たったら、定跡として読めないとする", async () => {
        const text = [
            "#YANEURAOU-DB2016 1.00",
            `sfen ${afterP76} 1`,
            "3c3d none 0 0 0",
            "sfen broken",
            `sfen ${start} 0`,
            "7g7f none 0 0 0",
            `# ${"x".repeat(10_000)}`,
        ].join("\n");
        await expect(
            openYaneuraOuBook(blob(text)).then((book) => book.lookup(start)),
        ).rejects.toEqual(new YaneuraOuBookError("notBook"));
    });

    it("末尾が sfen だけの行は局面の行として扱い、手に入れない", async () => {
        await expect(
            openYaneuraOuBook(blob(`#YANEURAOU-DB2016 1.00\nsfen ${start} 0\n7g7f\nsfen\n`)),
        ).rejects.toEqual(new YaneuraOuBookError("notBook"));
    });

    it("局面の行でない sfen で始まる行の後ろにある、最後の局面を見落とさない", async () => {
        const book = await openYaneuraOuBook(
            blob(`#YANEURAOU-DB2016 1.00\nsfenx\nsfen ${start} 0\n7g7f none 0 0 0\n`),
        );
        expect((await book.lookup(start))?.map((move) => move.usi)).toEqual(["7g7f"]);
    });

    it("sfen の後ろが空白とタブ以外で区切られた行は、壊れた局面の行として開かない", async () => {
        const text = `#YANEURAOU-DB2016 1.00\nsfen ${afterP76} 1\n3c3d\nsfen\u00A0${start} 0\n7g7f\n`;
        const bytes = Uint8Array.from(text, (char) => char.charCodeAt(0));
        await expect(openYaneuraOuBook(new Blob([bytes]))).rejects.toEqual(
            new YaneuraOuBookError("notBook"),
        );
    });

    it("BOM 付きのファイルでも、大きさは元のファイルのバイト数を返す", async () => {
        const file = new Blob([`\uFEFF${sortedBook(entries)}`]);
        expect((await openYaneuraOuBook(file)).size).toBe(file.size);
    });

    it("UTF-8 の NBSP で区切った壊れた局面の行を境目として扱い、前の局面に次の手を混ぜない", async () => {
        const text = [
            "#YANEURAOU-DB2016 1.00",
            `sfen ${afterP76} 1`,
            "3c3d none 0 0 0",
            `sfen\u00A0${start} 0`,
            "7g7f none 0 0 0",
        ].join("\n");
        await expect(
            openYaneuraOuBook(new Blob([text])).then((book) => book.lookup(afterP76)),
        ).rejects.toEqual(new YaneuraOuBookError("notBook"));
    });

    it("正規の表記でない局面の行（持ち駒の順・0xA0 の区切り）は開かない", async () => {
        const [board, turn] = start.split(" ");
        for (const line of [`sfen ${board} ${turn} PR 1`, `sfen ${board}\u00A0${turn} - 1`]) {
            const bytes = Uint8Array.from(`#YANEURAOU-DB2016 1.00\n${line}\n7g7f\n`, (char) =>
                char.charCodeAt(0),
            );
            await expect(openYaneuraOuBook(new Blob([bytes]))).rejects.toEqual(
                new YaneuraOuBookError("notBook"),
            );
        }
    });

    it("とても長い 1 行があっても、開く・引く時間が長さに比例する程度で済む", async () => {
        const book = await openYaneuraOuBook(
            blob(`${sortedBook(entries)}# ${"x".repeat(8 * 1024 * 1024)}\n`),
        );
        const started = performance.now();
        await book.lookup(start);
        await book.lookup(keyAfter("1g1f"));
        expect(performance.now() - started).toBeLessThan(4000);
    });

    it("同じ局面が何度も続けて書かれていても、読んだ範囲を読み直さない", async () => {
        const text = [
            "#YANEURAOU-DB2016 1.00",
            ...Array.from({ length: 1024 }, (_, i) => [
                `sfen ${start} ${i}`,
                "7g7f none 0 0 0",
            ]).flat(),
            "",
        ].join("\n");
        const counting = blob(text);
        let bytesRead = 0;
        const slice = counting.slice.bind(counting);
        counting.slice = (begin?: number, end?: number) => {
            bytesRead += (end ?? counting.size) - (begin ?? 0);
            return slice(begin, end);
        };
        const book = await openYaneuraOuBook(counting);
        bytesRead = 0;
        expect((await book.lookup(start))?.map((move) => move.usi)).toEqual(["7g7f"]);
        // 二分探索の 1 歩ごとに読む分と、続きを 1 回順に読む分だけで済む。
        expect(bytesRead).toBeLessThan(counting.size * 4);
    });

    it("一度に読む大きさに 0 を渡しても止まらずに開ける", async () => {
        const book = await openYaneuraOuBook(blob(sortedBook(entries)), { chunkBytes: 0 });
        expect((await book.lookup(start))?.map((move) => move.usi)).toEqual(["7g7f", "2g2f"]);
    });

    it("長すぎる局面の行は壊れた行とし、行頭に空白がある局面の行も境目として扱う", async () => {
        const padded = [
            "#YANEURAOU-DB2016 1.00",
            `sfen ${afterP76} 1${" ".repeat(300)}bad`,
            "3c3d",
            `sfen ${start} 0`,
            "7g7f",
        ].join("\n");
        await expect(
            openYaneuraOuBook(blob(padded)).then((book) => book.lookup(afterP76)),
        ).rejects.toEqual(new YaneuraOuBookError("notBook"));

        const indented = await openYaneuraOuBook(
            blob(`#YANEURAOU-DB2016 1.00\nsfen ${afterP76} 1\n3c3d\n  sfen ${start} 0\n7g7f\n`),
        );
        expect((await indented.lookup(afterP76))?.map((move) => move.usi)).toEqual(["3c3d"]);
        expect((await indented.lookup(start))?.map((move) => move.usi)).toEqual(["7g7f"]);
    });

    it("長いコメントの中に sfen が混ざっていても、開く・引くときに読む量が長さに比例する程度で済む", async () => {
        const piece = `${"x".repeat(4000)} sfen `;
        const comment = `# ${piece.repeat(250)}`;
        const counting = blob([sortedBook(entries).trimEnd(), comment, ""].join("\n"));
        let bytesRead = 0;
        const slice = counting.slice.bind(counting);
        counting.slice = (begin?: number, end?: number) => {
            bytesRead += (end ?? counting.size) - (begin ?? 0);
            return slice(begin, end);
        };
        const book = await openYaneuraOuBook(counting);
        expect(bytesRead).toBeLessThan(comment.length * 4);
        bytesRead = 0;
        await book.lookup(keyAfter("1g1f"));
        expect(bytesRead).toBeLessThan(comment.length * 2.5);
    });

    it("局面が多く並んだ後に長いコメントがあっても、開くときに読む量がファイルの大きさに比例する程度で済む", async () => {
        const firsts = [
            "7g7f",
            "2g2f",
            "5g5f",
            "1g1f",
            "9g9f",
            "6g6f",
            "4g4f",
            "3g3f",
            "8g8f",
            "6i7h",
        ];
        const seconds = [
            "3c3d",
            "8c8d",
            "5c5d",
            "1c1d",
            "9c9d",
            "4c4d",
            "6c6d",
            "7c7d",
            "2c2d",
            "4a3b",
        ];
        const thirds = [
            "2h2g",
            "6i5h",
            "4i5h",
            "3i4h",
            "7i6h",
            "5i6h",
            "1i1h",
            "9i9h",
            "8h7g",
            "3i3h",
        ];
        const many: Record<string, string[]> = {};
        for (const a of firsts)
            for (const b of seconds)
                for (const c of thirds) {
                    try {
                        many[keyAfter(a, b, c)] = ["1c1d none 0 0 0"];
                    } catch {
                        // 指せない組み合わせは使わない。
                    }
                }
        expect(Object.keys(many).length).toBeGreaterThan(500);
        const counting = blob(`${sortedBook(many)}# ${"x".repeat(1_000_000)}\n`);
        let bytesRead = 0;
        const slice = counting.slice.bind(counting);
        counting.slice = (begin?: number, end?: number) => {
            bytesRead += (end ?? counting.size) - (begin ?? 0);
            return slice(begin, end);
        };
        await openYaneuraOuBook(counting);
        expect(bytesRead).toBeLessThan(counting.size * 4);
    });

    it("一度に読む大きさに NaN を渡しても止まらずに開ける", async () => {
        const book = await openYaneuraOuBook(blob(sortedBook(entries)), { chunkBytes: Number.NaN });
        expect((await book.lookup(start))?.map((move) => move.usi)).toEqual(["7g7f", "2g2f"]);
    });

    it("途中で切れたファイルの最後の手の行は、欄が揃わなければ読まない", async () => {
        const truncated = `#YANEURAOU-DB2016 1.00\nsfen ${start} 0\n7g7f none 30 20 12\n2g2f`;
        const book = await openYaneuraOuBook(blob(truncated));
        expect((await book.lookup(start))?.map((move) => move.usi)).toEqual(["7g7f"]);
        const complete = await openYaneuraOuBook(blob(`${truncated} none 25 18 7`));
        expect((await complete.lookup(start))?.map((move) => move.usi)).toEqual(["7g7f", "2g2f"]);
    });

    it("行の長さは CR を除いて数え、空白で sfen の途中が切れた長い行は壊れた局面の行とする", async () => {
        const move = "7g7f none 30 20 12";
        const padded = move + " ".repeat(256 - move.length);
        for (const eol of ["\n", "\r\n"]) {
            const book = await openYaneuraOuBook(
                blob([`#YANEURAOU-DB2016 1.00`, `sfen ${start} 0`, padded, ""].join(eol)),
            );
            expect((await book.lookup(start))?.map((row) => row.usi)).toEqual(["7g7f"]);
        }
        const cut = [
            "#YANEURAOU-DB2016 1.00",
            `sfen ${afterP76} 1`,
            "3c3d",
            `${" ".repeat(253)}sfen ${start} 0`,
            "7g7f none 0 0 0",
        ].join("\n");
        await expect(
            openYaneuraOuBook(blob(cut)).then((book) => book.lookup(afterP76)),
        ).rejects.toEqual(new YaneuraOuBookError("notBook"));
    });

    it("ヘッダーの無い定跡で、先頭の空行やコメントを読み飛ばして開く", async () => {
        const book = await openYaneuraOuBook(
            blob(`\n// opening notes\n# memo\nsfen ${start} 0\n7g7f none 30 20 12\n`),
        );
        expect((await book.lookup(start))?.map((move) => move.usi)).toEqual(["7g7f"]);
    });

    it("256 文字の手の行の CR と LF が読む範囲の境目で分かれても、手を読む", async () => {
        const move = "7g7f none 30 20 12";
        const padded = move + " ".repeat(256 - move.length);
        const prefix = `#YANEURAOU-DB2016 1.00\r\nsfen ${start} 0\r\n`;
        const text = `${prefix}${padded}\r\n`;
        // 手の行は局面の行の直後から読むので、そこから CR までの長さで読む範囲が切れるようにする。
        const book = await openYaneuraOuBook(blob(text), { chunkBytes: padded.length + 1 });
        expect((await book.lookup(start))?.map((row) => row.usi)).toEqual(["7g7f"]);
    });

    it("空白だけの長い行は、壊れた局面の行としない", async () => {
        const book = await openYaneuraOuBook(blob(`${sortedBook(entries)}${" ".repeat(300)}\n`));
        expect((await book.lookup(start))?.map((move) => move.usi)).toEqual(["7g7f", "2g2f"]);
    });

    it("先後を反転した形でしか書かれていない局面は、反転して引き、手も反転して返す", async () => {
        // 平手を先後反転した局面は、同じ盤で後手番の局面。
        const [board] = start.split(" ");
        const book = await openYaneuraOuBook(
            blob(
                `#YANEURAOU-DB2016 1.00\nsfen ${board} w - 1\n3c3d none 40 10 5\nP*4d none 0 0 0\n8b2b+ none 0 0 0\n`,
            ),
        );
        expect(await book.lookup(start)).toEqual([
            { usi: "7g7f", value: 40, depth: 10, count: 5 },
            { usi: "P*6f", value: 0, depth: 0, count: 0 },
            { usi: "2h8h+", value: 0, depth: 0, count: 0 },
        ]);
    });

    it("途中で切れたファイルの最後の局面の行は無いものとし、ファイルは開ける", async () => {
        const text = `${sortedBook(entries)}sfen lnsgkgsnl/1r5`;
        const book = await openYaneuraOuBook(blob(text));
        expect((await book.lookup(start))?.map((move) => move.usi)).toEqual(["7g7f", "2g2f"]);
    });

    it("ヘッダーの無いファイルで、先頭のコメントが最初に読む範囲の境目をまたいでも開ける", async () => {
        const text = `// ${"x".repeat(4092)}\n// more\nsfen ${start} 0\n7g7f none 0 0 0\n`;
        const book = await openYaneuraOuBook(blob(text));
        expect((await book.lookup(start))?.map((move) => move.usi)).toEqual(["7g7f"]);
    });

    it("改行で終わらない最後の手の行は、回数の欄が無くても 4 つの欄が揃えば読む", async () => {
        const book = await openYaneuraOuBook(
            blob(`#YANEURAOU-DB2016 1.00\nsfen ${start} 0\n7g7f none -248 1`),
        );
        expect(await book.lookup(start)).toEqual([
            { usi: "7g7f", value: -248, depth: 1, count: null },
        ]);
    });
});
