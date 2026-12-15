import { describe, expect, it } from "vitest";
import { normalizeMoveNotation, resolveMoveNotation } from "./moveDisplayNotation";
import { getBoardLabels } from "./utils/coordinateFormat";

describe("move display notation", () => {
    it("Englishだけ自動で西洋式、ほかの言語は現行表示", () => {
        expect(resolveMoveNotation(normalizeMoveNotation(undefined), "en")).toBe("western");
        expect(resolveMoveNotation("auto", "ja")).toBe("japanese");
        expect(resolveMoveNotation("auto", "zh-CN")).toBe("japanese");
        expect(resolveMoveNotation("auto", "zh-TW")).toBe("japanese");
    });

    it("明示した表記を言語より優先し、不明な保存値は自動に戻す", () => {
        expect(resolveMoveNotation("japanese", "en")).toBe("japanese");
        expect(resolveMoveNotation("western", "ja")).toBe("western");
        expect(normalizeMoveNotation("usi")).toBe("auto");
    });

    it("西洋式の段を数字にし、両方の向きを保つ", () => {
        expect(getBoardLabels(false, "western").ranks.join("")).toBe("123456789");
        expect(getBoardLabels(true, "western").ranks.join("")).toBe("987654321");
        expect(getBoardLabels(false, "western").files.join("")).toBe("987654321");
        expect(getBoardLabels(false).ranks.join("")).toBe("一二三四五六七八九");
    });
});
