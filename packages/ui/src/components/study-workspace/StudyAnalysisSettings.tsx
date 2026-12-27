/**
 * 解析の設定。使う AI・読み方・パスの表示を選ぶ。
 * 解析を始める操作は評価値グラフの見出しの行に置き、ここには置かない。設定の値と保存先は対局画面の
 * 検討モードと共通（研究ノートだけで使う項目もある）。
 */

import { sentenceSeparator, t } from "@shogi/i18n";
import { type ReactElement, useId, useState } from "react";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogTitle,
} from "../alert-dialog";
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
import { MoveNotationSelect } from "../shogi-match/components/MoveNotationSelect";
import {
    buildNnueOptions,
    missingNnueSelectionOption,
    parseNnueSelectionValue,
    toNnueSelectionValue,
    toOptionValue,
} from "../shogi-match/utils/nnueSelectionUtils";
import {
    ANALYSIS_TIME_OPTIONS,
    buildThreadOptions,
    clampStudyThreads,
    resolveStudyThreads,
} from "../shogi-match/utils/threadOptions";
import { Switch } from "../switch";
import {
    isSelectedStudyAi,
    type StudyAnalysisSettingsForm,
    type StudyLiveSearch,
} from "./useStudyAnalysis";

type ReadingSettings = {
    nodeId: string;
    depth: number | null;
    multiPv: number;
    threads: number;
} & (
    | { layer: NonNullable<StudyLiveSearch["layer"]> }
    | { selection: StudyAnalysisSettingsForm["nnueSelection"] }
);

interface StudyAnalysisSettingsProps {
    arrowSetting?: { enabled: boolean; onChange: (enabled: boolean) => void };
    verdictSetting?: { enabled: boolean; onChange: (enabled: boolean) => void };
    bookSetting?: { enabled: boolean; count: number; onChange: (enabled: boolean) => void };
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
    reading?: ReadingSettings;
    editingBlocked?: boolean;
    fullAnalysisActive?: boolean;
    onReadingSettingsChange?: () => void;
    passSetting?: { enabled: boolean; onChange: (enabled: boolean) => void; hiddenCount: number };
    onOpenNnueLibrary?: () => void;
    /**
     * 渡すと、全体の解析を始める前の確認にする。待ち時間の長い解析なので、使う AI・時間・スレッド数を
     * 確かめてから始める。候補手の数は全体の解析では使わないので出さない。
     */
    start?: StudyFullAnalysisStart;
}

export interface StudyFullAnalysisStart {
    count: number | null;
    reason?: string | null;
    /** いまの局面を「読む」で読んでいる途中か（始めると、その読みは止まる）。 */
    stopsReading: boolean;
    /** 始められない（準備中・詰み探索の途中など）。 */
    disabled: boolean;
    onStart: () => void;
}

const MULTI_PV_OPTIONS = [1, 2, 3, 4, 5].map((count) => ({ value: count, label: count }));

function Field({ label, children }: { label: string; children: ReactElement }): ReactElement {
    return (
        <fieldset className="flex min-w-0 flex-col">
            <legend className="pb-1.5 text-xs text-wafuu-sumi-light">{label}</legend>
            {children}
        </fieldset>
    );
}

type ReadingChange = { ai: string } | { deepMultiPv: number } | { studyThreads: number };

function matchesReading(
    change: ReadingChange,
    reading: ReadingSettings,
    form: StudyAnalysisSettingsForm,
): boolean {
    if ("ai" in change) {
        if ("selection" in reading) return change.ai === toNnueSelectionValue(reading.selection);
        return isSelectedStudyAi(reading.layer, {
            ...form,
            nnueSelection: parseNnueSelectionValue(change.ai),
        });
    }
    if ("deepMultiPv" in change) return change.deepMultiPv === reading.multiPv;
    return (
        resolveStudyThreads(change.studyThreads, form.maxThreads ?? undefined) === reading.threads
    );
}

