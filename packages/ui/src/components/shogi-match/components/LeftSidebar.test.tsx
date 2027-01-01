import type { NnueMeta, NnueSelection } from "@shogi/app-core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LeftSidebar } from "./LeftSidebar";

const settings = vi.hoisted(() => ({
    nnueList: [] as NnueMeta[],
    isPresetsLoading: false,
    passRightsLocked: false,
    onPassRightsSettingsChange: vi.fn(),
    sente: { presetKey: "ramu", nnueId: null } as NnueSelection,
    time: { mainMs: 0, byoyomiMs: 10_000, incrementMs: 0, enabled: true },
    onTimeSettingsChange: vi.fn(),
}));
vi.mock("../contexts/MatchSettingsContext", () => ({
    useMatchSettings: () => {
        const { time } = settings;
        return {
            sides: { sente: { role: "engine", engineId: "internal" }, gote: { role: "human" } },
            onSidesChange: vi.fn(),
            timeSettings: { sente: time, gote: time },
            onTimeSettingsChange: settings.onTimeSettingsChange,
            passRightsSettings: { enabled: false, senteInitialCount: 3, goteInitialCount: 1 },
            onPassRightsSettingsChange: settings.onPassRightsSettingsChange,
            settingsLocked: false,
            passRightsLocked: settings.passRightsLocked,
            engineThreads: { sente: 0, gote: 0 },
            onEngineThreadsChange: vi.fn(),
            internalEngineId: "internal",
            nnueList: settings.nnueList,
            presets: [],
            isPresetsLoading: settings.isPresetsLoading,
            senteNnueSelection: settings.sente,
            onSenteNnueSelectionChange: vi.fn(),
            goteNnueSelection: { presetKey: null, nnueId: null },
            onGoteNnueSelectionChange: vi.fn(),
            engineOptions: [],
        };
    },
}));

afterEach(cleanup);

const savedRamu = {
    id: "ramu-1",
    displayName: "RAMU・棋力重視",
    source: "preset",
    presetKey: "ramu",
} as NnueMeta;

describe("LeftSidebar の AI の選択欄", () => {
    it.each([
        { nnueList: [savedRamu], loading: false, label: "RAMU・棋力重視" },
        { nnueList: [], loading: false, label: "配布一覧を取得できませんでした" },
        { nnueList: [], loading: true, label: "読み込み中…" },
    ])("配布一覧に無い選択中の AI も空欄にせず「$label」と出す", ({ nnueList, loading, label }) => {
        settings.nnueList = nnueList;
        settings.isPresetsLoading = loading;
        render(<LeftSidebar />);
        expect(screen.getAllByRole("combobox")[0]?.textContent).toContain(label);
    });
});

it.each([false, true])("指しかけの対局がある間は、パス権の設定を変えさせない（%s）", (locked) => {
    settings.passRightsLocked = locked;
    render(<LeftSidebar />);
    expect(screen.getByRole<HTMLButtonElement>("switch", { name: "パス権" }).disabled).toBe(locked);
});

it.each([
    [false, [[{ enabled: false, senteInitialCount: 1, goteInitialCount: 3 }]]],
    [true, []],
])("先後を入れ替えても、指しかけの対局のパス権の回数は変えない（%s）", (locked, changes) => {
    settings.passRightsLocked = locked;
    settings.onPassRightsSettingsChange.mockClear();
    render(<LeftSidebar />);
    fireEvent.click(screen.getByRole("button", { name: "⇄" }));
    expect(settings.onPassRightsSettingsChange.mock.calls).toEqual(changes);
});

describe("LeftSidebar の時間", () => {
    afterEach(() => {
        settings.time = { mainMs: 0, byoyomiMs: 10_000, incrementMs: 0, enabled: true };
        settings.onTimeSettingsChange.mockClear();
    });
    const byoyomi = (side: "sente" | "gote") =>
        document.getElementById(`match-${side}-byoyomi`) as HTMLInputElement;

    it("AI の空や 0 は保存せずに、始まる時間を書き、離れたら戻す", () => {
        render(<LeftSidebar />);
        const input = byoyomi("sente");
        for (const [value, text] of [
            ["", "数を入れてください。1手10秒で始めます"],
            ["0", "0 秒では指せません。1手10秒で始めます"],
        ]) {
            fireEvent.change(input, { target: { value } });
            expect(screen.getByText(text)).toBeTruthy();
        }
        fireEvent.blur(input);
        expect(input.value).toBe("10");
        expect(settings.onTimeSettingsChange).not.toHaveBeenCalled();
    });

    it("人の全部 0 は無制限として見せ、時間制限を入れるとよく使う時間になる", () => {
        settings.time = { mainMs: 0, byoyomiMs: 0, incrementMs: 0, enabled: true };
        render(<LeftSidebar />);
        expect(screen.getByText("すべて 0 なので、時間は無制限になります")).toBeTruthy();
        const [timed] = screen.getAllByRole("switch");
        expect(timed.getAttribute("aria-checked")).toBe("false");
        fireEvent.click(timed);
        expect(settings.onTimeSettingsChange).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({
                gote: { mainMs: 600_000, byoyomiMs: 30_000, incrementMs: 0, enabled: true },
            }),
        );
    });
});
