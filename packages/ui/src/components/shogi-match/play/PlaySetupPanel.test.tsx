import {
    createInitialPositionState,
    type NnueSelection,
    type Player,
    type PresetWithStatus,
} from "@shogi/app-core";
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MatchSettingsProvider } from "../contexts/MatchSettingsContext";
import type { ClockSettings } from "../hooks/useClockManager";
import { type PlayScreenConfig, ShogiMatchProvider } from "../ShogiMatchContext";
import type { EngineSearchLimit, EngineSearchLimits, SideSetting } from "../types";
import { DEFAULT_DISPLAY_SETTINGS, DEFAULT_PASS_RIGHTS_SETTINGS } from "../types";
import { PlaySetupPanel } from "./PlaySetupPanel";

const matchState = vi.hoisted(() => ({ position: null as unknown }));
vi.mock("../contexts/MatchStateContext", () => ({
    useMatchState: () => ({
        displaySettings: DEFAULT_DISPLAY_SETTINGS,
        message: null,
        ...matchState,
    }),
}));
beforeEach(() => {
    matchState.position = createInitialPositionState();
});

const HUMAN: SideSetting = { role: "human" };
const AI: SideSetting = { role: "engine", engineId: "wasm" };
const CLOCK = { mainMs: 0, byoyomiMs: 30_000, incrementMs: 0, enabled: true };

type StartSettings = {
    side: Player;
    clock: ClockSettings[Player];
    limit: EngineSearchLimit;
    selection: NnueSelection;
};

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
    limit = { kind: "clock" },
    presets = [RAMU_PRESET],
    aiClock = CLOCK,
    onStarted,
}: {
    play: PlayScreenConfig;
    initialSides: { sente: SideSetting; gote: SideSetting };
    initialGote: NnueSelection;
    limit?: EngineSearchLimit;
    presets?: PresetWithStatus[];
    aiClock?: ClockSettings[Player];
    onStarted?: (settings: StartSettings) => void;
}): ReactElement {
    const [limits, setLimits] = useState<EngineSearchLimits>({
        sente: { kind: "clock" },
        gote: limit,
    });
    const [sides, setSides] = useState(initialSides);
    const [time, setTime] = useState<ClockSettings>({ sente: CLOCK, gote: aiClock });
    const [gote, setGote] = useState(initialGote);
    const [sente, setSente] = useState<NnueSelection>({ presetKey: null, nnueId: null });
    return (
        <ShogiMatchProvider
            config={{
                play: {
                    ...play,
                    startMatch: async () => {
                        const side = sides.sente.role === "engine" ? "sente" : "gote";
                        onStarted?.({
                            side,
                            clock: time[side],
                            limit: limits[side],
                            selection: side === "sente" ? sente : gote,
                        });
                        await play.startMatch();
                    },
                },
            }}
        >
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
                engineSearchLimits={limits}
                onEngineSearchLimitsChange={setLimits}
                senteNnueSelection={sente}
                onSenteNnueSelectionChange={setSente}
                goteNnueSelection={gote}
                onGoteNnueSelectionChange={setGote}
                nnueList={[]}
                presets={presets}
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
        limit,
        aiClock,
        onStarted,
        play: playOverrides,
    }: {
        play?: Partial<PlayScreenConfig>;
        startMatch?: () => Promise<void>;
        gote?: NnueSelection;
        limit?: EngineSearchLimit;
        aiClock?: ClockSettings[Player];
        onStarted?: (settings: StartSettings) => void;
    } = {},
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
        ...playOverrides,
    } as unknown as PlayScreenConfig;
    render(
        <Harness
            play={play}
            initialSides={sides}
            initialGote={gote}
            limit={limit}
            aiClock={aiClock}
            onStarted={onStarted}
        />,
    );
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

    it("対局できない局面では押せず、名前は変えずに理由を中に出す", () => {
        const position = createInitialPositionState();
        position.board["5i"] = null;
        matchState.position = position;
        renderPanel(null);
        const button = screen.getByRole<HTMLButtonElement>("button", { name: "対局開始" });
        expect(button.disabled).toBe(true);
        const reason = document.getElementById(button.getAttribute("aria-describedby") ?? "");
        expect(reason?.textContent).toBe("先手の玉がないので対局はできません");
        expect(button.contains(reason)).toBe(true);
    });

    it("指定の局面のときだけ、選択欄の隣から編集を開き直せる", () => {
        const openPositionEditor = vi.fn();
        renderPanel(null, undefined, {
            play: {
                isCustomStart: true,
                startSfen: "4k4/9/9/9/9/9/9/9/4K4 b - 1",
                openPositionEditor,
            },
        });
        fireEvent.click(screen.getByRole("button", { name: "局面を直す" }));
        expect(openPositionEditor).toHaveBeenCalledOnce();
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

        it("一覧が届くまで選択欄は盤と同じ仮の名前を出し、別の AI を表示しない", () => {
            const play = {
                phase: "setup",
                playerNames: { sente: "あなた", gote: "読み込み中…" },
            } as PlayScreenConfig;
            const props = { play, initialSides: { sente: HUMAN, gote: AI }, initialGote: RAMU };
            const view = render(<Harness {...props} presets={[]} />);
            const select = document.querySelector<HTMLSelectElement>("#play-setup-opponent");
            expect(select?.value).toBe("preset:ramu");
            expect(select?.selectedOptions[0].textContent).toBe("読み込み中…");
            expect(select?.selectedOptions[0].disabled).toBe(true);
            view.rerender(<Harness {...props} />);
            expect(select?.selectedOptions[0].textContent).toContain("RAMU");
            expect(select?.selectedOptions[0].disabled).toBe(false);
        });

        const standardClock = { ...CLOCK, byoyomiMs: 10_000 };
        const customClock = { ...CLOCK, mainMs: 240_000, byoyomiMs: 7_000, incrementMs: 2_000 };
        for (const { choice, coin, side } of [
            { choice: "先手", coin: null, side: "gote" },
            { choice: "振り駒 (先手)", coin: 0.1, side: "gote" },
            { choice: "振り駒 (後手)", coin: 0.9, side: "sente" },
        ] as const) {
            it.each([
                { label: "1 手 10 秒", clock: standardClock, limit: { kind: "clock" } },
                { label: "指定の時間", clock: customClock, limit: { kind: "clock" } },
                { label: "ノード数", clock: customClock, limit: { kind: "nodes", nodes: 50000 } },
                { label: "深さ", clock: customClock, limit: { kind: "depth", depth: 8 } },
            ] as const)(
                `簡易 AI（${choice}）は $label と考慮時間を変えずに始める`,
                async ({ clock, limit }) => {
                    const onStarted = vi.fn();
                    const startMatch = vi.fn(async () => {});
                    renderPanel(null, undefined, {
                        startMatch,
                        gote: RAMU,
                        aiClock: clock,
                        limit,
                        onStarted,
                    });
                    if (coin !== null) fireEvent.click(screen.getByText("振り駒"));
                    const button = screen.getByRole("button", {
                        name: "ダウンロードせずに簡易 AI と指す",
                    });
                    const random =
                        coin === null ? null : vi.spyOn(Math, "random").mockReturnValue(coin);
                    try {
                        fireEvent.click(button);
                    } finally {
                        random?.mockRestore();
                    }
                    await act(async () => {});
                    expect(startMatch).toHaveBeenCalledOnce();
                    expect(onStarted).toHaveBeenCalledExactlyOnceWith({
                        side,
                        clock,
                        limit,
                        selection: { presetKey: null, nnueId: null },
                    });
                },
            );
        }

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
