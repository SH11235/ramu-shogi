import { describe, expect, it } from "vitest";
import {
    candidateArrowOption,
    readStoredShowMoveTargets,
    withCandidateArrowOption,
} from "./displaySettingsFields";
import { DEFAULT_DISPLAY_SETTINGS } from "./types";

describe("矢印の表示数", () => {
    it("「なし」はスイッチを切るだけにし、数は残す", () => {
        const one = withCandidateArrowOption(DEFAULT_DISPLAY_SETTINGS, "1");
        expect(candidateArrowOption(one)).toBe("1");
        const off = withCandidateArrowOption(one, "0");
        expect(candidateArrowOption(off)).toBe("0");
        expect(off.candidateArrowCount).toBe(1);
        // 研究ノートのスイッチで入れ直すと、前の数に戻る。
        expect(candidateArrowOption({ ...off, showCandidateArrows: true })).toBe("1");
    });

    it("3 つまで選べ、選んだ数を保存できる", () => {
        const three = withCandidateArrowOption(DEFAULT_DISPLAY_SETTINGS, "3");
        expect(three.candidateArrowCount).toBe(3);
        expect(candidateArrowOption(three)).toBe("3");
    });

    it("既定は 2 つ", () => {
        expect(candidateArrowOption(DEFAULT_DISPLAY_SETTINGS)).toBe("2");
    });
});

describe("保存した表示設定からの「駒の行き先を表示」", () => {
    it("切ったと保存してあるときだけ消す", () => {
        expect(readStoredShowMoveTargets(JSON.stringify({ showMoveTargets: false }))).toBe(false);
        expect(readStoredShowMoveTargets(JSON.stringify({ showMoveTargets: true }))).toBe(true);
    });

    it("項目の無い古い保存値・保存なし・壊れた値では出す", () => {
        expect(readStoredShowMoveTargets(JSON.stringify({ highlightLastMove: true }))).toBe(true);
        expect(readStoredShowMoveTargets(null)).toBe(true);
        expect(readStoredShowMoveTargets("{")).toBe(true);
        expect(readStoredShowMoveTargets("false")).toBe(true);
    });
});
