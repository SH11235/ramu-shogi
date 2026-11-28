/**
 * 解析の設定。使う AI・全体の解析の時間・候補手の数・CPU の使い方だけを置く。
 * 解析を始める操作は評価値グラフの見出しの行に置き、ここには置かない。設定の値と保存先は対局画面の
 * 検討モードと共通（研究ノートだけで使う項目もある）。
 */

import type { ReactElement } from "react";
import { useId } from "react";
import { ChoiceGroup } from "../choice-group";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "../dialog";
import { NativeSelect } from "../native-select";
import { BottomSheet } from "../shogi-match/components/BottomSheet";
import type { StudyCpuUsage } from "../shogi-match/types";
import {
    buildNnueOptions,
    parseNnueSelectionValue,
    toNnueSelectionValue,
    toOptionValue,
} from "../shogi-match/utils/nnueSelectionUtils";
import { ANALYSIS_TIME_OPTIONS, buildStudyCpuChoices } from "../shogi-match/utils/threadOptions";
import type { StudyAnalysisSettingsForm } from "./useStudyAnalysis";

interface StudyAnalysisSettingsProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    isMobile: boolean;
    form: StudyAnalysisSettingsForm;
    /** 解析を始められるか（実行中・準備中は false）。AI とエンジンは、その間は切り替えさせない。 */
    canStart: boolean;
    onOpenNnueLibrary?: () => void;
}

const MULTI_PV_OPTIONS = [1, 2, 3, 4, 5].map((count) => ({ value: count, label: count }));

const CPU_USAGE_LABELS: Record<StudyCpuUsage, string> = {
    auto: "自動",
    low: "控えめ",
    max: "最大",
};

function Field({ label, children }: { label: string; children: ReactElement }): ReactElement {
    const labelId = useId();
    return (
        <div role="group" aria-labelledby={labelId} className="flex flex-col gap-1.5">
            <span id={labelId} className="text-xs text-muted-foreground">
                {label}
            </span>
            {children}
        </div>
    );
}

function SettingsBody({
    form,
    canStart,
    onOpenNnueLibrary,
}: Omit<StudyAnalysisSettingsProps, "open" | "isMobile" | "onOpenChange">): ReactElement {
    const nnueOptions = buildNnueOptions({
        presets: form.presets,
        nnueList: form.nnueList,
        isNnueListLoading: form.isNnueListLoading,
    });
    const isExternalEngine =
        form.engines.find((engine) => engine.id === form.engineId)?.kind === "external";
    const cpuChoices = buildStudyCpuChoices(form.maxThreads ?? undefined);
    const set = (patch: Partial<StudyAnalysisSettingsForm["settings"]>): void =>
        form.onSettingsChange({ ...form.settings, ...patch });
    return (
        <div className="flex flex-col gap-4">
            {form.engines.length > 1 && (
                <Field label="解析エンジン">
                    <NativeSelect
                        aria-label="解析エンジン"
                        value={form.engineId}
                        // 解析の準備中・実行中は切り替えさせない（切り替えると、その解析は止まる）。
                        disabled={!canStart}
                        onChange={(event) => form.onEngineIdChange(event.target.value)}
                        className="text-sm"
                    >
                        {form.engines.map((engine) => (
                            <option key={engine.id} value={engine.id}>
                                {engine.label}
                            </option>
                        ))}
                    </NativeSelect>
                </Field>
            )}
            {/* 外部エンジンは、そのエンジンに設定してある AI で読むので、AI は選ばせない。 */}
            {!isExternalEngine && (
                <div className="flex flex-col gap-1.5">
                    <Field label="使う AI">
                        <NativeSelect
                            aria-label="使う AI"
                            value={toNnueSelectionValue(form.nnueSelection)}
                            disabled={!canStart}
                            onChange={(event) =>
                                form.onNnueSelectionChange(
                                    parseNnueSelectionValue(event.target.value),
                                )
                            }
                            className="text-sm"
                        >
                            <option value="material">簡易AI（駒得）</option>
                            {nnueOptions.map((option) => (
                                <option key={toOptionValue(option)} value={toOptionValue(option)}>
                                    {option.label}
                                </option>
                            ))}
                        </NativeSelect>
                    </Field>
                    {onOpenNnueLibrary && (
                        <button
                            type="button"
                            onClick={onOpenNnueLibrary}
                            className="self-start text-xs text-wafuu-ai underline underline-offset-2 hover:text-wafuu-ai-light"
                        >
                            自分の評価関数（NNUE）を追加する
                        </button>
                    )}
                </div>
            )}
            <Field label="全体の解析の時間（1 手）">
                <ChoiceGroup
                    options={ANALYSIS_TIME_OPTIONS}
                    value={form.settings.batchAnalysisTimeMs}
                    onChange={(batchAnalysisTimeMs) => set({ batchAnalysisTimeMs })}
                    size="sm"
                />
            </Field>
            <Field label="候補手の数">
                <ChoiceGroup
                    options={MULTI_PV_OPTIONS}
                    value={form.settings.deepMultiPv}
                    onChange={(deepMultiPv) => set({ deepMultiPv })}
                    size="sm"
                />
            </Field>
            {/* 1 スレッドしか使えない端末では、選んでも変わらないので出さない。 */}
            {cpuChoices.length > 0 && (
                <Field label="CPU の使い方">
                    <ChoiceGroup
                        options={cpuChoices.map((choice) => ({
                            value: choice.value,
                            label: `${CPU_USAGE_LABELS[choice.value]}（${choice.threads}）`,
                        }))}
                        // 数が自動と同じになる選択肢は出さないので、保存した値が選択肢に無ければ自動として見せる。
                        value={
                            cpuChoices.find(
                                (choice) => choice.value === form.settings.studyCpuUsage,
                            )?.value ?? "auto"
                        }
                        onChange={(studyCpuUsage) => set({ studyCpuUsage })}
                        size="sm"
                    />
                </Field>
            )}
        </div>
    );
}

export function StudyAnalysisSettings({
    open,
    onOpenChange,
    isMobile,
    ...props
}: StudyAnalysisSettingsProps): ReactElement {
    if (isMobile) {
        return (
            <BottomSheet
                open={open}
                onOpenChange={onOpenChange}
                title="解析の設定"
                description="使う AI と、解析の読み方を決めます。"
                height="auto"
            >
                <SettingsBody {...props} />
            </BottomSheet>
        );
    }
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="w-[min(400px,calc(100%-24px))]" hasDescription>
                <div className="flex flex-col gap-4">
                    <DialogHeader>
                        <DialogTitle>解析の設定</DialogTitle>
                        <DialogDescription className="sr-only">
                            使う AI と、解析の読み方を決めます。
                        </DialogDescription>
                    </DialogHeader>
                    <SettingsBody {...props} />
                </div>
            </DialogContent>
        </Dialog>
    );
}
