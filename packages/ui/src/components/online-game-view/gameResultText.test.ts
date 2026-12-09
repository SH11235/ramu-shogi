import { describe, expect, it } from "vitest";
import { savedGameEndReason, translateSavedGameEndReason } from "./gameResultText";

describe("研究ノートに保存する終局理由", () => {
    it("表示言語によらず決まった値で保存し、表示するときに訳す", () => {
        expect(savedGameEndReason({ winner: "b", reason: "resign" })).toBe("投了");
        expect(translateSavedGameEndReason("投了")).toBe("投了");
        expect(translateSavedGameEndReason("切断不戦敗")).not.toBe("");
    });

    it("知らない値はそのまま", () => {
        expect(savedGameEndReason({ winner: null, reason: "abort" })).toBe("abort");
        expect(translateSavedGameEndReason("Resigned")).toBe("Resigned");
    });
});
