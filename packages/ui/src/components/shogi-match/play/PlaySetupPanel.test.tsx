import {
    createInitialPositionState,
    type NnueSelection,
    type Player,
    type PresetWithStatus,
} from "@shogi/app-core";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactElement } from "react";
import { useState } from "react";
import { flushSync } from "react-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "../../dialog";
import { MatchSettingsProvider } from "../contexts/MatchSettingsContext";
import type { ClockSettings } from "../hooks/useClockManager";
import { type PlayScreenConfig, ShogiMatchProvider } from "../ShogiMatchContext";
import type { EngineSearchLimit, EngineSearchLimits, SideSetting } from "../types";
import { DEFAULT_DISPLAY_SETTINGS, DEFAULT_PASS_RIGHTS_SETTINGS } from "../types";
import { PlaySetupPanel } from "./PlaySetupPanel";

const matchState = vi.hoisted(() => ({ position: null as unknown, message: null as unknown }));
vi.mock("../contexts/MatchStateContext", () => ({
    useMatchState: () => ({
        displaySettings: DEFAULT_DISPLAY_SETTINGS,
        ...matchState,
    }),
}));
beforeEach(() => {
    localStorage.clear();
    matchState.position = createInitialPositionState();
    matchState.message = null;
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

const COCO_PRESET = {
    ...RAMU_PRESET,
    config: { ...RAMU_PRESET.config, presetKey: "coco", displayName: "COCO", size: 40_000_000 },
} as PresetWithStatus;

function Harness({
    play,
    initialSides,
    initialGote,
    limit = { kind: "clock" },
    presets = [RAMU_PRESET],
    senteClock = CLOCK,
    aiClock = CLOCK,
    onStarted,
}: {
    play: PlayScreenConfig;
    initialSides: { sente: SideSetting; gote: SideSetting };
    initialGote: NnueSelection;
    limit?: EngineSearchLimit;
    presets?: PresetWithStatus[];
    senteClock?: ClockSettings[Player];
    aiClock?: ClockSettings[Player];
    onStarted?: (settings: StartSettings) => void;
}): ReactElement {
    const [limits, setLimits] = useState<EngineSearchLimits>({
        sente: { kind: "clock" },
        gote: limit,
    });
    const [sides, setSides] = useState(initialSides);
    const [time, setTime] = useState<ClockSettings>({ sente: senteClock, gote: aiClock });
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
                passRightsLocked={false}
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
            >
                <PlaySetupPanel
                    renderAdvancedSettings={({
                        trigger,
                        open,
                        onOpenChange,
                        startButton,
                        startNote,
                    }) => (
                        <Dialog open={open} onOpenChange={onOpenChange}>
                            <DialogTrigger asChild>{trigger}</DialogTrigger>
                            <DialogContent>
                                <DialogTitle>詳細設定</DialogTitle>
                                {startNote}
                                {startButton}
                            </DialogContent>
                        </Dialog>
                    )}
                />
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
        senteClock,
        aiClock,
        onStarted,
        play: playOverrides,
    }: {
        play?: Partial<PlayScreenConfig>;
        startMatch?: () => Promise<void>;
        gote?: NnueSelection;
        limit?: EngineSearchLimit;
        senteClock?: ClockSettings[Player];
        aiClock?: ClockSettings[Player];
        onStarted?: (settings: StartSettings) => void;
    } = {},
) {
    const playFor = (reason: PlayScreenConfig["busyReason"]) =>
        ({
            phase: "setup",
            busy: reason !== null,
            busyReason: reason,
            isCustomStart: false,
            startSfen: "startpos",
            startMatch,
            playerNames: { sente: "あなた", gote: "AI" },
            editTurn: "sente",
            ...playOverrides,
        }) as unknown as PlayScreenConfig;
    const ui = (reason: PlayScreenConfig["busyReason"]) => (
        <Harness
            play={playFor(reason)}
            initialSides={sides}
            initialGote={gote}
            limit={limit}
            senteClock={senteClock}
            aiClock={aiClock}
            onStarted={onStarted}
        />
    );
    const view = render(ui(busyReason));
    return { rerender: (reason: PlayScreenConfig["busyReason"]) => view.rerender(ui(reason)) };
}

const downloadNote = () =>
    [...document.querySelectorAll("p")].find((node) => /初回に/.test(node.textContent ?? ""));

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

    it("対局できない局面では、理由を添えて、押すと平手に戻してから始める", async () => {
        const position = createInitialPositionState();
        position.board["5i"] = null;
        matchState.position = position;
        const startMatch = vi.fn(async () => {});
        const resetToStartpos = vi.fn();
        const { rerender } = renderPanel(null, undefined, {
            startMatch,
            play: { resetToStartpos },
        });
        const button = screen.getByRole<HTMLButtonElement>("button", { name: "平手に戻して開始" });
        expect(button.disabled).toBe(false);
        expect(
            document.getElementById(button.getAttribute("aria-describedby") ?? "")?.textContent,
        ).toBe("先手の玉がないので対局はできません");

        resetToStartpos.mockImplementation(() => rerender("loading"));
        fireEvent.click(button);
        await act(async () => {});
        expect(resetToStartpos).toHaveBeenCalledOnce();
        expect(startMatch).not.toHaveBeenCalled();

        matchState.position = createInitialPositionState();
        rerender(null);
        await act(async () => {});
        expect(startMatch).toHaveBeenCalledOnce();
    });

    const INCREMENT_ONLY = { ...CLOCK, byoyomiMs: 0, incrementMs: 5_000 };
    const ZERO = { ...CLOCK, byoyomiMs: 0 };
    it.each([
        ["人 対 AI、加算だけ", { sente: HUMAN, gote: AI }, INCREMENT_ONLY],
        ["人 対 AI、全部 0", { sente: HUMAN, gote: AI }, ZERO],
        ["人 対 人、加算だけ", { sente: HUMAN, gote: HUMAN }, INCREMENT_ONLY],
        ["人 対 人、全部 0", { sente: HUMAN, gote: HUMAN }, ZERO],
        ["AI 対 AI、加算だけ", { sente: AI, gote: AI }, INCREMENT_ONLY],
        ["AI 対 AI、全部 0", { sente: AI, gote: AI }, ZERO],
    ])("前に保存した時間がどんな組でも始められる（%s）", async (_, sides, clock) => {
        const startMatch = vi.fn(async () => {});
        renderPanel(null, sides, { senteClock: clock, aiClock: clock, startMatch });
        fireEvent.click(screen.getByRole("button", { name: "対局開始" }));
        await act(async () => {});
        expect(startMatch).toHaveBeenCalledOnce();
    });

    it("自分の時間が全部 0 なら「無制限」を選んで見せ、加算だけなら何の秒かを書く", () => {
        renderPanel(null, undefined, { senteClock: ZERO });
        expect(screen.getByRole("button", { name: "無制限" }).getAttribute("aria-pressed")).toBe(
            "true",
        );
        cleanup();
        renderPanel(null, undefined, { senteClock: INCREMENT_ONLY });
        expect(
            screen.getByRole("button", { name: "1手ごと +5秒" }).getAttribute("aria-pressed"),
        ).toBe("true");
    });

    it("AI を用意できなかった知らせには、簡易 AI にして始める操作を添える", async () => {
        matchState.message = {
            type: "error",
            text: "AI の一覧を取得できませんでした",
            aiUnavailable: true,
        };
        const onStarted = vi.fn();
        renderPanel(null, undefined, { gote: { presetKey: "ramu", nnueId: null }, onStarted });
        const button = screen.getByRole("button", { name: "簡易 AI にして始める" });
        // ブラウザは、捕捉の処理と泡立ちの処理の間に描き直しを済ませる。
        button.closest("section")?.addEventListener("click", () => flushSync(() => {}), true);
        fireEvent.click(button);
        await act(async () => {});
        expect(onStarted).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ selection: { presetKey: null, nnueId: null } }),
        );
    });

    it("すでに簡易 AI なら、簡易 AI に替える操作は出さない", () => {
        matchState.message = { type: "error", text: "用意できません", aiUnavailable: true };
        renderPanel(null);
        expect(screen.getByText("用意できません")).toBeTruthy();
        expect(screen.queryByRole("button", { name: "簡易 AI にして始める" })).toBeNull();
    });

    it("前の知らせが消えた後の準備の間は、「準備をやめる」に空の知らせを重ねない", () => {
        matchState.message = {
            type: "warning",
            text: "対局の準備をやめました",
            aiUnavailable: true,
        };
        const { rerender } = renderPanel(null);
        fireEvent.click(screen.getByRole("button", { name: "対局開始" }));
        matchState.message = null;
        rerender("starting");
        const overlay = screen.getByRole("button", { name: "準備をやめる" }).parentElement;
        expect(overlay?.nextElementSibling).toBeNull();
    });

    it.each([
        [{ kind: "clock" }, "1手30秒"],
        [{ kind: "nodes", nodes: 50_000 }, "5万局面"],
    ] as const)("AI の時間と読む量の指定は、打ちかけの間、いまの設定 %o を書く", (limit, text) => {
        renderPanel(null, undefined, { limit });
        const select = screen.getByRole("combobox", { name: "AI の考慮時間" });
        for (const value of ["custom", "custom-depth"]) {
            fireEvent.change(select, { target: { value } });
            const dialog = within(screen.getByRole("dialog"));
            fireEvent.change(dialog.getAllByRole("textbox")[0], { target: { value: "" } });
            expect(dialog.getByRole("alert").textContent).toContain(
                `このまま閉じると${text}で始めます`,
            );
            fireEvent.click(dialog.getByRole("button", { name: "キャンセル" }));
        }
    });

    it("始める準備の間だけ、準備をやめられる", () => {
        const cancelStart = vi.fn();
        const { rerender } = renderPanel("starting", undefined, { play: { cancelStart } });
        fireEvent.click(screen.getByRole("button", { name: "準備をやめる" }));
        expect(cancelStart).toHaveBeenCalledOnce();
        rerender("loading");
        expect(screen.queryByRole("button", { name: "準備をやめる" })).toBeNull();
    });

    it("札に収まらない長い時間は「指定」と書き、読み上げに時間を添える", () => {
        const long = { mainMs: 1440 * 60_000, byoyomiMs: 0, incrementMs: 0, enabled: true };
        renderPanel(null, undefined, { senteClock: long });
        const button = screen.getByRole("button", { name: /^指定: 1,?440分 切れ負け$/ });
        expect(button.textContent).toBe("指定");
        expect(button.getAttribute("aria-pressed")).toBe("true");
    });

    describe("詳細設定の「対局開始」", () => {
        const openAdvanced = () => {
            fireEvent.click(screen.getByRole("button", { name: "詳細設定" }));
            return within(screen.getByRole("dialog"));
        };

        it("詳細設定を閉じて、設定の画面と同じ処理で始める", async () => {
            const startMatch = vi.fn(async () => {});
            renderPanel(null, undefined, { startMatch });
            fireEvent.click(openAdvanced().getByRole("button", { name: "対局開始" }));
            await act(async () => {});
            expect(startMatch).toHaveBeenCalledOnce();
            expect(screen.queryByRole("dialog")).toBeNull();
        });

        it("振り駒なら、先後を引いてから 1 回だけ始める", async () => {
            const startMatch = vi.fn(async () => {});
            const onStarted = vi.fn();
            renderPanel(null, undefined, { startMatch, onStarted });
            fireEvent.click(screen.getByRole("button", { name: "振り駒" }));
            const start = openAdvanced().getByRole("button", { name: "対局開始" });
            const random = vi.spyOn(Math, "random").mockReturnValue(0.9);
            try {
                fireEvent.click(start);
            } finally {
                random.mockRestore();
            }
            await act(async () => {});
            expect(startMatch).toHaveBeenCalledOnce();
            expect(onStarted).toHaveBeenCalledExactlyOnceWith(
                expect.objectContaining({ side: "sente" }),
            );
        });

        it("準備中は、押せない「準備中」にする", () => {
            renderPanel("starting");
            const start = openAdvanced().getByRole<HTMLButtonElement>("button", {
                name: "準備中…",
            });
            expect(start.disabled).toBe(true);
        });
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

        it("押すと簡易 AI に替えて始め、相手が替わった注記は残さない", async () => {
            const startMatch = vi.fn(async () => {});
            renderPanel(null, undefined, { startMatch, gote: RAMU });
            expect(downloadNote()?.textContent).toContain("113 MB");
            fireEvent.click(
                screen.getByRole("button", { name: "ダウンロードせずに簡易 AI と指す" }),
            );
            await act(async () => {});
            expect(startMatch).toHaveBeenCalledOnce();
            expect(downloadNote()).toBeUndefined();
        });

        it("AI 対 AI でも大きさを書き、同じ AI は 1 つに数え、違う AI は合わせて書く", () => {
            const props = {
                play: { phase: "setup", playerNames: {} } as unknown as PlayScreenConfig,
                initialSides: { sente: AI, gote: AI },
                presets: [RAMU_PRESET, COCO_PRESET],
            };
            render(<Harness {...props} initialGote={RAMU} />);
            const select = (id: string) => document.getElementById(id) as HTMLSelectElement;
            fireEvent.change(select("play-setup-ai-sente"), { target: { value: "preset:ramu" } });
            expect(downloadNote()?.textContent).toBe(
                "RAMU は初回に 113 MB をダウンロードします。 ",
            );
            fireEvent.change(select("play-setup-ai-sente"), { target: { value: "preset:coco" } });
            expect(downloadNote()?.textContent).toMatch(
                /^COCO と RAMU は初回に合わせて 1\d\d MB をダウンロードします。/,
            );
            expect(
                screen.queryByRole("button", { name: "ダウンロードせずに簡易 AI と指す" }),
            ).toBeNull();
            fireEvent.change(select("play-setup-ai-sente"), { target: { value: "material" } });
            fireEvent.change(select("play-setup-ai-gote"), { target: { value: "material" } });
            expect(downloadNote()).toBeUndefined();
        });
    });

    it("対局の組み合わせを替えて戻しても、振り駒を選んだまま", () => {
        renderPanel(null);
        const random = () => screen.getByRole("button", { name: "振り駒" });
        fireEvent.click(random());
        fireEvent.click(screen.getByRole("button", { name: "人 対 人" }));
        fireEvent.click(screen.getByRole("button", { name: "自分 対 AI" }));
        expect(random().getAttribute("aria-pressed")).toBe("true");
        fireEvent.click(screen.getByRole("button", { name: "☗ 先手" }));
        expect(random().getAttribute("aria-pressed")).toBe("false");
    });

    it("知らせは、次に欄の中を操作するまで出す", () => {
        matchState.message = { type: "error", text: "エンジンを起動できませんでした" };
        renderPanel(null);
        expect(screen.getByRole("alert").textContent).toBe("エンジンを起動できませんでした");
        fireEvent.click(screen.getByRole("button", { name: "☖ 後手" }));
        expect(screen.queryByRole("alert")).toBeNull();
    });
});
