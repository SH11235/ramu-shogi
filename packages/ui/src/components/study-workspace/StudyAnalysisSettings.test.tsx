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

const threadSelect = () =>
    screen.getByRole("combobox", { name: "スレッド数" }) as HTMLSelectElement;
const optionLabels = () =>
    within(threadSelect())
        .getAllByRole("option")
        .map((option) => option.textContent);

describe("StudyAnalysisSettings", () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it("スレッド数は、使う数を添えた自動と、1 からエンジンの上限までを選べる", () => {
        vi.stubGlobal("navigator", { hardwareConcurrency: 8 });
        renderSettings();
        expect(threadSelect().value).toBe("0");
        expect(optionLabels()).toEqual(["自動（4）", "1", "2", "3", "4", "5", "6", "7", "8"]);
    });

    it("上限を超えて保存してある数は、上限として見せる", () => {
        vi.stubGlobal("navigator", { hardwareConcurrency: 16 });
        renderSettings(
            createForm({
                maxThreads: 6,
                settings: { ...DEFAULT_ANALYSIS_SETTINGS, studyThreads: 12 },
            }),
        );
        expect(optionLabels().at(-1)).toBe("6");
        expect(threadSelect().value).toBe("6");
    });

    it("端末の論理 CPU 数を超えて保存してある数も、選べる上限として見せる", () => {
        vi.stubGlobal("navigator", { hardwareConcurrency: 4 });
        renderSettings(createForm({ settings: { ...DEFAULT_ANALYSIS_SETTINGS, studyThreads: 8 } }));
        expect(optionLabels().at(-1)).toBe("4");
        expect(threadSelect().value).toBe("4");
    });

    it("選んだスレッド数を保存する", () => {
        vi.stubGlobal("navigator", { hardwareConcurrency: 8 });
        const form = createForm();
        renderSettings(form);
        fireEvent.change(threadSelect(), { target: { value: "4" } });
        expect(form.onSettingsChange).toHaveBeenCalledWith({
            ...DEFAULT_ANALYSIS_SETTINGS,
            studyThreads: 4,
        });
    });

    it("1 スレッドしか使えないときは、スレッド数を出さない", () => {
        renderSettings(createForm({ maxThreads: 1 }));
        expect(screen.queryByRole("combobox", { name: "スレッド数" })).toBeNull();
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
