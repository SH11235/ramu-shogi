/**
 * 解析の設定。使う AI・読み方・パスの表示を選ぶ。
 * 解析を始める操作は評価値グラフの見出しの行に置き、ここには置かない。設定の値と保存先は対局画面の
 * 検討モードと共通（研究ノートだけで使う項目もある）。
 */

import { cn } from "@shogi/design-system";
import { sentenceSeparator, t } from "@shogi/i18n";
import { type ReactElement, type ReactNode, useId, useState } from "react";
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
    DialogBody,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "../dialog";
import { NativeSelect } from "../native-select";
import { BottomSheet } from "../shogi-match/components/BottomSheet";
import { MoveNotationSelect } from "../shogi-match/components/MoveNotationSelect";
import { useIsLandscapePhone } from "../shogi-match/hooks/useMediaQuery";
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

/** 項目の並べ方。`rows` は左に見出し・右に操作の 1 行、`stack` は見出しの下に操作。 */
type SettingsLayout = "rows" | "stack";

const LABEL_CLASS = "text-sm font-medium";
/** `rows` の項目の間。余りのある画面では空け、低い画面では詰めて、送らずに全部見せる。 */
const ROW_GAP_CLASS =
    "[@media(min-height:601px)_and_(max-height:649px)]:gap-y-0.5 [@media(min-height:650px)]:gap-y-2";
/** 1 行の高さ。幅 320px の画面は説明が折り返して増えるので、その分を詰めて送らずに収める。 */
const ROW_HEIGHT_CLASS = "min-h-10 [@media(max-width:340px)]:min-h-9";

function Field({
    label,
    layout,
    wide = false,
    action,
    children,
}: {
    label: string;
    layout: SettingsLayout;
    /** `rows` で、操作を残りの幅いっぱいに広げる（選択肢の名前が長い項目）。 */
    wide?: boolean;
    /** 項目に関わる操作。`stack` は見出しの行の右端、`rows` は行の終わりに置く。 */
    action?: ReactNode;
    children: ReactElement;
}): ReactElement {
    const heading = (
        <span aria-hidden="true" className={cn(LABEL_CLASS, "shrink-0")}>
            {label}
        </span>
    );
    if (layout === "rows") {
        return (
            <fieldset
                aria-label={label}
                className={cn(
                    "flex min-w-0 items-center gap-x-2",
                    ROW_HEIGHT_CLASS,
                    !wide && "flex-wrap justify-between gap-y-1",
                )}
            >
                {heading}
                {wide ? <div className="min-w-0 flex-1">{children}</div> : children}
                {action}
            </fieldset>
        );
    }
    return (
        <fieldset aria-label={label} className="flex min-w-0 flex-col gap-1.5">
            <div className="flex min-w-0 items-baseline justify-between gap-3">
                {heading}
                {action}
            </div>
            {children}
        </fieldset>
    );
}

