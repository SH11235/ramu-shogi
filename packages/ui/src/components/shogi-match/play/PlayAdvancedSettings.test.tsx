import { act, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactElement } from "react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { MatchSettingsProvider } from "../contexts/MatchSettingsContext";
import type { ClockSettings } from "../hooks/useClockManager";
import { type PlayScreenConfig, ShogiMatchProvider } from "../ShogiMatchContext";
import type { EngineSearchLimits, SideSetting } from "../types";
import { DEFAULT_DISPLAY_SETTINGS, DEFAULT_PASS_RIGHTS_SETTINGS } from "../types";
import { SEARCH_NODES_MAX } from "../utils/searchLimits";
import { PlayAdvancedSettings } from "./PlayAdvancedSettings";

vi.mock("../contexts/MatchStateContext", () => ({
    useMatchState: () => ({ displaySettings: DEFAULT_DISPLAY_SETTINGS }),
}));

const HUMAN: SideSetting = { role: "human" };
const AI: SideSetting = { role: "engine", engineId: "wasm" };
const UNLIMITED = { mainMs: 0, byoyomiMs: 10_000, incrementMs: 0, enabled: false };
const AI_3S = { mainMs: 0, byoyomiMs: 3_000, incrementMs: 0, enabled: true };

type SettingsSnapshot = {
    time: ClockSettings;
    limits: EngineSearchLimits;
    setLimits: (next: EngineSearchLimits) => void;
};

function Harness({
    snapshot,
    play,
    sides,
    locked,
    onOpenAbout,
}: {
    snapshot: SettingsSnapshot;
    play: PlayScreenConfig;
    sides: { sente: SideSetting; gote: SideSetting };
    locked: boolean;
    onOpenAbout: () => void;
}): ReactElement {
    const [time, setTime] = useState(snapshot.time);
    snapshot.time = time;
    const [current, setLimits] = useState(snapshot.limits);
    snapshot.limits = current;
    snapshot.setLimits = setLimits;
    const [passRights, setPassRights] = useState(DEFAULT_PASS_RIGHTS_SETTINGS);
    return (
        <ShogiMatchProvider config={{ play }}>
            <MatchSettingsProvider
                sides={sides}
                onSidesChange={() => {}}
                timeSettings={time}
                onTimeSettingsChange={setTime}
                passRightsSettings={passRights}
                onPassRightsSettingsChange={setPassRights}
                settingsLocked={locked}
                passRightsLocked={locked}
                isDevMode={false}
                engineThreads={{ sente: 0, gote: 0 }}
                onEngineThreadsChange={() => {}}
                engineSearchLimits={current}
                onEngineSearchLimitsChange={setLimits}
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
            >
                <PlayAdvancedSettings
                    onDisplaySettingsChange={() => {}}
                    onOpenAbout={onOpenAbout}
                />
            </MatchSettingsProvider>
        </ShogiMatchProvider>
    );
}

/**
 * 設定を持つだけの親。いまの読む量を `snapshot.limits` で読み、`snapshot.setLimits` で
 * 詳細設定の外（設定の欄・別のタブ）からの書き換えを再現する。
 */
function renderSettings({
    sides,
    time = { sente: UNLIMITED, gote: AI_3S },
    limits = { sente: { kind: "clock" }, gote: { kind: "clock" } },
    locked = false,
    busy = false,
    onOpenAbout = () => {},
}: {
    sides: { sente: SideSetting; gote: SideSetting };
    time?: ClockSettings;
    limits?: EngineSearchLimits;
    locked?: boolean;
    busy?: boolean;
    onOpenAbout?: () => void;
}) {
    const snapshot: SettingsSnapshot = { time, limits, setLimits: () => {} };
    const play = { busy, hintMultiPv: 1, setHintMultiPv: () => {} } as unknown as PlayScreenConfig;
    render(
        <Harness
            snapshot={snapshot}
            play={play}
            sides={sides}
            locked={locked}
            onOpenAbout={onOpenAbout}
        />,
    );
    return snapshot;
}

const readingSelects = () => screen.queryAllByRole("combobox", { name: "読み方" });

