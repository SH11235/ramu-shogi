import { describe, expect, it } from "vitest";
import { csaMoveText, csaPvText, STARTPOS_SFEN } from "./csaMoveText";

describe("csaMoveText", () => {
    it("直前の局面から、棋譜の表記にする", () => {
        expect(csaMoveText("7g7f", STARTPOS_SFEN, "japanese")).toBe("☗7六歩(77)");
        expect(csaMoveText("7g7f", STARTPOS_SFEN, "western")).toBe("☗ P-76");
    });

    it("局面を読めないときも、USI を見せない", () => {
        expect(csaMoveText("7g7f", undefined, "japanese")).toBe("?");
        expect(csaMoveText("7g7f", "before", "japanese")).toBe("?");
    });
});

describe("csaPvText", () => {
    it("読み筋を棋譜の表記で並べる", () => {
        expect(csaPvText(["7g7f", "3c3d"], null, "japanese")).toBe("☗7六歩 ☖3四歩");
    });

    it("局面と合わない読み筋は出さない", () => {
        expect(csaPvText(["3c3d", "2g2f"], STARTPOS_SFEN, "japanese")).toBe("");
        expect(csaPvText([], STARTPOS_SFEN, "japanese")).toBe("");
        expect(csaPvText(["7g7f"], "after", "japanese")).toBe("");
    });
});
