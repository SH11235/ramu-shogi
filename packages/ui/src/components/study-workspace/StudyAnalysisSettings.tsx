/**
 * 解析の設定。使う AI・全体の解析の時間・候補手の数・スレッド数だけを置く。
 * 解析を始める操作は評価値グラフの見出しの行に置き、ここには置かない。設定の値と保存先は対局画面の
 * 検討モードと共通（研究ノートだけで使う項目もある）。
 */

import type { ReactElement } from "react";
import { useId } from "react";
import { ChoiceGroup } from "../choice-group";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "../dialog";
import { NativeSelect } from "../native-select";
import { BottomSheet } from "../shogi-match/components/BottomSheet";
import {
    buildNnueOptions,
    parseNnueSelectionValue,
    toNnueSelectionValue,
    toOptionValue,
} from "../shogi-match/utils/nnueSelectionUtils";
import {
    ANALYSIS_TIME_OPTIONS,
    buildThreadOptions,
    clampStudyThreads,
} from "../shogi-match/utils/threadOptions";
import type { StudyAnalysisSettingsForm } from "./useStudyAnalysis";

interface StudyAnalysisSettingsProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    isMobile: boolean;
    form: StudyAnalysisSettingsForm;
    /**
     * 閉じたときにフォーカスを戻す要素の id（スマートフォンで「メニュー」から開いたとき）。開いた項目は
     * 閉じた一覧の中にあって戻れないので、一覧を開いたボタンへ戻す。
     */
    returnFocusId?: string;
    /** 解析を始められるか（実行中・準備中は false）。AI とエンジンは、その間は切り替えさせない。 */
    canStart: boolean;
    onOpenNnueLibrary?: () => void;
}

const MULTI_PV_OPTIONS = [1, 2, 3, 4, 5].map((count) => ({ value: count, label: count }));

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
    const maxThreads = form.maxThreads ?? undefined;
    // 「自動（4）」と 1 から端末・エンジンの上限まで。1 つしか選べなければ出さない。
    const threadOptions = buildThreadOptions({ maxThreads, compact: true });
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
            {threadOptions.length > 2 && (
                <Field label="スレッド数">
                    <NativeSelect
                        aria-label="スレッド数"
                        // 上限を超えて保存してある数（別の端末で選んだ数など）は、上限として見せる。
                        value={String(clampStudyThreads(form.settings.studyThreads, maxThreads))}
                        onChange={(event) => set({ studyThreads: Number(event.target.value) })}
                        className="text-sm"
                    >
                        {threadOptions.map((option) => (
                            <option key={option.value} value={option.value}>
                                {option.label}
                            </option>
                        ))}
                    </NativeSelect>
                </Field>
            )}
        </div>
    );
}

export function StudyAnalysisSettings({
    open,
    onOpenChange,
    isMobile,
    returnFocusId,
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
                // 「メニュー」の一覧を閉じた直後に開くので、中へフォーカスを移さないと、閉じた一覧の
                // 「メニュー」のボタン（幕の後ろ）に残る。
                autoFocus
                onCloseAutoFocus={(event) => {
                    const target = returnFocusId ? document.getElementById(returnFocusId) : null;
                    if (!target) return;
                    event.preventDefault();
                    target.focus();
                }}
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
