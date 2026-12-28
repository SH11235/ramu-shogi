import { positionToBookKey } from "@shogi/app-core";
import { describe, expect, it } from "vitest";
import { stringifySearch } from "../../../router-search";
import { searchFor } from "../link";
import { walkLine } from "../positions";
import { SAMPLE_ID, sampleLine, sampleView } from "../sample";
import { type BookView, startView } from "../view";
import { readGivenFile, readGivenPosition, readGivenText } from "./read";

/** `手合割：平手 / 先手：山田 / 1 ７六歩(77) / 2 ３四歩(33)` を Shift_JIS で書いた `.kif`。 */
const SHIFT_JIS_KIF =
    "8ee88d878a84814695bd8ee80d0a90e68ee881468e5293630d0a31208256985a95e0283737290d0a32208252" +
    "8e6c95e0283333290d0a";
const bytesOf = (hex: string) =>
    Uint8Array.from(hex.match(/../g) ?? [], (byte) => Number.parseInt(byte, 16));

const kif = (text: string, name = "a.kif", type = "") => new File([text], name, { type });
const PNG = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);

describe("渡されたファイルの見分け", () => {
    it("Shift_JIS と UTF-8 の棋譜を読む", async () => {
        for (const file of [
            new File([bytesOf(SHIFT_JIS_KIF)], "a.kif"),
            kif("\ufeff手合割：平手\r\n先手：山田\r\n1 ７六歩(77)\r\n2 ３四歩(33)\r\n"),
        ]) {
            expect(await readGivenFile(file)).toMatchObject({
                kind: "record",
                record: { line: { moves: ["7g7f", "3c3d"] }, names: ["山田", ""], cut: null },
            });
        }
    });

    it("拡張子の無い棋譜も中身で読む", async () => {
        const given = await readGivenFile(kif("+7776FU\n-3334FU", "kifu"));
        expect(given).toMatchObject({ kind: "record" });
    });

    it("定跡は、拡張子が違っても中身で見分け、棋譜とは読まない", async () => {
        const db =
            "#YANEURAOU-DB2016 1.00\r\nsfen lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1\r\n7g7f 3c3d 30 20 1\r\n";
        for (const file of [
            kif(db, "book.db"),
            kif(db, "book.txt"),
            kif(db.slice(db.indexOf("sfen")), "book.txt"),
            kif("YANE-BINBOOK-V1\0", "download"),
            kif("壊れた定跡", "book.ybb"),
        ]) {
            expect(await readGivenFile(file)).toEqual({ kind: "book", file });
        }
        const handle = {} as FileSystemFileHandle;
        const file = kif(db, "book.db");
        expect(await readGivenFile(file, handle)).toEqual({ kind: "book", file, handle });
    });

    it("画像を見分ける", async () => {
        const named = new File([PNG], "a.png");
        const typed = new File([PNG], "image", { type: "image/heic" });
        expect(await readGivenFile(named)).toEqual({ kind: "image", file: named });
        expect(await readGivenFile(typed)).toEqual({ kind: "image", file: typed });
    });

    it("棋譜の名前で読めないものは中身を返し、ほかの種類は断る", async () => {
        expect(await readGivenFile(kif("こんにちは"))).toEqual({
            kind: "unreadable",
            text: "こんにちは",
        });
        expect(await readGivenFile(kif("", "a.kif"))).toEqual({ kind: "empty" });
        for (const file of [
            new File([Uint8Array.of(0x25, 0x50, 0x44, 0x46, 0, 255)], "a.pdf"),
            new File([new Uint8Array(3 << 20)], "a.bin"),
            new File([], "folder"),
        ]) {
            expect(await readGivenFile(file)).toEqual({ kind: "unknownFile" });
        }
    });
});