describe("PlayAdvancedSettings（読む量）", () => {
    it("読み方は AI の側にだけ出し、ノード数にすると秒の欄の代わりに数の欄を出す", () => {
        const snapshot = renderSettings({ sides: { sente: HUMAN, gote: AI } });
        expect(readingSelects()).toHaveLength(1);
        expect(screen.getAllByRole("spinbutton", { name: /持ち時間/ })).toHaveLength(4);

        fireEvent.change(readingSelects()[0], { target: { value: "nodes" } });
        expect(snapshot.limits.gote).toEqual({ kind: "nodes", nodes: 1_000_000 });
        expect(snapshot.limits.sente).toEqual({ kind: "clock" });
        expect(screen.getAllByRole("spinbutton", { name: /持ち時間/ })).toHaveLength(2);
        expect(screen.getByRole("textbox", { name: /ノード数/ })).toHaveProperty(
            "value",
            "1000000",
        );
    });

    it("全角数字・桁区切りを受け、範囲外は保存せずに理由を出す", () => {
        const snapshot = renderSettings({
            sides: { sente: AI, gote: AI },
            limits: { sente: { kind: "nodes", nodes: 50_000 }, gote: { kind: "clock" } },
        });
        const input = screen.getByRole("textbox", { name: /ノード数/ });
        fireEvent.change(input, { target: { value: "２００，０００" } });
        expect(snapshot.limits.sente).toEqual({ kind: "nodes", nodes: 200_000 });
        expect(screen.getByText("毎手 20万局面まで読む（時計は使わない）")).toBeTruthy();

        fireEvent.change(input, { target: { value: "0" } });
        expect(input.getAttribute("aria-invalid")).toBe("true");
        expect(screen.getByText("1 以上の整数で入れてください。20万局面で始めます")).toBeTruthy();
        fireEvent.change(input, { target: { value: String(SEARCH_NODES_MAX + 1) } });
        expect(
            screen.getByText(
                `${SEARCH_NODES_MAX.toLocaleString()} 以下にしてください。20万局面で始めます`,
            ),
        ).toBeTruthy();
        expect(snapshot.limits.sente).toEqual({ kind: "nodes", nodes: 200_000 });
        fireEvent.blur(input);
        expect(input).toHaveProperty("value", "200000");
        expect(input.getAttribute("aria-invalid")).toBe("false");
    });

    it("打っている途中に外から読む量が変わったら、下書きを捨てて新しい値を見せる", () => {
        const snapshot = renderSettings({
            sides: { sente: AI, gote: AI },
            limits: { sente: { kind: "nodes", nodes: 50_000 }, gote: { kind: "clock" } },
        });
        const input = screen.getByRole("textbox", { name: /ノード数/ });
        fireEvent.change(input, { target: { value: "0" } });
        act(() =>
            snapshot.setLimits({ ...snapshot.limits, sente: { kind: "nodes", nodes: 300_000 } }),
        );
        expect(input).toHaveProperty("value", "300000");
        expect(input.getAttribute("aria-invalid")).toBe("false");
        act(() =>
            snapshot.setLimits({ ...snapshot.limits, sente: { kind: "nodes", nodes: 50_000 } }),
        );
        expect(input).toHaveProperty("value", "50000");
    });

    it("ノード数と深さを行き来しても、前の種類の下書きを持ち越さない", () => {
        const snapshot = renderSettings({
            sides: { sente: AI, gote: AI },
            limits: { sente: { kind: "nodes", nodes: 50_000 }, gote: { kind: "clock" } },
        });
        fireEvent.change(screen.getByRole("textbox", { name: /ノード数/ }), {
            target: { value: "abc" },
        });
        const [senteSelect] = readingSelects();
        fireEvent.change(senteSelect, { target: { value: "depth" } });
        expect(screen.getByRole("textbox", { name: /深さ/ })).toHaveProperty("value", "12");
        fireEvent.change(senteSelect, { target: { value: "nodes" } });
        expect(snapshot.limits.sente).toEqual({ kind: "nodes", nodes: 1_000_000 });
        expect(screen.getByRole("textbox", { name: /ノード数/ })).toHaveProperty(
            "value",
            "1000000",
        );
    });

    it("深さ・時計どおりに切り替えられ、時計どおりに戻すと秒の欄が戻る", () => {
        const snapshot = renderSettings({ sides: { sente: AI, gote: AI } });
        const [senteSelect] = readingSelects();
        fireEvent.change(senteSelect, { target: { value: "depth" } });
        expect(snapshot.limits.sente).toEqual({ kind: "depth", depth: 12 });
        fireEvent.change(screen.getByRole("textbox", { name: /深さ/ }), {
            target: { value: "61" },
        });
        expect(snapshot.limits.sente).toEqual({ kind: "depth", depth: 12 });

        fireEvent.change(senteSelect, { target: { value: "clock" } });
        expect(snapshot.limits.sente).toEqual({ kind: "clock" });
        expect(screen.getAllByRole("spinbutton", { name: /持ち時間/ })).toHaveLength(4);
    });

    it.each([
        ["対局中", { locked: true }],
        ["対局の準備中", { busy: true }],
    ])("%sは読み方も数も変えさせない", (_, state) => {
        renderSettings({
            sides: { sente: AI, gote: HUMAN },
            limits: { sente: { kind: "depth", depth: 8 }, gote: { kind: "clock" } },
            ...state,
        });
        expect(readingSelects()[0]).toHaveProperty("disabled", true);
        expect(screen.getByRole("textbox", { name: /深さ/ })).toHaveProperty("disabled", true);
    });
});

