import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_ANALYSIS_SETTINGS } from "../shogi-match/types";
import { StudyAnalysisSettings } from "./StudyAnalysisSettings";
import type { StudyAnalysisSettingsForm } from "./useStudyAnalysis";

const createForm = (
    overrides: Partial<StudyAnalysisSettingsForm> = {},
): StudyAnalysisSettingsForm => ({
    settings: DEFAULT_ANALYSIS_SETTINGS,
    onSettingsChange: vi.fn(),
    nnueSelection: { presetKey: "ramu", nnueId: null },
    onNnueSelectionChange: vi.fn(),
    presets: [],
    nnueList: [],
    isNnueListLoading: false,
    engines: [{ id: "wasm", label: "内蔵エンジン", kind: "internal" }],
    engineId: "wasm",
    maxThreads: 8,
    onEngineIdChange: vi.fn(),
    ...overrides,
});

const renderSettings = (form: StudyAnalysisSettingsForm = createForm()) =>
    render(
        <StudyAnalysisSettings open onOpenChange={vi.fn()} isMobile={false} form={form} canStart />,
    );

const cpuGroup = () => screen.getByRole("group", { name: "CPU の使い方" });

describe("StudyAnalysisSettings", () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it("CPU の使い方は、自動・控えめ・最大に、それぞれ使うスレッド数を添える", () => {
        vi.stubGlobal("navigator", { hardwareConcurrency: 8 });
        renderSettings();
        const names = within(cpuGroup())
            .getAllByRole("button")
            .map((button) => button.textContent);
        expect(names).toEqual(["自動（4）", "控えめ（1）", "最大（8）"]);
    });

    it("エンジンの上限があれば、最大はその数までにする", () => {
        vi.stubGlobal("navigator", { hardwareConcurrency: 16 });
        renderSettings(createForm({ maxThreads: 10 }));
        expect(within(cpuGroup()).getByRole("button", { name: "最大（10）" })).toBeTruthy();
    });

    it("自動と同じ数になる控えめは出さず、控えめを保存していても自動として見せる", () => {
        vi.stubGlobal("navigator", { hardwareConcurrency: 2 });
        renderSettings(
            createForm({ settings: { ...DEFAULT_ANALYSIS_SETTINGS, studyCpuUsage: "low" } }),
        );
        const buttons = within(cpuGroup()).getAllByRole("button");
        expect(buttons.map((button) => button.textContent)).toEqual(["自動（1）", "最大（2）"]);
        expect(buttons[0].getAttribute("aria-pressed")).toBe("true");
    });

    it("選んだ CPU の使い方を保存する", () => {
        vi.stubGlobal("navigator", { hardwareConcurrency: 8 });
        const form = createForm();
        renderSettings(form);
        fireEvent.click(within(cpuGroup()).getByRole("button", { name: "控えめ（1）" }));
        expect(form.onSettingsChange).toHaveBeenCalledWith({
            ...DEFAULT_ANALYSIS_SETTINGS,
            studyCpuUsage: "low",
        });
    });

    it("解析の準備中・実行中は、使う AI を切り替えさせない", () => {
        render(
            <StudyAnalysisSettings
                open
                onOpenChange={vi.fn()}
                isMobile={false}
                form={createForm()}
                canStart={false}
            />,
        );
        expect(
            (screen.getByRole("combobox", { name: "使う AI" }) as HTMLSelectElement).disabled,
        ).toBe(true);
    });
});
