import { parseCsaGameRecord } from "@shogi/app-core";
import { createTranslator, loadCatalog, setActiveTranslator } from "@shogi/i18n";
import { installSourceTranslatorForTests } from "@shogi/i18n/testing";
import { afterEach, describe, expect, it } from "vitest";
import { csaParseErrorText } from "./csaParseErrorText";

const errorOf = (csa: string): unknown => {
    try {
        parseCsaGameRecord(csa);
    } catch (error) {
        return error;
    }
    throw new Error("例外になりませんでした");
};

const DOUBLE_PAWN = "P-51OU\nP+19FU00FU\n+\n+0018FU";
const TOO_MANY_PAWNS = `PI\nP+${"00FU".repeat(19)}\n+`;

describe("csaParseErrorText", () => {
    afterEach(() => installSourceTranslatorForTests());

    it("指せない手は、行番号・指し手・理由を表示言語で示す", async () => {
        expect(csaParseErrorText(errorOf(DOUBLE_PAWN))).toBe(
            "4 行目の指し手を適用できません: +0018FU（二歩です）",
        );
        setActiveTranslator(createTranslator("en", await loadCatalog("en")));
        expect(csaParseErrorText(errorOf(DOUBLE_PAWN))).toBe(
            "Cannot apply the move on line 4: +0018FU (two unpromoted pawns on the same file (nifu))",
        );
        setActiveTranslator(createTranslator("zh-CN", await loadCatalog("zh-CN")));
        expect(csaParseErrorText(errorOf(DOUBLE_PAWN))).not.toMatch(/[ぁ-ん]/);
    });

    it("開始局面の誤りは、駒を棋譜の字で示す", async () => {
        expect(csaParseErrorText(errorOf(TOO_MANY_PAWNS))).toBe(
            "CSA の開始局面を解釈できません（駒の枚数が 1 組を超えています。歩が 37 枚（上限 18 枚））",
        );
        setActiveTranslator(createTranslator("en", await loadCatalog("en")));
        expect(csaParseErrorText(errorOf(TOO_MANY_PAWNS))).toBe(
            "Cannot read CSA starting position (more pieces than one set has: 歩 ×37 (max 18))",
        );
    });

    it("診断の文で包み直した例外も、元の理由で示す", () => {
        const wrapped = new Error("invalid start position in snapshot", {
            cause: errorOf(TOO_MANY_PAWNS),
        });
        expect(csaParseErrorText(wrapped)).toMatch(/^CSA の開始局面を解釈できません（駒の枚数/);
    });

    it("CSA の読み込み以外の例外は、その文のまま返す", () => {
        expect(csaParseErrorText(new Error("別の理由"))).toBe("別の理由");
        expect(csaParseErrorText("文字列")).toBe("文字列");
    });
});