/** 切り替えの項目。説明は、入れたときに出す文があれば同じ場所で入れ替える（入れても下の項目が動かない）。 */
function SwitchField({
    label,
    description,
    status = null,
    checked,
    onChange,
}: {
    label: string;
    description?: string;
    status?: string | null;
    checked: boolean;
    onChange: (checked: boolean) => void;
}): ReactElement {
    const id = useId();
    const descriptionId = useId();
    return (
        <div className={cn("flex items-center justify-between gap-3", ROW_HEIGHT_CLASS)}>
            <div className="flex min-w-0 flex-col gap-0.5">
                <label htmlFor={id} className={LABEL_CLASS}>
                    {label}
                </label>
                {description && (
                    <div className="grid text-xs text-wafuu-sumi-light">
                        <span
                            id={descriptionId}
                            className={cn(
                                "col-start-1 row-start-1",
                                status !== null && "invisible",
                            )}
                        >
                            {description}
                        </span>
                        {status !== null && (
                            <span className="col-start-1 row-start-1">{status}</span>
                        )}
                    </div>
                )}
            </div>
            <Switch
                id={id}
                aria-describedby={description ? descriptionId : undefined}
                checked={checked}
                onCheckedChange={onChange}
            />
        </div>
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
    layout,
}: Omit<StudyAnalysisSettingsProps, "open" | "isMobile" | "onOpenChange"> & {
    layout: SettingsLayout;
}): ReactElement {
    const [pending, setPending] = useState<{ change: ReadingChange; nodeId: string } | null>(null);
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
    const selectClass = cn("text-sm", layout === "rows" && "h-9 py-1");
    // 縦に並ぶ短い選択欄（スレッド数・指し手の表記）は、左端も揃える。
    const shortSelectClass = cn(selectClass, layout === "rows" && "w-44");
    const engineField = form.engines.length > 1 && (
        <Field label={t("study.analysisSettings.engineLabel")} layout={layout} wide>
            <NativeSelect
                aria-label={t("study.analysisSettings.engineLabel")}
                value={form.engineId}
                // 解析の準備中・実行中は切り替えさせない（切り替えると、その解析は止まる）。
                disabled={!canStart || fullAnalysisActive}
                onChange={(event) => form.onEngineIdChange(event.target.value)}
                className={selectClass}
            >
                {form.engines.map((engine) => (
                    <option key={engine.id} value={engine.id}>
                        {engine.label}
                    </option>
                ))}
            </NativeSelect>
        </Field>
    );
    // 外部エンジンは、そのエンジンに設定してある AI で読むので、AI は選ばせない。
    const aiField = !isExternalEngine && (
        <Field
            label={t("study.analysisSettings.aiLabel")}
            layout={layout}
            wide
            action={
                onOpenNnueLibrary && (
                    <button
                        type="button"
                        onClick={(event) => {
                            event.currentTarget.focus();
                            onOpenNnueLibrary();
                        }}
                        title={t("study.analysisSettings.addNnueButton")}
                        className={cn(
                            "text-xs text-wafuu-ai underline underline-offset-2 hover:text-wafuu-ai-light",
                            layout === "rows" ? "h-10 shrink-0 px-1" : "min-w-0 text-right",
                        )}
                    >
                        {layout === "rows"
                            ? t("study.analysisSettings.addNnueShortButton")
                            : t("study.analysisSettings.addNnueButton")}
                    </button>
                )
            }
        >
            <NativeSelect
                aria-label={t("study.analysisSettings.aiLabel")}
                value={toNnueSelectionValue(form.nnueSelection)}
                disabled={editingBlocked || fullAnalysisActive || (!canStart && !canConfirm)}
                onChange={(event) => {
                    changeReading({ ai: event.target.value });
                }}
                className={selectClass}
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
    );
    const choiceClass = layout === "rows" ? "gap-0.5 [@media(min-height:601px)]:gap-1" : undefined;
    const optionClass = layout === "rows" ? "min-h-9 min-w-9 px-1" : undefined;
    const timeField = (
        <Field label={t("study.analysisSettings.timePerMoveLabel")} layout={layout}>
            <ChoiceGroup
                disabled={editingBlocked || fullAnalysisActive}
                options={ANALYSIS_TIME_OPTIONS}
                value={form.settings.batchAnalysisTimeMs}
                onChange={(batchAnalysisTimeMs) => set({ batchAnalysisTimeMs })}
                size="sm"
                className={choiceClass}
                optionClassName={optionClass}
            />
        </Field>
    );
    const threadsField = threadOptions.length > 2 && (
        <Field label={t("study.analysisSettings.threadsLabel")} layout={layout}>
            <NativeSelect
                aria-label={t("study.analysisSettings.threadsLabel")}
                // 上限を超えて保存してある数（別の端末で選んだ数など）は、上限として見せる。
                value={String(clampStudyThreads(form.settings.studyThreads, maxThreads))}
                disabled={editingBlocked || fullAnalysisActive}
                onChange={(event) => {
                    const studyThreads = Number(event.target.value);
                    changeReading({ studyThreads });
                }}
                className={shortSelectClass}
            >
                {threadOptions.map((option) => (
                    <option key={option.value} value={option.value}>
                        {option.label}
                    </option>
                ))}
            </NativeSelect>
        </Field>
    );
    const columnClass = cn("flex min-w-0 flex-col", layout === "stack" ? "gap-4" : ROW_GAP_CLASS);
    return (
        <>
            {start !== undefined ? (
                <div className={columnClass}>
                    {engineField}
                    {aiField}
                    {timeField}
                    {threadsField}
                </div>
            ) : (
                <div
                    className={
                        layout === "rows"
                            ? cn("-my-2 grid gap-x-8 landscape-phone:grid-cols-2", ROW_GAP_CLASS)
                            : "grid grid-cols-2 gap-x-8"
                    }
                >
                    <div className={columnClass}>
                        {engineField}
                        {aiField}
                        {timeField}
                        <Field
                            label={t("study.analysisSettings.candidateCountLabel")}
                            layout={layout}
                        >
                            <ChoiceGroup
                                disabled={editingBlocked}
                                options={MULTI_PV_OPTIONS}
                                value={form.settings.deepMultiPv}
                                onChange={(deepMultiPv) => {
                                    changeReading({ deepMultiPv });
                                }}
                                size="sm"
                                className={choiceClass}
                                optionClassName={optionClass}
                            />
                        </Field>
                        {threadsField}
                    </div>
                    <div className={columnClass}>
                        <Field label={t("match.displaySettings.moveNotationLabel")} layout={layout}>
                            <MoveNotationSelect
                                className={layout === "rows" ? shortSelectClass : undefined}
                            />
                        </Field>
                        {passSetting && (
                            <SwitchField
                                label={t("study.analysisSettings.usePassLabel")}
                                description={t("study.analysisSettings.usePassDescription")}
                                status={
                                    passSetting.hiddenCount > 0
                                        ? t("study.analysisSettings.hiddenPassNotice", {
                                              count: passSetting.hiddenCount,
                                          })
                                        : null
                                }
                                checked={passSetting.enabled}
                                onChange={passSetting.onChange}
                            />
                        )}
                        {bookSetting && (
                            <SwitchField
                                label={t("study.analysisSettings.recordForBookLabel")}
                                description={t(
                                    "study.analysisSettings.recordForBookShortDescription",
                                )}
                                status={
                                    bookSetting.enabled
                                        ? t("study.analysisSettings.bookRecordingCount", {
                                              count: bookSetting.count,
                                          })
                                        : null
                                }
                                checked={bookSetting.enabled}
                                onChange={bookSetting.onChange}
                            />
                        )}
                        {arrowSetting && (
                            <SwitchField
                                label={t("study.candidates.showArrowsButton")}
                                description={t("study.analysisSettings.showArrowsHelp")}
                                checked={arrowSetting.enabled}
                                onChange={arrowSetting.onChange}
                            />
                        )}
                        {verdictSetting && (
                            <SwitchField
                                label={t("study.analysisSettings.showVerdictLabel")}
                                description={t("study.analysisSettings.showVerdictHelp")}
                                checked={verdictSetting.enabled}
                                onChange={verdictSetting.onChange}
                            />
                        )}
                    </div>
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
                        <AlertDialogCancel>{t("common.dismissButton")}</AlertDialogCancel>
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
        </>
    );
}

/** 始められない理由か、始めるときの注意。どれも無ければ null。 */
function startNote({ reason, stopsReading, count }: StudyFullAnalysisStart): string | null {
    if (reason) return reason;
    if (count === 0) return t("study.analysisSettings.allAnalyzedNotice");
    return stopsReading && count ? t("study.analysisSettings.fullRunPausesDescription") : null;
}

/**
 * 設定の下端に添える文。開いている間に全体の解析が終わっても高さが変わらないよう、長い方の文の
 * 場所を残す。
 */
function SettingsNote({ fullAnalysisActive }: { fullAnalysisActive: boolean }): ReactElement {
    const [wasLocked, setWasLocked] = useState(fullAnalysisActive);
    if (fullAnalysisActive && !wasLocked) setWasLocked(true);
    if (!wasLocked) return <p>{t("study.analysisSettings.savedImmediatelyNotice")}</p>;
    return (
        <div className="grid">
            <span className="invisible col-start-1 row-start-1" aria-hidden="true">
                {t("study.analysisSettings.fullRunLockedNotice")}
            </span>
            <p role="status" className="col-start-1 row-start-1">
                {fullAnalysisActive
                    ? t("study.analysisSettings.fullRunLockedNotice")
                    : t("study.analysisSettings.unlockedNotice")}
            </p>
        </div>
    );
}

function StartButton({ start }: { start: StudyFullAnalysisStart }): ReactElement {
    return (
        <Button
            type="button"
            data-full-analysis-start=""
            onClick={start.onStart}
            disabled={start.disabled || !start.count}
        >
            {start.count === null
                ? t("study.analysisSettings.countingPositionsLabel")
                : start.count === 0
                  ? t("study.analysisSettings.noPositionsLabel")
                  : t("study.analysisSettings.analyzePositionsButton", { count: start.count })}
        </Button>
    );
}

export function StudyAnalysisSettings({
    open,
    onOpenChange,
    isMobile,
    returnFocusId,
    ...props
}: StudyAnalysisSettingsProps): ReactElement {
    const { start, fullAnalysisActive = false } = props;
    const title = start
        ? t("study.analysisSettings.startTitle")
        : t("study.analysisSettings.title");
    const description = start
        ? t("study.analysisSettings.startDescription")
        : t("study.analysisSettings.description");
    const isLandscape = useIsLandscapePhone();
    const startNotice = start && startNote(start);
    const note = start ? (
        // 時間を変えると注意が出入りするので、2 行ぶんの場所を空けておき、選んだボタンを動かさない。
        <div className="min-h-8">{startNotice && <p role="note">{startNotice}</p>}</div>
    ) : isLandscape && !fullAnalysisActive ? undefined : (
        // 横に倒した画面では、項目を送らずに全部見せるため、いつも同じ注記は出さない。
        <SettingsNote fullAnalysisActive={fullAnalysisActive} />
    );
    if (isMobile) {
        return (
            <BottomSheet
                open={open}
                onOpenChange={onOpenChange}
                title={title}
                description={description}
                height="auto"
                // 項目の数が決まっているので、低い画面では画面いっぱいまで使い、送らずに全部見せる。
                className="gap-0 [@media(max-height:700px)]:max-h-[100vh] supports-[height:1dvh]:[@media(max-height:700px)]:max-h-[100dvh]"
                footer={start && <StartButton start={start} />}
                footerNote={note}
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
                <SettingsBody {...props} layout="rows" />
            </BottomSheet>
        );
    }
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent
                className={
                    start ? "w-[min(420px,calc(100%-24px))]" : "w-[min(680px,calc(100%-24px))]"
                }
                hasDescription
                // 開いたボタンが Radix の Trigger ではないので、閉じたら自分で戻す。
                onCloseAutoFocus={(event) => {
                    const target = returnFocusId ? document.getElementById(returnFocusId) : null;
                    if (!target) return;
                    event.preventDefault();
                    target.focus();
                }}
            >
                <DialogHeader>
                    <DialogTitle>{title}</DialogTitle>
                    <DialogDescription className={start ? undefined : "sr-only"}>
                        {description}
                    </DialogDescription>
                </DialogHeader>
                <DialogBody>
                    <SettingsBody {...props} layout="stack" />
                </DialogBody>
                {start ? (
                    <div className="flex flex-col gap-3">
                        <div className="text-xs text-wafuu-sumi-light">{note}</div>
                        <DialogFooter>
                            <Button
                                type="button"
                                variant="outline"
                                onClick={() => onOpenChange(false)}
                            >
                                {t("common.dismissButton")}
                            </Button>
                            <StartButton start={start} />
                        </DialogFooter>
                    </div>
                ) : (
                    <DialogFooter className="sm:items-center">
                        <div className="min-w-0 flex-1 text-xs text-wafuu-sumi-light">{note}</div>
                        <Button
                            type="button"
                            variant="secondary"
                            onClick={() => onOpenChange(false)}
                        >
                            {t("common.closeButton")}
                        </Button>
                    </DialogFooter>
                )}
            </DialogContent>
        </Dialog>
    );
}
