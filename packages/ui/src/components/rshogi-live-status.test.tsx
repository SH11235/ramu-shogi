import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
    formatThinkingTime,
    isLowTime,
    LiveEvalBar,
    lastMoveText,
    liveEvalSenteShare,
    remainingRatio,
} from "./rshogi-live-status";
import { MATE_WITHOUT_PLY } from "./shogi-match/utils/kifFormat";

describe("liveEvalSenteShare", () => {
    it("0 で半分、プラスで先手側、マイナスで後手側が伸びる", () => {
        expect(liveEvalSenteShare({ evalCp: 0 })).toBe(0.5);
        const plus = liveEvalSenteShare({ evalCp: 300 });
        expect(plus).toBeGreaterThan(0.5);
        expect(liveEvalSenteShare({ evalCp: -300 })).toBeCloseTo(1 - plus);
    });

    it("大差でも相手の色を残し、詰みだけを塗り切る", () => {
        expect(liveEvalSenteShare({ evalCp: 20_000 })).toBeLessThan(1);
        expect(liveEvalSenteShare({ evalCp: -20_000 })).toBeGreaterThan(0);
        expect(liveEvalSenteShare({ evalMate: MATE_WITHOUT_PLY })).toBe(1);
        expect(liveEvalSenteShare({ evalMate: -MATE_WITHOUT_PLY })).toBe(0);
    });
});

describe("LiveEvalBar", () => {
    it("詰みは詰ませる側の印で出す", () => {
        render(<LiveEvalBar value={{ evalMate: -MATE_WITHOUT_PLY }} showScore />);
        expect(screen.getByText("☖詰み")).toBeDefined();
    });
});

describe("remainingRatio / isLowTime", () => {
    it("加算で持ち時間を超えても 1 に収め、持ち時間が無ければ割合を出さない", () => {
        expect(remainingRatio(330_000, 300_000)).toBe(1);
        expect(remainingRatio(0, 300_000)).toBe(0);
        expect(remainingRatio(10_000, 0)).toBeUndefined();
    });

    it("1 割ちょうどはまだ少なくない", () => {
        expect(isLowTime(0.1, false)).toBe(false);
        expect(isLowTime(0.099, false)).toBe(true);
        expect(isLowTime(1, true)).toBe(true);
        expect(isLowTime(undefined, false)).toBe(false);
    });
});

describe("formatThinkingTime", () => {
    it("秒を切り捨てて m:ss にする", () => {
        expect(formatThinkingTime(999)).toBe("0:00");
        expect(formatThinkingTime(35_900)).toBe("0:35");
        expect(formatThinkingTime(3_661_000)).toBe("61:01");
    });
});

describe("lastMoveText", () => {
    it("後手番から始まる局面でも、指した側の印を付ける", () => {
        const start = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL w - 1";
        expect(lastMoveText(start, ["3c3d"], "japanese")).toMatch(/^☖/);
        expect(lastMoveText("startpos", ["7g7f"], "japanese")).toMatch(/^☗/);
    });

    it("手が無いとき・再生できないときは出さない", () => {
        expect(lastMoveText("startpos", [], "japanese")).toBeUndefined();
        expect(lastMoveText("startpos", ["5e5d", "3c3d"], "japanese")).toBeUndefined();
    });
});