describe("PlayAdvancedSettings（持ち時間）", () => {
    const [minutes, seconds] = ["持ち時間（分）", "持ち時間（秒）"].map(
        (name) => () => screen.getAllByRole("spinbutton", { name })[0],
    );
    const clock = { ...UNLIMITED, enabled: true };

    it("分と秒に分けて出し、片方だけを変えてももう片方が残る", () => {
        const snapshot = renderSettings({
            sides: { sente: HUMAN, gote: AI },
            time: { sente: { ...clock, mainMs: 90_000 }, gote: AI_3S },
        });
        expect(minutes()).toHaveProperty("value", "1");
        expect(seconds()).toHaveProperty("value", "30");

        fireEvent.change(minutes(), { target: { value: "15" } });
        expect(snapshot.time.sente.mainMs).toBe(930_000);
        fireEvent.change(seconds(), { target: { value: "5" } });
        expect(snapshot.time.sente.mainMs).toBe(905_000);
        expect(snapshot.time.gote).toEqual(AI_3S);
    });

    it("秒は 59 まで、全体は 1 日までにとどめる", () => {
        const snapshot = renderSettings({
            sides: { sente: HUMAN, gote: AI },
            time: { sente: { ...clock, mainMs: 90_000 }, gote: AI_3S },
        });
        fireEvent.change(seconds(), { target: { value: "75" } });
        expect(snapshot.time.sente.mainMs).toBe(119_000);
        fireEvent.change(minutes(), { target: { value: "9999" } });
        expect(snapshot.time.sente.mainMs).toBe(86_400_000);
    });

    const field = (name: string, index: number) =>
        screen.getAllByRole<HTMLInputElement>("spinbutton", { name })[index];

    it("AI の時間は、空や全部 0 の間は保存せず、欄の組を離れたら保存してある時間に戻す", () => {
        const snapshot = renderSettings({ sides: { sente: HUMAN, gote: AI } });
        const byoyomi = field("秒読み", 1);
        fireEvent.change(byoyomi, { target: { value: "" } });
        expect(byoyomi.value).toBe("");
        expect(byoyomi.getAttribute("aria-invalid")).toBe("true");
        expect(screen.getByText("数を入れてください。1手3秒で始めます")).toBeTruthy();
        fireEvent.change(byoyomi, { target: { value: "0" } });
        expect(screen.getByText("0 秒では指せません。1手3秒で始めます")).toBeTruthy();
        expect(snapshot.time.gote).toEqual(AI_3S);

        // 先に秒読みを 0 にしてから持ち時間を入れる順でも、切れ負けにできる。
        const goteMinutes = field("持ち時間（分）", 1);
        fireEvent.blur(byoyomi, { relatedTarget: goteMinutes });
        expect(byoyomi.value).toBe("0");
        fireEvent.change(goteMinutes, { target: { value: "5" } });
        expect(snapshot.time.gote).toEqual({ ...AI_3S, mainMs: 300_000, byoyomiMs: 0 });

        fireEvent.change(goteMinutes, { target: { value: "0" } });
        fireEvent.blur(goteMinutes);
        expect(goteMinutes.value).toBe("5");
        expect(snapshot.time.gote.mainMs).toBe(300_000);
    });

    it("保存してある AI の時間が全部 0 なら、欄にも実際に使う時間を見せる", () => {
        const zero = { ...AI_3S, byoyomiMs: 0 };
        const snapshot = renderSettings({
            sides: { sente: HUMAN, gote: AI },
            time: { sente: clock, gote: zero },
        });
        expect(field("秒読み", 1).value).toBe("3");
        expect(snapshot.time.gote).toEqual(zero);
    });

    it("加算だけにすると、最初の時間を言葉で示し、入れた 0 分は 0 分のまま残す", () => {
        const snapshot = renderSettings({
            sides: { sente: HUMAN, gote: AI },
            time: { sente: clock, gote: AI_3S },
        });
        fireEvent.change(field("1手ごとに +", 0), { target: { value: "5" } });
        expect(snapshot.time.sente).toEqual({ ...clock, byoyomiMs: 0, incrementMs: 5_000 });
        expect(minutes()).toHaveProperty("value", "0");
        expect(screen.getByText("最初は 5 秒で、指すたびに 5 秒増えます")).toBeTruthy();
    });

    it("人の時間を全部 0 にすると無制限になり、入れ直すとよく使う時間が入る", () => {
        const snapshot = renderSettings({
            sides: { sente: HUMAN, gote: AI },
            time: { sente: { ...clock, byoyomiMs: 10_000 }, gote: AI_3S },
        });
        const timed = screen.getByRole<HTMLInputElement>("checkbox", { name: "時間制限あり" });
        expect(timed.checked).toBe(true);
        fireEvent.change(field("秒読み", 0), { target: { value: "0" } });
        expect(timed.checked).toBe(false);
        expect(screen.getByText("すべて 0 なので、時間は無制限になります")).toBeTruthy();
        fireEvent.click(timed);
        expect(timed.checked).toBe(true);
        expect(snapshot.time.sente).toEqual({
            mainMs: 600_000,
            byoyomiMs: 30_000,
            incrementMs: 0,
            enabled: true,
        });
    });
});

