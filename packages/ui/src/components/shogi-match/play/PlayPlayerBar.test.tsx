import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { describeRemaining, describeTimeRule, PlayPlayerBar } from "./PlayPlayerBar";

let preparingRematch = false;

vi.mock("../ShogiMatchContext", () => ({
    useShogiMatchConfig: () => ({
        play: {
            phase: "playing",
            preparingRematch,
            playerNames: { sente: "あなた", gote: "簡易AI" },
        },
    }),
}));
vi.mock("../contexts/MatchSettingsContext", () => {
    const time = { mainMs: 0, byoyomiMs: 10_000, incrementMs: 0, enabled: true };
    return {
        useMatchSettings: () => ({
            timeSettings: { sente: time, gote: time },
            engineSearchLimits: { sente: { kind: "clock" }, gote: { kind: "clock" } },
            passRightsSettings: { enabled: false },
        }),
    };
});
vi.mock("../contexts/MatchStateContext", () => {
    const clock = { mainMs: 0, byoyomiMs: 10_000 };
    return {
        useMatchState: () => ({
            getHandInfo: () => ({ owner: "sente" }),
            sides: { sente: { role: "human" }, gote: { role: "engine" } },
            isMatchRunning: !preparingRematch,
            position: { turn: "sente" },
            clocks: { sente: clock, gote: clock },
            displaySettings: { showEngineReading: false },
        }),
    };
});
vi.mock("./PlayPromotionPicker", () => ({
    PlayPromotionPicker: () => null,
    useIsChoosingPromotion: () => false,
}));

vi.mock("../components/PlayerIcon", () => ({ PlayerIcon: () => null }));

const rule = (mainMs: number, byoyomiMs: number, incrementMs = 0) => ({
    mainMs,
    byoyomiMs,
    incrementMs,
});

describe("describeTimeRule", () => {
    it("持ち時間と秒読みは「分 秒読み◯秒」（+ は加算にだけ使う）", () => {
        expect(describeTimeRule(rule(600_000, 30_000))).toBe("10分 秒読み30秒");
    });

    it("1 分に満たない持ち時間は秒で書く（0分にしない）", () => {
        expect(describeTimeRule(rule(20_000, 5_000))).toBe("20秒 秒読み5秒");
    });

    it("分と秒が混ざる持ち時間", () => {
        expect(describeTimeRule(rule(90_000, 5_000))).toBe("1分30秒 秒読み5秒");
    });

    it("加算は「分 +◯秒」", () => {
        expect(describeTimeRule(rule(300_000, 0, 10_000))).toBe("5分 +10秒");
    });

    it("持ち時間なしは、人は「秒読み◯秒」、AI は「1手◯秒」", () => {
        expect(describeTimeRule(rule(0, 10_000))).toBe("秒読み10秒");
        expect(describeTimeRule(rule(0, 10_000), { perMove: true })).toBe("1手10秒");
    });

    it("秒読みも加算もなければ切れ負け", () => {
        expect(describeTimeRule(rule(300_000, 0))).toBe("5分 切れ負け");
        expect(describeTimeRule(rule(20_000, 0))).toBe("20秒 切れ負け");
    });

    it("1 分の境目（秒は切り上げ）", () => {
        expect(describeTimeRule(rule(59_001, 0))).toBe("1分 切れ負け");
        expect(describeTimeRule(rule(60_000, 0))).toBe("1分 切れ負け");
        expect(describeTimeRule(rule(60_001, 0))).toBe("1分1秒 切れ負け");
    });

    it("どれも 0 なら「1手0秒」", () => {
        expect(describeTimeRule(rule(0, 0))).toBe("1手0秒");
    });
});

describe("describeRemaining", () => {
    it("1 分以上は分:秒", () => {
        expect(describeRemaining(572_000, 30_000)).toBe("残り 09:32");
        expect(describeRemaining(60_000, 30_000)).toBe("残り 01:00");
    });

    it("1 分の境目で表示が止まらない（切り上げに揃える）", () => {
        expect(describeRemaining(60_500, 0)).toBe("残り 01:01");
        expect(describeRemaining(59_500, 0)).toBe("残り 01:00");
        expect(describeRemaining(59_000, 0)).toBe("残り 59秒");
    });

    it("1 分を切ったら秒", () => {
        expect(describeRemaining(17_200, 30_000)).toBe("残り 18秒");
    });

    it("持ち時間が尽きたら秒読みの残り", () => {
        expect(describeRemaining(0, 4_100)).toBe("残り 5秒");
        expect(describeRemaining(0, 0)).toBe("残り 0秒");
    });
});

it("秒読みが短くても、「もう一局」の準備中は自分の時間を急ぎの表示にしない", () => {
    const { unmount } = render(<PlayPlayerBar position="bottom" />);
    expect(screen.getByText("残り 10秒").className).toContain("before:bg-wafuu-shu");
    unmount();

    preparingRematch = true;
    render(<PlayPlayerBar position="bottom" />);
    expect(screen.getByText("秒読み10秒").className).not.toContain("wafuu-shu");
});
