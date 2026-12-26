import { describe, expect, it } from "vitest";
import { readGivenFile, readGivenText } from "./read";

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
                record: { line: { moves: ["7g7f", "3c3d"] }, names: ["山田", ""], cut: false },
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

it("空の文字と、読めない文字を分ける", () => {
    expect(readGivenText(" \n ")).toEqual({ kind: "empty" });
    expect(readGivenText("こんにちは")).toEqual({ kind: "unreadable", text: "こんにちは" });
});