function SettingsBody({
    form,
    arrowSetting,
    verdictSetting,
    bookSetting,
    passSetting,
    reading,
    fullAnalysisActive = false,
    editingBlocked = false,
    onReadingSettingsChange,
    canStart,
    onOpenNnueLibrary,
    start,
}: Omit<StudyAnalysisSettingsProps, "open" | "isMobile" | "onOpenChange">): ReactElement {
    const [pending, setPending] = useState<{ change: ReadingChange; nodeId: string } | null>(null);
    const [showNotice, setShowNotice] = useState(fullAnalysisActive);
    if (fullAnalysisActive && !showNotice) setShowNotice(true);
    const canConfirm = reading && !start && !editingBlocked && !fullAnalysisActive;
    const validPending = pending && canConfirm && pending.nodeId === reading.nodeId;
    if (pending && !validPending) setPending(null);

    const differsFromForm = (change: ReadingChange) => {
        if ("ai" in change) return change.ai !== toNnueSelectionValue(form.nnueSelection);
        if ("deepMultiPv" in change) return change.deepMultiPv !== form.settings.deepMultiPv;
        return change.studyThreads !== form.settings.studyThreads;
    };
    const save = (change: ReadingChange) => {
        if (!differsFromForm(change)) return;
        if ("ai" in change) form.onNnueSelectionChange(parseNnueSelectionValue(change.ai));
        else form.onSettingsChange({ ...form.settings, ...change });
    };
    const changeReading = (change: ReadingChange) => {
        if (canConfirm) {
            if (!matchesReading(change, reading, form)) {
                setPending({ change, nodeId: reading.nodeId });
                return;
            }
        } else if (!start && !fullAnalysisActive && !editingBlocked && differsFromForm(change)) {
            onReadingSettingsChange?.();
        }
        save(change);
    };
    const passId = useId();
    const descriptionId = useId();
    const nnueOptions = buildNnueOptions({
        presets: form.presets,
        nnueList: form.nnueList,
        isNnueListLoading: form.isNnueListLoading,
    });
    // 配布一覧がまだ・取れないときも、選んでいる AI を選択肢に残す（残さないと先頭の簡易 AI と表示され、
    // 実際に読む AI と食い違い、簡易 AI を選び直しても変わらない）。
    const missingNnueOption = missingNnueSelectionOption(form.nnueSelection, {
        presetKeys: form.presets.map((preset) => preset.presetKey),
        nnueList: form.nnueList,
        isPresetsLoading: form.isPresetsLoading ?? false,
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
            {showNotice && (
                <div className="grid rounded-md border border-border bg-muted p-2 text-xs text-wafuu-sumi-light">
                    <span className="invisible col-start-1 row-start-1" aria-hidden="true">
                        {t("study.analysisSettings.fullRunLockedNotice")}
                    </span>
                    <p role="status" className="col-start-1 row-start-1">
                        {fullAnalysisActive
                            ? t("study.analysisSettings.fullRunLockedNotice")
                            : t("study.analysisSettings.unlockedNotice")}
                    </p>
                </div>
            )}
            {form.engines.length > 1 && (
                <Field label={t("study.analysisSettings.engineLabel")}>
                    <NativeSelect
                        aria-label={t("study.analysisSettings.engineLabel")}
                        value={form.engineId}
                        // 解析の準備中・実行中は切り替えさせない（切り替えると、その解析は止まる）。
                        disabled={!canStart || fullAnalysisActive}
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
                    <Field label={t("study.analysisSettings.aiLabel")}>
                        <NativeSelect
                            aria-label={t("study.analysisSettings.aiLabel")}
                            value={toNnueSelectionValue(form.nnueSelection)}
                            disabled={
                                editingBlocked || fullAnalysisActive || (!canStart && !canConfirm)
                            }
                            onChange={(event) => {
                                changeReading({ ai: event.target.value });
                            }}
                            className="text-sm"
                        >
                            {missingNnueOption && (
                                <option value={toNnueSelectionValue(form.nnueSelection)}>
                                    {missingNnueOption.label}
                                </option>
                            )}
                            <option value="material">{t("study.analysis.materialAiLabel")}</option>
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
                            {t("study.analysisSettings.addNnueButton")}
                        </button>
                    )}
                </div>
            )}
            <Field label={t("study.analysisSettings.timePerMoveLabel")}>
                <ChoiceGroup
                    disabled={editingBlocked || fullAnalysisActive}
                    options={ANALYSIS_TIME_OPTIONS}
                    value={form.settings.batchAnalysisTimeMs}
                    onChange={(batchAnalysisTimeMs) => set({ batchAnalysisTimeMs })}
                    size="sm"
                />
            </Field>
            {start === undefined && (
                <Field label={t("study.analysisSettings.candidateCountLabel")}>
                    <ChoiceGroup
                        disabled={editingBlocked}
                        options={MULTI_PV_OPTIONS}
                        value={form.settings.deepMultiPv}
                        onChange={(deepMultiPv) => {
                            changeReading({ deepMultiPv });
                        }}
                        size="sm"
                    />
                </Field>
            )}
            {passSetting && (
                <div className="flex items-center justify-between gap-3">
                    <div className="flex flex-col gap-1">
                        <label htmlFor={passId} className="text-sm font-medium">
                            {t("study.analysisSettings.usePassLabel")}
                        </label>
                        <p id={descriptionId} className="text-xs text-wafuu-sumi-light">
                            {t("study.analysisSettings.usePassDescription")}
                            {passSetting.hiddenCount > 0 && sentenceSeparator()}
                            {passSetting.hiddenCount > 0 &&
                                t("study.analysisSettings.hiddenPassNotice", {
                                    count: passSetting.hiddenCount,
                                })}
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
            {bookSetting && (
                <div className="flex items-center justify-between gap-3">
                    <div className="flex flex-col gap-1">
                        <label className="text-sm font-medium" htmlFor={`${passId}-book`}>
                            {t("study.analysisSettings.recordForBookLabel")}
                        </label>
                        <p className="text-xs text-wafuu-sumi-light">
                            {t("study.analysisSettings.recordForBookDescription")}
                        </p>
                        {bookSetting.enabled && (
                            <p className="text-xs">
                                {t("study.analysisSettings.bookRecordingCount", {
                                    count: bookSetting.count,
                                })}
                            </p>
                        )}
                    </div>
                    <Switch
                        id={`${passId}-book`}
                        checked={bookSetting.enabled}
                        onCheckedChange={bookSetting.onChange}
                    />
                </div>
            )}
            {threadOptions.length > 2 && (
                <Field label={t("study.analysisSettings.threadsLabel")}>
                    <NativeSelect
                        aria-label={t("study.analysisSettings.threadsLabel")}
                        // 上限を超えて保存してある数（別の端末で選んだ数など）は、上限として見せる。
                        value={String(clampStudyThreads(form.settings.studyThreads, maxThreads))}
                        disabled={editingBlocked || fullAnalysisActive}
                        onChange={(event) => {
                            const studyThreads = Number(event.target.value);
                            changeReading({ studyThreads });
                        }}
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
            <Field label={t("match.displaySettings.moveNotationLabel")}>
                <MoveNotationSelect />
            </Field>
            {arrowSetting && (
                <div className="flex items-center justify-between gap-3 border-t border-border pt-3">
                    <div className="flex flex-col gap-1">
                        <label className="text-sm font-medium" htmlFor={`${passId}-arrows`}>
                            {t("study.candidates.showArrowsButton")}
                        </label>
                        <p id={`${passId}-arrows-help`} className="text-xs text-wafuu-sumi-light">
                            {t("match.displaySettings.candidateArrowCountHelp")}
                        </p>
                    </div>
                    <Switch
                        id={`${passId}-arrows`}
                        aria-describedby={`${passId}-arrows-help`}
                        checked={arrowSetting.enabled}
                        onCheckedChange={arrowSetting.onChange}
                    />
                </div>
            )}
            {verdictSetting && (
                <div className="flex items-center justify-between gap-3 border-t border-border pt-3">
                    <label className="text-sm font-medium" htmlFor={`${passId}-verdict`}>
                        {t("study.analysisSettings.showVerdictLabel")}
                    </label>
                    <Switch
                        id={`${passId}-verdict`}
                        checked={verdictSetting.enabled}
                        onCheckedChange={verdictSetting.onChange}
                    />
                </div>
            )}
            <AlertDialog
                open={!!validPending}
                onOpenChange={(open) => {
                    if (!open) setPending(null);
                }}
            >
                <AlertDialogContent
                    overlayProps={{ className: "z-modal", onClick: () => setPending(null) }}
                >
                    <AlertDialogTitle>{t("study.analysisSettings.restartTitle")}</AlertDialogTitle>
                    <AlertDialogDescription>
                        {t("study.analysisSettings.restartDescription")}
                        {sentenceSeparator()}
                        {reading?.depth == null
                            ? t("study.analysisSettings.restartSavedNotice")
                            : t("study.analysisSettings.restartDepthSavedNotice", {
                                  depth: reading.depth,
                              })}
                    </AlertDialogDescription>
                    <AlertDialogFooter>
                        <AlertDialogCancel>{t("common.cancelButton")}</AlertDialogCancel>
                        <AlertDialogAction
                            onClick={() => {
                                if (!validPending) return;
                                save(pending.change);
                                onReadingSettingsChange?.();
                            }}
                        >
                            {t("study.analysisSettings.restartButton")}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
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
            {start.reason && (
                <p role="note" className="text-xs text-wafuu-sumi-light">
                    {start.reason}
                </p>
            )}
            {!start.reason && start.stopsReading && start.count !== null && start.count > 0 && (
                <p role="note" className="text-xs text-destructive">
                    {t("study.analysisSettings.fullRunDescription")}
                </p>
            )}
            <DialogFooter>
                {onCancel && (
                    <Button type="button" variant="outline" onClick={onCancel}>
                        {t("common.cancelButton")}
                    </Button>
                )}
                <Button
                    type="button"
                    onClick={start.onStart}
                    disabled={start.disabled || !start.count}
                >
                    {start.count === null
                        ? t("study.analysisSettings.countingPositionsLabel")
                        : start.count === 0
                          ? t("study.analysisSettings.noPositionsLabel")
                          : t("study.analysisSettings.analyzePositionsButton", {
                                count: start.count,
                            })}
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
    const title = props.start
        ? t("study.analysisSettings.startTitle")
        : t("study.analysisSettings.title");
    const description = props.start
        ? t("study.analysisSettings.startDescription")
        : t("study.analysisSettings.description");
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
