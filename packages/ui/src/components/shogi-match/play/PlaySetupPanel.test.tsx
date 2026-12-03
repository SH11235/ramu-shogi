import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MatchSettingsProvider } from "../contexts/MatchSettingsContext";
import { type PlayScreenConfig, ShogiMatchProvider } from "../ShogiMatchContext";
import type { SideSetting } from "../types";
import { DEFAULT_DISPLAY_SETTINGS, DEFAULT_PASS_RIGHTS_SETTINGS } from "../types";
import { PlaySetupPanel } from "./PlaySetupPanel";

vi.mock("../contexts/MatchStateContext", () => ({
    useMatchState: () => ({ displaySettings: DEFAULT_DISPLAY_SETTINGS }),
}));

const HUMAN: SideSetting = { role: "human" };
const AI: SideSetting = { role: "engine", engineId: "wasm" };
const CLOCK = { mainMs: 0, byoyomiMs: 30_000, incrementMs: 0, enabled: true };

function renderPanel(
    busyReason: PlayScreenConfig["busyReason"],
    sides: { sente: SideSetting; gote: SideSetting } = { sente: HUMAN, gote: AI },
) {
    const play = {
        phase: "setup",
        busy: busyReason !== null,
        busyReason,
        isCustomStart: false,
        startSfen: "startpos",
        startMatch: vi.fn(),
        playerNames: { sente: "あなた", gote: "AI" },
        editTurn: "sente",
    } as unknown as PlayScreenConfig;
    render(
        <ShogiMatchProvider config={{ play }}>
            <MatchSettingsProvider
                sides={sides}
                onSidesChange={() => {}}
                timeSettings={{ sente: CLOCK, gote: CLOCK }}
                onTimeSettingsChange={() => {}}
                passRightsSettings={DEFAULT_PASS_RIGHTS_SETTINGS}
                onPassRightsSettingsChange={() => {}}
                settingsLocked={false}
                isDevMode={false}
                engineThreads={{ sente: 0, gote: 0 }}
                onEngineThreadsChange={() => {}}
                engineSearchLimits={{ sente: { kind: "clock" }, gote: { kind: "clock" } }}
                onEngineSearchLimitsChange={() => {}}
                senteNnueSelection={{ presetKey: null, nnueId: null }}
                onSenteNnueSelectionChange={() => {}}
                goteNnueSelection={{ presetKey: null, nnueId: null }}
                onGoteNnueSelectionChange={() => {}}
                nnueList={[]}
                presets={[]}
                internalEngineId="wasm"
                engineOptions={[
                    {
                        id: "wasm",
                        label: "内蔵エンジン",
                        kind: "internal",
                        createClient: () => {
                            throw new Error("テストではエンジンを作らない");
                        },
                    },
                ]}
                onOpenNnueManager={() => {}}
                onOpenDisplaySettings={() => {}}
                onOpenPassRightsSettings={() => {}}
            >
                <PlaySetupPanel renderAdvancedSettings={(button) => button} />
            </MatchSettingsProvider>
        </ShogiMatchProvider>,
    );
}

describe("PlaySetupPanel の開始ボタン", () => {
    it("押せるときは「対局開始」", () => {
        renderPanel(null);
        const button = screen.getByRole("button", { name: "対局開始" });
        expect(button).toHaveProperty("disabled", false);
        expect(button.getAttribute("aria-busy")).toBe("false");
        expect(screen.getByRole("status").textContent).toBe("");
    });

    it.each([
        ["starting", "AI を準備しています…"],
        ["resetting", "盤を並べ直しています…"],
        ["loading", "局面を読み込んでいます…"],
    ] as const)("押せない間は理由を出す（%s）", (reason, text) => {
        renderPanel(reason);
        const button = screen.getByRole("button", { name: text });
        expect(button).toHaveProperty("disabled", true);
        expect(button.getAttribute("aria-busy")).toBe("true");
        // 押せないボタンからフォーカスが外れても読み上げられるよう、ボタンの外の領域にも出す。
        expect(screen.getByRole("status").textContent).toBe(text);
    });

    it("人どうしの対局では AI と書かない", () => {
        renderPanel("starting", { sente: HUMAN, gote: HUMAN });
        expect(screen.getByRole("button", { name: "対局を準備しています…" })).toBeTruthy();
    });
});