describe("PlayAdvancedSettings（タブ）", () => {
    it("選んだタブだけを見せ、ほかのタブは高さのために見えないまま残す", () => {
        renderSettings({ sides: { sente: HUMAN, gote: AI } });
        const hidden = () =>
            screen
                .getAllByRole("tabpanel")
                .filter((panel) => panel.classList.contains("invisible"))
                .map((panel) => panel.getAttribute("aria-label"));
        expect(hidden()).toEqual(["☖ 後手", "AI・ルール", "盤の表示"]);
        fireEvent.click(screen.getByRole("tab", { name: "AI・ルール" }));
        expect(hidden()).toEqual(["☗ 先手", "☖ 後手", "盤の表示"]);
    });

    it("「このアプリについて」を開ける", () => {
        const onOpenAbout = vi.fn();
        renderSettings({ sides: { sente: HUMAN, gote: AI }, onOpenAbout });
        fireEvent.click(screen.getByRole("button", { name: "このアプリについて" }));
        expect(onOpenAbout).toHaveBeenCalledOnce();
    });

    it("パス権は、別のダイアログを開かずにタブの中で変えられる", () => {
        renderSettings({ sides: { sente: HUMAN, gote: AI } });
        const panel = within(screen.getByRole("tabpanel", { name: "AI・ルール" }));
        fireEvent.click(panel.getByRole("switch", { name: "パス権" }));
        fireEvent.click(panel.getByRole("button", { name: "後手のパス権の回数を増やす" }));
        expect(panel.getByText("3", { selector: "span" })).toBeTruthy();
        expect(screen.queryByRole("dialog")).toBeNull();
    });
});
