import type { NnueSelection, PresetWithStatus } from "@shogi/app-core";
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { MatchSettingsProvider } from "../contexts/MatchSettingsContext";
import type { ClockSettings } from "../hooks/useClockManager";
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

const RAMU_PRESET = {
    config: {
        presetKey: "ramu",
        displayName: "RAMU",
        description: "",
        url: "https://example.com/ramu",
        size: 119_000_000,
        sha256: "hash",
        license: "MIT",
        releasedAt: "2026-10-11",
    },
    status: "not-downloaded",
    localMetas: [],
} as unknown as PresetWithStatus;

function Harness({
    play,
    initialSides,
    initialGote,
}: {
    play: PlayScreenConfig;
    initialSides: { sente: SideSetting; gote: SideSetting };
    initialGote: NnueSelection;
}): ReactElement {
    const [sides, setSides] = useState(initialSides);
    const [time, setTime] = useState<ClockSettings>({ sente: CLOCK, gote: CLOCK });
    const [gote, setGote] = useState(initialGote);
    const [sente, setSente] = useState<NnueSelection>({ presetKey: null, nnueId: null });
    return (
        <ShogiMatchProvider config={{ play }}>
            <MatchSettingsProvider
                sides={sides}
                onSidesChange={setSides}
                timeSettings={time}
                onTimeSettingsChange={setTime}
                passRightsSettings={DEFAULT_PASS_RIGHTS_SETTINGS}
                onPassRightsSettingsChange={() => {}}
                settingsLocked={false}
                isDevMode={false}
                engineThreads={{ sente: 0, gote: 0 }}
                onEngineThreadsChange={() => {}}
                engineSearchLimits={{ sente: { kind: "clock" }, gote: { kind: "clock" } }}
                onEngineSearchLimitsChange={() => {}}
                senteNnueSelection={sente}
                onSenteNnueSelectionChange={setSente}
                goteNnueSelection={gote}
                onGoteNnueSelectionChange={setGote}
                nnueList={[]}
                presets={[RAMU_PRESET]}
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
        </ShogiMatchProvider>
    );
}

function renderPanel(
    busyReason: PlayScreenConfig["busyReason"],
    sides: { sente: SideSetting; gote: SideSetting } = { sente: HUMAN, gote: AI },
    {
        startMatch = vi.fn(async () => {}),
        gote = { presetKey: null, nnueId: null },
    }: { startMatch?: () => Promise<void>; gote?: NnueSelection } = {},
) {
    const play = {
        phase: "setup",
        busy: busyReason !== null,
        busyReason,
        isCustomStart: false,
        startSfen: "startpos",
        startMatch,
        playerNames: { sente: "あなた", gote: "AI" },
        editTurn: "sente",
    } as unknown as PlayScreenConfig;
    render(<Harness play={play} initialSides={sides} initialGote={gote} />);
}

const downloadNote = () =>
    [...document.querySelectorAll("p")].find((node) => /初回だけ/.test(node.textContent ?? ""));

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

    it("どの待ちの文言も見えないまま升に重ね、押す前から一番高い高さを取っておく", () => {
        renderPanel(null);
        const button = screen.getByRole("button", { name: "対局開始" });
        const hidden = [...button.querySelectorAll(".invisible")].map((node) => node.textContent);
        expect(hidden).toEqual([
            "対局を準備しています…",
            "AI を準備しています…",
            "盤を並べ直しています…",
            "局面を読み込んでいます…",
        ]);
    });

    it("待ちのアイコンは、動きを減らす設定では回さず明滅もさせない", () => {
        renderPanel("starting");
        const button = screen.getByRole("button", { name: "AI を準備しています…" });
        const icons = [...button.querySelectorAll(".rounded-full")];
        expect(icons.length).toBeGreaterThan(0);
        for (const icon of icons) {
            expect(icon.classList.contains("motion-safe:animate-spin")).toBe(true);
            expect(icon.classList.contains("animate-spin")).toBe(false);
            expect(icon.className).not.toMatch(/animate-pulse/);
        }
    });

    it("人どうしの対局では AI と書かない", () => {
        renderPanel("starting", { sente: HUMAN, gote: HUMAN });
        expect(screen.getByRole("button", { name: "対局を準備しています…" })).toBeTruthy();
    });

    describe("「ダウンロードせずに簡易 AI と指す」の注記", () => {
        const RAMU: NnueSelection = { presetKey: "ramu", nnueId: null };

        it("始めるのを待つ間は、消えずに高さを空けたままにする", async () => {
            let settle: () => void = () => {};
            const startMatch = vi.fn(
                () =>
                    new Promise<void>((resolve) => {
                        settle = resolve;
                    }),
            );
            renderPanel(null, undefined, { startMatch, gote: RAMU });
            expect(downloadNote()?.getAttribute("aria-hidden")).toBeNull();
            fireEvent.click(
                screen.getByRole("button", { name: "ダウンロードせずに簡易 AI と指す" }),
            );
            await act(async () => {});
            expect(startMatch).toHaveBeenCalledOnce();
            expect(downloadNote()?.getAttribute("aria-hidden")).toBe("true");
            expect(downloadNote()?.className).toContain("invisible");

            await act(async () => settle());
            expect(downloadNote()).toBeUndefined();
        });

        it("始められずにすぐ終わったときも、空けた高さを残さない", async () => {
            const startMatch = vi.fn(async () => {});
            renderPanel(null, undefined, { startMatch, gote: RAMU });
            fireEvent.click(
                screen.getByRole("button", { name: "ダウンロードせずに簡易 AI と指す" }),
            );
            await act(async () => {});
            expect(startMatch).toHaveBeenCalledOnce();
            expect(downloadNote()).toBeUndefined();
        });
    });
});