describe("このアプリの付属の定跡のリンク", () => {
    const line = {
        ...sampleLine("yagura"),
        moves: ["7g7f", "3c3d", "8h2b+", "3a2b", "B*4e", "7a7b", "4e6c+"],
    };
    const link = (view: BookView, base = "https://ramu-shogi.sh11235.com/book") =>
        `${base}${stringifySearch({ ...searchFor(view, SAMPLE_ID) })}`;
    const boardAt = (text: string) => {
        const given = readGivenPosition(text);
        return given.kind === "position" ? positionToBookKey(given.position.position) : given.kind;
    };

    it("手順と、見ていた手数を読む。成る手も、途中で空白に変わった成る手も成る", () => {
        const written = link(startView(line, 4));
        for (const text of [written, ` ${written}\n`, written.replaceAll("%2B", "+")]) {
            expect(readGivenText(text)).toMatchObject({
                kind: "record",
                record: { line, cut: null, ply: 4 },
            });
            expect(boardAt(text)).toBe(walkLine(line)[4].sfen);
        }
        const english = "https://ramu-shogi.sh11235.com/en/book";
        expect(boardAt(link(startView(line, 7), english))).toBe(walkLine(line)[7].sfen);
    });

    it("戦型だけのリンクも、局面から始まるリンクも、指している局面を読む", () => {
        const gangi = sampleView("gangi");
        const moves = walkLine(gangi.line);
        expect(boardAt(link({ ...gangi, ply: 3 }))).toBe(moves[3].sfen);
        const from = { start: walkLine(line)[4].sfen, startPly: 4, moves: ["B*4e", "7a7b"] };
        const view = startView(from, 5);
        expect(readGivenText(link(view))).toMatchObject({ record: { line: from, ply: 5 } });
        expect(boardAt(link(view))).toBe(walkLine(line)[5].sfen);
        expect(boardAt(link(startView(line, 0)))).toBe(walkLine(line)[0].sfen);
    });

    it("途中に指せない手があれば、その手前で止める", () => {
        const broken = link(startView({ ...line, moves: ["7g7f", "3c3e", "2g2f"] }, 3));
        expect(readGivenPosition(broken)).toMatchObject({
            position: { stopped: { line: { moves: ["7g7f"] }, cut: { usi: "3c3e" } } },
        });
    });

    it("途中が欠けた手でも、そこで止まったことを残す", () => {
        const broken = "https://ramu-shogi.sh11235.com/book?book=sample&moves=7g7f.3c3.2g2f&ply=3";
        const stopped = { line: { moves: ["7g7f"] }, cut: { usi: null, written: "3c3" } };
        expect(readGivenPosition(broken)).toMatchObject({ position: { stopped } });
        expect(readGivenText(broken)).toMatchObject({ record: { ...stopped, ply: 1 } });
    });

    it("手の抜けた所より先へは進めない", () => {
        const base = "https://ramu-shogi.sh11235.com/book?book=sample&ply=3&moves=";
        for (const [moves, played] of [
            ["7g7f..3c3d", ["7g7f"]],
            ["7g7f.3c3d.", ["7g7f", "3c3d"]],
        ] as const) {
            expect(readGivenText(base + moves)).toMatchObject({
                record: { line: { moves: played }, cut: { usi: null }, ply: played.length },
            });
        }
    });

    it("前後の言葉と一緒に写しても、リンクの局面を読む。棋譜に書き添えたものは読まない", () => {
        const written = link(startView(line, 7));
        const end = walkLine(line)[7].sfen;
        for (const text of [
            `▲７六歩からの矢倉です ${written}`,
            `${written}\nここで 1 手`,
            `見て (${written})`,
            `これ→${written}。`,
        ]) {
            expect(boardAt(text)).toBe(end);
            expect(readGivenText(text)).toMatchObject({ record: { line, cut: null, ply: 7 } });
        }
        const kifu = `手合割：平手\n*${written}\n   1 ２六歩(27)\n`;
        expect(readGivenText(kifu)).toMatchObject({ record: { line: { moves: ["2g2f"] } } });
    });

    it("端末の中だけで通じるリンクと、読めない局面のリンクは、別の局面にせずに断る", () => {
        const base = "https://ramu-shogi.sh11235.com/book";
        for (const text of [
            `${base}?book=sample&given=k3f9`,
            `${base}?book=a1`,
            `${base}?book=sample&start=9%2F9%20b%20-%203&moves=7g7f`,
            `${base}?book=sample&moves=7g7.3c3d`,
            `${base}?book=sample&opening=none`,
            "https://ramu-shogi.sh11235.com/else/book?book=sample&opening=kakugawari",
            "https://example.org/book?book=sample&opening=kakugawari",
        ]) {
            expect(readGivenText(text).kind).toBe("unreadable");
            expect(readGivenPosition(text).kind).toBe("unreadable");
        }
    });
});

describe("ほかのサイトのリンク", () => {
    const board = "lnsgkgsnl/1r5b1/ppppppppp/9/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL";

    it("中に書いてある手を、平手からの手として読まない", () => {
        for (const text of [
            `https://example.org/board?sfen=${encodeURIComponent(`${board} w - 2`)}&moves=3c3d,2g2f`,
            `https://example.org/board?sfen=${board}_w_-_2&moves=3c3d.2g2f`,
            "見て https://example.org/?moves=7g7f.3c3d です",
            "https://example.org/kifu#7g7f",
            "https://ramu-shogi.sh11235.com/book?book=a1&moves=7g7f.3c3d",
        ]) {
            expect(readGivenText(text)).toEqual({ kind: "unreadable", text });
        }
    });

    it("前後に書いてある棋譜と、始まりの局面まで読めるものは読む", () => {
        const moves = ["7g7f", "3c3d"];
        for (const text of [
            "https://example.org/?moves=2g2f\n7g7f 3c3d",
            "7g7f 3c3d https://example.org/?moves=2g2f",
            "https://example.org/?moves=2g2f startpos moves 7g7f 3c3d",
        ]) {
            expect(readGivenText(text)).toMatchObject({ record: { line: { moves }, cut: null } });
        }
        expect(readGivenText(`https://example.org/?sfen=${board} w - 2 moves 3c3d`)).toMatchObject({
            record: { line: { start: `${board} w -`, moves: ["3c3d"] } },
        });
    });
});

it("空の文字と、読めない文字を分ける", () => {
    expect(readGivenText(" \n ")).toEqual({ kind: "empty" });
    expect(readGivenText("こんにちは")).toEqual({ kind: "unreadable", text: "こんにちは" });
});
