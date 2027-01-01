import { describe, expect, it } from "vitest";
import type { ClockSettings } from "../hooks/useClockManager";
import {
    formatTimeRule,
    normalizeTimeSettings,
    startingClock,
    timeRuleInPlay,
} from "./timeSettings";

const DEFAULTS: ClockSettings = {
    sente: { mainMs: 0, byoyomiMs: 10_000, incrementMs: 0, enabled: false },
    gote: { mainMs: 0, byoyomiMs: 3_000, incrementMs: 0, enabled: true },
};

describe("normalizeTimeSettings", () => {
    it("加算の項目が無い保存値は、加算なしとして読む", () => {
        const saved = {
            sente: { mainMs: 600_000, byoyomiMs: 30_000, enabled: true },
            gote: { mainMs: 0, byoyomiMs: 3_000, enabled: true },
        } as unknown as ClockSettings;
        const result = normalizeTimeSettings(saved, DEFAULTS);
        expect(result.sente.incrementMs).toBe(0);
        expect(result.gote.incrementMs).toBe(0);
        expect(result.sente.mainMs).toBe(600_000);
    });

    it("加算は秒への読み替えをせず、読めない値は加算なしにする", () => {
        const saved = {
            sente: { mainMs: 60_000, byoyomiMs: 0, incrementMs: 500, enabled: true },
            gote: { mainMs: 60_000, byoyomiMs: 0, incrementMs: null, enabled: true },
        } as unknown as ClockSettings;
        const result = normalizeTimeSettings(saved, DEFAULTS);
        expect(result.sente.incrementMs).toBe(500);
        expect(result.gote.incrementMs).toBe(0);
    });

    it("加算を保存した値はそのまま読む", () => {
        const saved: ClockSettings = {
            sente: { mainMs: 60_000, byoyomiMs: 0, incrementMs: 1_000, enabled: true },
            gote: { mainMs: 180_000, byoyomiMs: 0, incrementMs: 2_000, enabled: true },
        };
        expect(normalizeTimeSettings(saved, DEFAULTS)).toEqual(saved);
    });
});

const ZERO = { mainMs: 0, byoyomiMs: 0, incrementMs: 0, enabled: true };

describe("timeRuleInPlay", () => {
    it("全部 0 秒は、人なら無制限、AI なら短い考慮時間として読む", () => {
        expect(timeRuleInPlay(ZERO, { isAi: false })).toEqual({ ...ZERO, enabled: false });
        expect(timeRuleInPlay(ZERO, { isAi: true })).toEqual({ ...ZERO, byoyomiMs: 3_000 });
    });

    it.each([
        ["加算だけ", { incrementMs: 5_000 }],
        ["秒読みだけ", { byoyomiMs: 30_000 }],
        ["切れ負け", { mainMs: 60_000 }],
        ["時間無制限", { enabled: false }],
    ])("%sは設定のまま", (_, part) => {
        const clock = { ...ZERO, ...part };
        expect(timeRuleInPlay(clock, { isAi: false })).toBe(clock);
    });
});

describe("startingClock", () => {
    it("加算だけなら加算 1 回分の持ち時間で始め、元の設定は変えない", () => {
        const clock = { ...ZERO, incrementMs: 5_000 };
        expect(startingClock(clock, { isAi: false })).toEqual({ ...clock, mainMs: 5_000 });
        expect(clock.mainMs).toBe(0);
    });

    it.each([
        ["持ち時間と加算", { mainMs: 30_000, incrementMs: 5_000 }],
        ["秒読みと加算", { byoyomiMs: 10_000, incrementMs: 5_000 }],
    ])("%sは設定のまま始める", (_, part) => {
        const clock = { ...ZERO, ...part };
        expect(startingClock(clock, { isAi: false })).toBe(clock);
    });
});

describe("formatTimeRule", () => {
    const clock = (mainMs: number, byoyomiMs: number, incrementMs = 0) => ({
        mainMs,
        byoyomiMs,
        incrementMs,
    });

    it("秒読みと加算を書き分ける（+ は加算だけ）", () => {
        expect(formatTimeRule(clock(600_000, 30_000))).toBe("10分 秒読み30秒");
        expect(formatTimeRule(clock(300_000, 0, 10_000))).toBe("5分 +10秒");
        expect(formatTimeRule(clock(0, 0, 5_000))).toBe("1手ごと +5秒");
    });

    it("持ち時間なしの秒読みは、AI の考慮時間なら「1手◯秒」", () => {
        expect(formatTimeRule(clock(0, 30_000))).toBe("秒読み30秒");
        expect(formatTimeRule(clock(0, 3_000), { perMove: true })).toBe("1手3秒");
    });

    it("秒読みも加算もなければ切れ負け、時間を決めていなければ空", () => {
        expect(formatTimeRule(clock(600_000, 0))).toBe("10分 切れ負け");
        expect(formatTimeRule(clock(0, 0))).toBe("");
    });
});
