import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { describeTimeRule, PlayMyStatus, PlayPlayerBar, useHasMyStatus } from "./PlayPlayerBar";

let preparingRematch = false;
let bottom: "sente" | "gote" = "sente";
let goteMainMs = 0;
let passRights: { sente: number; gote: number } | undefined;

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
            timeSettings: { sente: time, gote: { ...time, mainMs: goteMainMs } },
            engineSearchLimits: { sente: { kind: "clock" }, gote: { kind: "clock" } },
            passRightsSettings: { enabled: passRights !== undefined },
        }),
    };
});
vi.mock("../contexts/MatchStateContext", () => {
    const clock = { mainMs: 0, byoyomiMs: 10_000 };
    return {
        useMatchState: () => ({
            getHandInfo: (position: "top" | "bottom") => ({
                owner: (position === "bottom") === (bottom === "sente") ? "sente" : "gote",
            }),
            sides: { sente: { role: "human" }, gote: { role: "engine" } },
            isMatchRunning: !preparingRematch,
            position: { turn: "sente", passRights },
            clocks: { sente: clock, gote: { ...clock, mainMs: goteMainMs } },
            displaySettings: { showEngineReading: false },
        }),
    };
});

vi.mock("../components/PlayerIcon", () => ({ PlayerIcon: () => null }));

afterEach(() => {
    cleanup();
    preparingRematch = false;
    bottom = "sente";
    goteMainMs = 0;
    passRights = undefined;
});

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

it("秒読みが短くても、「もう一局」の準備中は自分の時間を急ぎの表示にしない", () => {
    const { unmount } = render(<PlayPlayerBar position="bottom" />);
    expect(screen.getByText("残り 10秒").className).toContain("before:bg-wafuu-shu");
    unmount();

    preparingRematch = true;
    render(<PlayPlayerBar position="bottom" />);
    expect(screen.getByText("秒読み10秒").className).not.toContain("wafuu-shu");
});

function Status() {
    return <div data-testid="status">{useHasMyStatus() && <PlayMyStatus />}</div>;
}

describe("PlayMyStatus（スマホの手番の行の右）", () => {
    const text = () => screen.getByTestId("status").textContent;

    it("盤の下が自分なら、時間だけを出す", () => {
        render(<Status />);
        expect(text()).toBe("残り 10秒");
    });

    it("盤を反転して AI が下に来たら、名前を省かず、減らない考慮時間は出さない", () => {
        bottom = "gote";
        const { rerender } = render(<Status />);
        expect(text()).toBe("簡易AI");
        expect(screen.getByText("簡易AI").className).not.toContain("max-[399px]:hidden");

        goteMainMs = 60_000;
        rerender(<Status />);
        expect(text()).toBe("簡易AI・残り 01:00");
    });

    it("パス権の残りは、盤の下が AI のときだけ短く添える（自分の残りはパスのボタンに出す）", () => {
        passRights = { sente: 2, gote: 1 };
        const { rerender } = render(<Status />);
        expect(text()).toBe("残り 10秒");
        bottom = "gote";
        rerender(<Status />);
        expect(text()).toContain("パス1");
    });
});
