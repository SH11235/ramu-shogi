import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { fn } from "storybook/test";
import { type AnalysisSettings, DEFAULT_ANALYSIS_SETTINGS } from "../shogi-match/types";
import { StudyAnalysisSettings, type StudyFullAnalysisStart } from "./StudyAnalysisSettings";
import type { StudyAnalysisSettingsForm } from "./useStudyAnalysis";

// 解析の設定。値を押すと見本の中の値も変わる（保存はしない）。

function Demo({
    isMobile = false,
    maxThreads = 8,
    hiddenCount = 0,
    engines = [{ id: "wasm", label: "内蔵エンジン", kind: "internal" as const }],
    start,
}: {
    isMobile?: boolean;
    maxThreads?: number;
    hiddenCount?: number;
    engines?: StudyAnalysisSettingsForm["engines"];
    start?: StudyFullAnalysisStart;
}) {
    const [passEnabled, setPassEnabled] = useState(false);
    const [settings, setSettings] = useState<AnalysisSettings>(DEFAULT_ANALYSIS_SETTINGS);
    const form: StudyAnalysisSettingsForm = {
        settings,
        onSettingsChange: setSettings,
        nnueSelection: { presetKey: null, nnueId: null },
        onNnueSelectionChange: fn(),
        presets: [],
        nnueList: [],
        isNnueListLoading: false,
        engines,
        engineId: engines[0].id,
        maxThreads,
        onEngineIdChange: fn(),
    };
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
            canStart
            onOpenNnueLibrary={fn()}
            start={start}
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
        start: { kind: "full", count: 42, stopsReading: false, disabled: false, onStart: fn() },
    },
};

export const 全体を解析する前_読んでいる途中: Story = {
    args: {
        start: { kind: "full", count: 42, stopsReading: true, disabled: false, onStart: fn() },
    },
};

export const 全体を解析する前_スマートフォン: Story = {
    args: {
        isMobile: true,
        start: { kind: "full", count: 42, stopsReading: true, disabled: false, onStart: fn() },
    },
    globals: { viewport: { value: "phone", isRotated: false } },
};
