import { describe, expect, it } from "vitest";
import { MATE_WITHOUT_PLY } from "./kifFormat";
import { evalTextColor, getEvalClassName } from "./kifuEvalClassName";

describe("観戦の棋譜の色", () => {
    it.each([
        [{ evalCp: 129 }, "shu"],
        [{ evalCp: -129 }, "ai"],
        [{ evalCp: 0 }, "sumi-light"],
        [{ evalCp: 0.1 }, "sumi-light"],
        [{ evalMate: 3 }, "shu"],
        [{ evalMate: -5 }, "ai"],
        [{ evalMate: -0 }, "ai"],
        [{ evalMate: 0 }, "shu"],
        [{ evalMate: -MATE_WITHOUT_PLY }, "ai"],
        [{ evalMate: 1.5, evalCp: 129 }, "shu"],
        [{}, "sumi-light"],
    ])("値だけで色が決まる: %o", (value, tone) => {
        for (const mover of ["sente", "gote"] as const) {
            expect(getEvalClassName({ ply: 1, mover, ...value }, true).split(" ")).toContain(
                `text-wafuu-${tone}`,
            );
        }
    });
});

describe("evalTextColor", () => {
    it("プラスは朱、マイナスは藍、0 は墨、詰みは勝つ側の色にする", () => {
        expect(evalTextColor(8)).toBe("text-wafuu-shu");
        expect(evalTextColor(-8)).toBe("text-wafuu-ai");
        expect(evalTextColor(0)).toBe("text-wafuu-sumi");
        expect(evalTextColor(undefined, 5)).toBe("text-wafuu-shu");
        expect(evalTextColor(undefined, -5)).toBe("text-wafuu-ai");
    });
});
