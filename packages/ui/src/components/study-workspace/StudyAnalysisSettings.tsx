/**
 * 解析の設定。使う AI・読み方・パスの表示を選ぶ。
 * 解析を始める操作は評価値グラフの見出しの行に置き、ここには置かない。設定の値と保存先は対局画面の
 * 検討モードと共通（研究ノートだけで使う項目もある）。
 */

import { type ReactElement, useId } from "react";
import { Button } from "../button";
import { ChoiceGroup } from "../choice-group";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "../dialog";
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
import { Switch } from "../switch";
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
    passSetting?: { enabled: boolean; onChange: (enabled: boolean) => void; hiddenCount: number };
    onOpenNnueLibrary?: () => void;
    /**
     * 渡すと、全体の解析を始める前の確認にする。待ち時間の長い解析なので、使う AI・時間・スレッド数を
     * 確かめてから始める。候補手の数は全体の解析では使わないので出さない。
     */
    start?: StudyFullAnalysisStart;
}

export interface StudyFullAnalysisStart {
    /**
     * 選んでいる設定で何をするか。`full` は全局面を解析、`rest` は済んだ結果の残りを解析、`show` は
     * 済んでいる結果へ表示を切り替えるだけ、`none` は解析する局面が無い。
     */
    kind: "full" | "rest" | "show" | "none";
    count: number;
    /** いまの局面を「読む」で読んでいる途中か（始めると、その読みは止まる）。 */
    stopsReading: boolean;
    /** 始められない（準備中・詰み探索の途中など）。 */
    disabled: boolean;
    onStart: () => void;
}

function startLabel({ kind, count }: StudyFullAnalysisStart): string {
    if (kind === "show") return "解析済みの結果を表示";
    if (kind === "none") return "解析する局面はありません";
    return kind === "rest" ? `残りの ${count} 局面を解析する` : `${count} 局面を解析する`;
}

const MULTI_PV_OPTIONS = [1, 2, 3, 4, 5].map((count) => ({ value: count, label: count }));

function Field({ label, children }: { label: string; children: ReactElement }): ReactElement {
    return (
        <fieldset className="flex min-w-0 flex-col">
            <legend className="pb-1.5 text-xs text-muted-foreground">{label}</legend>
            {children}
        </fieldset>
    );
}

function SettingsBody({
    form,
    passSetting,
    canStart,
    onOpenNnueLibrary,
    start,
}: Omit<StudyAnalysisSettingsProps, "open" | "isMobile" | "onOpenChange">): ReactElement {
    const passId = useId();
    const descriptionId = useId();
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
                            onClick={(event) => {
                                event.currentTarget.focus();
                                onOpenNnueLibrary();
                            }}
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
            {start === undefined && (
                <Field label="候補手の数">
                    <ChoiceGroup
                        options={MULTI_PV_OPTIONS}
                        value={form.settings.deepMultiPv}
                        onChange={(deepMultiPv) => set({ deepMultiPv })}
                        size="sm"
                    />
                </Field>
            )}
            {passSetting && (
                <div className="flex items-center justify-between gap-3">
                    <div className="flex flex-col gap-1">
                        <label htmlFor={passId} className="text-sm font-medium">
                            パスを使う
                        </label>
                        <p id={descriptionId} className="text-xs text-muted-foreground">
                            読み方に「パス」を加え、パスの変化を表示します。
                            {passSetting.hiddenCount > 0 &&
                                `このノートのパスの変化 ${passSetting.hiddenCount} 本を隠しています。`}
                        </p>
                    </div>
                    <Switch
                        id={passId}
                        aria-describedby={descriptionId}
                        checked={passSetting.enabled}
                        onCheckedChange={passSetting.onChange}
                    />
                </div>
            )}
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

function StartFooter({
    start,
    onCancel,
}: {
    start: StudyFullAnalysisStart;
    /** 渡さなければ「やめる」を出さない（スマートフォンのシートには「閉じる」がある）。 */
    onCancel?: () => void;
}): ReactElement {
    return (
        <div className="flex flex-col gap-3">
            {start.stopsReading && start.kind !== "show" && start.kind !== "none" && (
                <p role="note" className="text-xs text-destructive">
                    始めると、いまの局面の「読む」は止まります。
                </p>
            )}
            <DialogFooter>
                {onCancel && (
                    <Button type="button" variant="outline" onClick={onCancel}>
                        やめる
                    </Button>
                )}
                <Button
                    type="button"
                    onClick={start.onStart}
                    disabled={start.disabled || start.kind === "none"}
                >
                    {startLabel(start)}
                </Button>
            </DialogFooter>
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
    const title = props.start ? "全体を解析" : "解析の設定";
    const description = props.start
        ? "この設定で、未解析の局面を順に解析します。"
        : "使う AI と、解析の読み方を決めます。";
    const footer = props.start && (
        <StartFooter
            start={props.start}
            onCancel={isMobile ? undefined : () => onOpenChange(false)}
        />
    );
    if (isMobile) {
        return (
            <BottomSheet
                open={open}
                onOpenChange={onOpenChange}
                title={title}
                description={description}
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
                <div className="flex flex-col gap-4">
                    <SettingsBody {...props} />
                    {footer}
                </div>
            </BottomSheet>
        );
    }
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent
                className="w-[min(400px,calc(100%-24px))]"
                hasDescription
                // 開いたボタンが Radix の Trigger ではないので、閉じたら自分で戻す。
                onCloseAutoFocus={(event) => {
                    const target = returnFocusId ? document.getElementById(returnFocusId) : null;
                    if (!target) return;
                    event.preventDefault();
                    target.focus();
                }}
            >
                <div className="flex flex-col gap-4">
                    <DialogHeader>
                        <DialogTitle>{title}</DialogTitle>
                        <DialogDescription className={props.start ? undefined : "sr-only"}>
                            {description}
                        </DialogDescription>
                    </DialogHeader>
                    <SettingsBody {...props} />
                    {footer}
                </div>
            </DialogContent>
        </Dialog>
    );
}
