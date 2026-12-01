import { applyStudyOps, studyLayerId } from "@shogi/app-core";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, fn, userEvent, within } from "storybook/test";
import { type AnalysisSettings, DEFAULT_ANALYSIS_SETTINGS } from "../shogi-match/types";
import { StudyAnalysisSettings, type StudyFullAnalysisStart } from "./StudyAnalysisSettings";
import { cp, createTestStudy, putScoreOp, TEST_LAYER_SPEC } from "./study-test-support";
import { buildStudyStructureTree } from "./studyView";
import { countStudyAnalysisTargets, type StudyAnalysisSettingsForm } from "./useStudyAnalysis";

// 解析の設定。値を押すと見本の中の値も変わる（保存はしない）。

function analyzedStudy(timeMs: number) {
    const { doc, ids } = createTestStudy();
    const spec = {
        ...TEST_LAYER_SPEC,
        limits: { ...TEST_LAYER_SPEC.limits, timeMs },
        evaluation: { nnueSha256: null, fvScale: null, progressSha256: null, layerStacks: null },
    };
    return applyStudyOps(doc, [
        { type: "ensureLayer", spec, display: { label: "簡易AI（駒得）" } },
        ...ids.map((id) => putScoreOp(id, cp(30), { layerId: studyLayerId(spec) })),
    ]);
}

function Demo({
    isMobile = false,
    maxThreads = 8,
    hiddenCount = 0,
    reading,
    fullAnalysisActive,
    engines = [{ id: "wasm", label: "内蔵エンジン", kind: "internal" as const }],
    start,
    analyzedTimeMs,
}: {
    isMobile?: boolean;
    maxThreads?: number;
    hiddenCount?: number;
    reading?: { depth: number | null };
    fullAnalysisActive?: boolean;
    engines?: StudyAnalysisSettingsForm["engines"];
    start?: StudyFullAnalysisStart;
    analyzedTimeMs?: number;
}) {
    const [passEnabled, setPassEnabled] = useState(false);
    const [settings, setSettings] = useState<AnalysisSettings>({
        ...DEFAULT_ANALYSIS_SETTINGS,
        batchAnalysisTimeMs: analyzedTimeMs ?? DEFAULT_ANALYSIS_SETTINGS.batchAnalysisTimeMs,
    });
    const form: StudyAnalysisSettingsForm = {
        settings,
        onSettingsChange: setSettings,
        nnueSelection: { presetKey: null, nnueId: null },
        onNnueSelectionChange: fn(),
        presets: [],
        nnueList: [],
        builtinEngine: { kind: "wasm", name: "rshogi", version: "0.8.1", appVersion: "0.0.0" },
        isNnueListLoading: false,
        engines,
        engineId: engines[0].id,
        maxThreads,
        onEngineIdChange: fn(),
    };
    const doc = analyzedTimeMs ? analyzedStudy(analyzedTimeMs) : undefined;
    return (
        <StudyAnalysisSettings
            open
            onOpenChange={fn()}
            isMobile={isMobile}
            form={form}
            passSetting={
                start
                    ? undefined
                    : {
                          enabled: passEnabled,
                          onChange: setPassEnabled,
                          hiddenCount: passEnabled ? 0 : hiddenCount,
                      }
            }
            reading={
                reading && {
                    ...reading,
                    nodeId: doc?.tree.rootId ?? "root",
                    selection: form.nnueSelection,
                    multiPv: DEFAULT_ANALYSIS_SETTINGS.deepMultiPv,
                    threads: 4,
                }
            }
            fullAnalysisActive={fullAnalysisActive}
            canStart={!fullAnalysisActive}
            onOpenNnueLibrary={fn()}
            start={
                doc
                    ? {
                          count: countStudyAnalysisTargets(
                              doc,
                              form,
                              buildStudyStructureTree(doc).tree,
                          ),
                          disabled: false,
                          stopsReading: false,
                          onStart: fn(),
                      }
                    : start
            }
        />
    );
}

const meta = {
    title: "研究ノート/解析の設定",
    component: Demo,
} satisfies Meta<typeof Demo>;

export default meta;
type Story = StoryObj<typeof meta>;

export const PC: Story = {};
export const 読んでいる途中: Story = { args: { reading: { depth: 18 } } };
export const 全体の解析中: Story = { args: { fullAnalysisActive: true } };

export const パスの変化を隠したノート: Story = { args: { hiddenCount: 2 } };

export const スマートフォン: Story = {
    args: { isMobile: true },
    globals: { viewport: { value: "phone", isRotated: false } },
};

export const スレッドを使えないブラウザ: Story = { args: { maxThreads: 1 } };

export const 外部エンジンを選べるDesktop: Story = {
    args: {
        engines: [
            { id: "native", label: "内蔵エンジン", kind: "internal" },
            { id: "usi", label: "外部エンジン", kind: "external" },
        ],
    },
};

export const 全体を解析する前: Story = {
    args: {
        start: { count: 42, stopsReading: false, disabled: false, onStart: fn() },
    },
};

export const 全体を解析する前_読んでいる途中: Story = {
    args: {
        start: { count: 42, stopsReading: true, disabled: false, onStart: fn() },
    },
};

export const 全体を解析する前_スマートフォン: Story = {
    args: {
        isMobile: true,
        start: { count: 42, stopsReading: true, disabled: false, onStart: fn() },
    },
    globals: { viewport: { value: "phone", isRotated: false } },
};

export const 一秒で解析済み_三秒を選ぶ: Story = {
    args: { analyzedTimeMs: 1000 },
    play: async () => {
        const dialog = within(document.body);
        await userEvent.click(dialog.getByRole("button", { name: "3秒" }));
        await expect(dialog.getByRole("button", { name: "5 局面を解析する" })).toBeEnabled();
    },
};

export const 三秒で解析済み_一秒を選ぶ: Story = {
    args: { analyzedTimeMs: 3000 },
    play: async () => {
        const dialog = within(document.body);
        await userEvent.click(dialog.getByRole("button", { name: "1秒" }));
        await expect(
            dialog.getByRole("button", { name: "解析する局面はありません" }),
        ).toBeDisabled();
    },
};
