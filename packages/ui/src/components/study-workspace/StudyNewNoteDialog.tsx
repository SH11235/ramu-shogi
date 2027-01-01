import {
    clampStudyTitle,
    copyStudyDocument,
    generateStudyId,
    STUDY_LIMITS,
    StudyCopyError,
    type StudyCopyRange,
    type StudyCopySummary,
    type StudyDocument,
    summarizeStudyCopy,
} from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { type SimpleMessageId, t, tRich } from "@shogi/i18n";
import type { ReactElement, RefObject } from "react";
import { useEffect, useId, useRef, useState } from "react";
import { Button } from "../button";
import {
    Dialog,
    DialogBody,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from "../dialog";
import { SteadyLabel } from "../steady-label";
import { StudyDialogActions, StudyImportDialogForm } from "./StudyImportDialog";
import { type StudyImportOperation, useStudyKifuImport } from "./StudyImportForm";
import { StudyCreationCancelledError } from "./studyEntry";
import { studyErrorText } from "./studyErrorText";
import type { StudyKifuSource } from "./studyImport";

type NewNoteTab = "note" | "import";

export interface StudyNewNoteOptions {
    /** いまもモーダルが開いていて、作ったノートを開いてよいか。 */
    shouldOpen: () => boolean;
}

interface StudyNewNoteDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    doc: StudyDocument;
    /** いま見ている局面。 */
    nodeId: string;
    /** 表示中の手順（ルートから末端まで）。 */
    line: readonly string[];
    /** いまの局面の手数と指し手（「23手目 ☗2六歩(27)」、開始局面なら「開始局面」）。 */
    positionTitle: string;
    /**
     * 写した文書を新しいノートとして保存して開く。失敗時は例外を投げると、その文言を出す。
     * 保存し終えたときに `shouldOpen()` が false なら（その間にモーダルを閉じた）、開かない。
     */
    onCreateFromNote: (doc: StudyDocument, options: StudyNewNoteOptions) => Promise<void>;
    /**
     * 読んだ棋譜・局面で新しいノートを作って開く。`shouldOpen` は `onCreateFromNote` と同じで、保存を
     * 始める直前にも確かめる（false なら `StudyCreationCancelledError` を投げて保存しない）。
     */
    onImport: (source: StudyKifuSource, options: StudyNewNoteOptions) => Promise<void>;
    /** 棋譜を読む代わりに、局面を自分で並べる画面へ移る。渡さなければ出さない。 */
    onSetUpPosition?: () => void;
    /** 作ったノートがどこに保存されるかの説明。 */
    storageNote?: string;
    /** 閉じたときにフォーカスを戻す先（メニューの中から開いたとき、開く前の項目は消えている）。 */
    fallbackFocusId?: string;
}

const TABS: ReadonlyArray<{ id: NewNoteTab; label: SimpleMessageId }> = [
    { id: "note", label: "study.newNote.copyTab" },
    { id: "import", label: "study.newNote.importTab" },
];

export function StudyNewNoteDialog({
    open,
    onOpenChange,
    fallbackFocusId,
    ...bodyProps
}: StudyNewNoteDialogProps): ReactElement {
    // 作っている間の印は、閉じても消えないここに持つ（閉じて開き直しても、保存を待たずに別のノートを
    // 作り始めさせない）。保存が止まっても閉じられるよう、閉じること自体は止めない。
    const [operation, setOperation] = useState<StudyImportOperation | "copy" | null>(null);
    // 作れなかった理由も、開き直したフォームに出せるようここに持つ。
    const [createError, setCreateError] = useState<string | null>(null);
    const [importError, setImportError] = useState<string | null>(null);
    const opener = useRef<HTMLElement | null>(null);
    // 閉じた回数。開いている間の中身は開いたときの回数を覚えておき、違っていれば（閉じられた）、
    // 読み終えた棋譜を保存しない・作ったノートを開かない。
    const closedCount = useRef(0);
    useEffect(() => {
        if (!open) closedCount.current += 1;
    }, [open]);
    // モーダルごと消えた（別の画面へ移った・ログインが切れた）ときも、閉じたのと同じに扱う。
    useEffect(
        () => () => {
            closedCount.current += 1;
        },
        [],
    );
    return (
        <Dialog
            open={open}
            onOpenChange={(next) => {
                if (!next && operation === null) {
                    setCreateError(null);
                    setImportError(null);
                }
                onOpenChange(next);
            }}
        >
            <DialogContent
                // 高さ 600px 以下では、余白を詰めて全部の選択肢を送らずに見せる。
                className="max-h-[calc(100dvh-24px)] w-[min(720px,calc(100%-24px))] gap-3 max-sm:p-4 [@media(max-height:640px)]:max-h-[calc(100dvh-8px)] [@media(max-height:640px)]:gap-2 [@media(max-height:640px)]:p-3"
                hasDescription
                // 開くボタンは Radix の Trigger ではないので、閉じたら開く前のフォーカスへ戻す。
                onOpenAutoFocus={() => {
                    opener.current =
                        document.activeElement instanceof HTMLElement
                            ? document.activeElement
                            : null;
                }}
                onCloseAutoFocus={(event) => {
                    const target =
                        (fallbackFocusId ? document.getElementById(fallbackFocusId) : null) ??
                        (opener.current?.isConnected ? opener.current : null);
                    if (!target) return;
                    event.preventDefault();
                    target.focus();
                }}
            >
                <DialogHeader>
                    <DialogTitle>{t("study.newNote.title")}</DialogTitle>
                    <DialogDescription className="sr-only">
                        {t("study.newNote.description")}
                    </DialogDescription>
                </DialogHeader>
                <NewNoteBody
                    {...bodyProps}
                    closedCount={closedCount}
                    operation={operation}
                    onOperationChange={setOperation}
                    createError={createError}
                    onCreateErrorChange={setCreateError}
                    importError={importError}
                    onImportErrorChange={setImportError}
                    onDone={() => onOpenChange(false)}
                />
            </DialogContent>
        </Dialog>
    );
}

/** モーダルの中身。閉じるとアンマウントされるので、開くたびに最初の面・既定の選び方から始まる。 */
function NewNoteBody({
    onSetUpPosition,
    storageNote,
    onImport,
    operation,
    onOperationChange,
    createError,
    onCreateErrorChange,
    importError,
    onImportErrorChange,
    closedCount,
    onDone,
    ...noteProps
}: Omit<StudyNewNoteDialogProps, "open" | "onOpenChange" | "fallbackFocusId"> & {
    operation: StudyImportOperation | "copy" | null;
    onOperationChange: (operation: StudyImportOperation | "copy" | null) => void;
    createError: string | null;
    onCreateErrorChange: (error: string | null) => void;
    importError: string | null;
    onImportErrorChange: (error: string | null) => void;
    closedCount: RefObject<number>;
    onDone: () => void;
}): ReactElement {
    const [openedAt] = useState(() => closedCount.current);
    const shouldOpen = (): boolean => closedCount.current === openedAt;
    // 取り込みに失敗していれば、理由の出る面から始める（閉じている間に失敗したときも見えるように）。
    const busy = operation !== null;
    const importOperation = operation === "copy" ? null : operation;
    const [tab, setTab] = useState<NewNoteTab>(importOperation || importError ? "import" : "note");
    useEffect(() => {
        if (importError) setTab("import");
    }, [importError]);
    const tabsId = useId();
    const tabRefs = useRef<Record<NewNoteTab, HTMLButtonElement | null>>({
        note: null,
        import: null,
    });
    const moveTab = (step: number): void => {
        const index = TABS.findIndex((item) => item.id === tab);
        const next = TABS[(index + step + TABS.length) % TABS.length].id;
        setTab(next);
        tabRefs.current[next]?.focus();
    };
    const importControl = useStudyKifuImport({
        onImport: async (source) => {
            // ファイルを読んでいる間に閉じられたら、作らない。
            if (!shouldOpen()) return;
            try {
                await onImport(source, { shouldOpen });
            } catch (error) {
                // 棋譜を確かめている間に閉じられて、保存をやめた。
                if (error instanceof StudyCreationCancelledError) return;
                throw error;
            }
            if (shouldOpen()) onDone();
        },
        activeOperation: importOperation,
        onOperationChange,
        busy,
        error: importError,
        onErrorChange: onImportErrorChange,
    });
    return (
        <>
            <div
                role="tablist"
                aria-label={t("study.newNote.methodTabsLabel")}
                className="flex shrink-0 overflow-hidden rounded-md border border-wafuu-border"
            >
                {TABS.map((item) => (
                    <button
                        key={item.id}
                        ref={(element) => {
                            tabRefs.current[item.id] = element;
                        }}
                        type="button"
                        role="tab"
                        id={`${tabsId}-${item.id}`}
                        aria-selected={tab === item.id}
                        aria-controls={`${tabsId}-${item.id}-panel`}
                        tabIndex={tab === item.id ? 0 : -1}
                        disabled={busy && tab !== item.id}
                        onClick={() => setTab(item.id)}
                        onKeyDown={(event) => {
                            if (busy) return;
                            if (event.key === "ArrowRight") moveTab(1);
                            else if (event.key === "ArrowLeft") moveTab(-1);
                            else return;
                            event.preventDefault();
                        }}
                        className={cn(
                            "flex-1 border-r border-wafuu-border px-2 py-2 text-sm text-wafuu-sumi-light [@media(max-height:640px)]:py-1.5 transition-colors last:border-r-0 hover:bg-muted/60 focus-visible:relative focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
                            tab === item.id &&
                                "bg-wafuu-kin/20 font-bold text-wafuu-sumi hover:bg-wafuu-kin/20",
                        )}
                    >
                        {t(item.label)}
                    </button>
                ))}
            </div>
            {/* 2 つの面を同じ場所に重ね、箱の高さを大きい方で決める（切り替えても見出しと決定の行を動かさない）。 */}
            <div className="grid min-h-0 flex-1 grid-cols-1 grid-rows-[minmax(0,1fr)]">
                {TABS.map(({ id }) => (
                    <div
                        key={id}
                        role="tabpanel"
                        id={`${tabsId}-${id}-panel`}
                        aria-labelledby={`${tabsId}-${id}`}
                        inert={tab !== id}
                        style={tab === id ? undefined : { visibility: "hidden" }}
                        className="col-start-1 row-start-1 flex min-h-0 min-w-0 flex-col"
                    >
                        {id === "note" ? (
                            <FromNoteForm
                                {...noteProps}
                                shouldOpen={shouldOpen}
                                busy={busy}
                                copying={operation === "copy"}
                                onBusyChange={(copying) => {
                                    if (copying) onImportErrorChange(null);
                                    onOperationChange(copying ? "copy" : null);
                                }}
                                error={createError}
                                onErrorChange={onCreateErrorChange}
                                onDone={onDone}
                            />
                        ) : (
                            <StudyImportDialogForm
                                control={importControl}
                                submitLabel={t("study.newNote.submitButton")}
                            >
                                {onSetUpPosition && (
                                    <Button
                                        type="button"
                                        variant="outline"
                                        disabled={busy}
                                        onClick={onSetUpPosition}
                                        className="shrink-0 max-sm:px-3 landscape-phone:px-3"
                                    >
                                        {t("study.create.setUpPositionButton")}
                                    </Button>
                                )}
                                {storageNote && (
                                    <p className="line-clamp-2 min-w-0 text-xs text-wafuu-sumi-light">
                                        {storageNote}
                                    </p>
                                )}
                            </StudyImportDialogForm>
                        )}
                    </div>
                ))}
            </div>
        </>
    );
}

/** 元の表題に範囲の印を付ける。長い表題は、印が切り詰めで落ちないよう元の表題の側を削る。 */
function defaultTitle(title: string, suffix: string): string {
    const room = STUDY_LIMITS.titleLength - Array.from(suffix).length;
    return `${Array.from(clampStudyTitle(title)).slice(0, room).join("")}${suffix}`;
}

const RANGE_TITLE_SUFFIX: Record<StudyCopyRange, (ply: number) => string> = {
    upto: (ply) =>
        ply === 0
            ? t("study.newNote.startTitleSuffix")
            : t("study.newNote.throughMoveTitleSuffix", { ply }),
    all: () => t("study.newNote.copyTitleSuffix"),
    here: (ply) =>
        ply === 0
            ? t("study.newNote.fromStartTitleSuffix")
            : t("study.newNote.fromMoveTitleSuffix", { ply }),
};

function FromNoteForm({
    doc,
    nodeId,
    line,
    positionTitle,
    onCreateFromNote,
    shouldOpen,
    busy,
    copying,
    onBusyChange,
    error,
    onErrorChange: setError,
    onDone,
}: Omit<
    StudyNewNoteDialogProps,
    "open" | "onOpenChange" | "onImport" | "onSetUpPosition" | "storageNote" | "fallbackFocusId"
> & {
    shouldOpen: () => boolean;
    busy: boolean;
    copying: boolean;
    onBusyChange: (busy: boolean) => void;
    error: string | null;
    onErrorChange: (error: string | null) => void;
    onDone: () => void;
}): ReactElement {
    const [range, setRange] = useState<StudyCopyRange>("upto");
    const [includeVariations, setIncludeVariations] = useState(true);
    const [includeAnalysis, setIncludeAnalysis] = useState(true);
    const [editedTitle, setEditedTitle] = useState<string | null>(null);
    const radioName = useId();
    const selection = { nodeId, line, range, includeVariations };
    const summary = summarizeStudyCopy(doc, selection);
    const ply = summary.currentPly;
    const title = editedTitle ?? defaultTitle(doc.title, RANGE_TITLE_SUFFIX[range](ply));
    const here =
        ply === 0 ? t("study.position.startLabel") : t("study.newNote.moveNumberLabel", { ply });

    const create = async (): Promise<void> => {
        if (busy) return;
        onBusyChange(true);
        setError(null);
        try {
            const copied = copyStudyDocument(doc, {
                ...selection,
                id: generateStudyId(),
                title,
                includeAnalysis,
            });
            await onCreateFromNote(copied, { shouldOpen });
            if (shouldOpen()) onDone();
        } catch (failure) {
            setError(
                failure instanceof StudyCopyError
                    ? t(
                          failure.code === "positionMissing"
                              ? "core.studyCopy.positionMissingError"
                              : "core.studyCopy.positionUnplayableError",
                      )
                    : studyErrorText(failure, t("study.newNote.createError")),
            );
        } finally {
            onBusyChange(false);
        }
    };

    const ranges: Array<{ id: StudyCopyRange; label: string; note: string }> = [
        {
            id: "upto",
            label: t("study.newNote.throughPositionOption"),
            note:
                ply === 0
                    ? t("study.newNote.throughRootDescription")
                    : t("study.newNote.throughPositionDescription", { position: positionTitle }),
        },
        {
            id: "all",
            label: t("study.newNote.entireNoteOption"),
            note: t("study.newNote.entireNoteDescription"),
        },
        {
            id: "here",
            label: t("study.newNote.positionOnlyOption"),
            note: t("study.newNote.positionOnlyDescription", { position: here }),
        },
    ];
    const variationsDisabled = range === "here";

    return (
        <form
            className="flex min-h-0 flex-1 flex-col gap-3 [@media(max-height:640px)]:gap-2"
            onSubmit={(event) => {
                event.preventDefault();
                void create();
            }}
        >
            <DialogBody className="grid content-start gap-4 sm:grid-cols-2 [@media(max-height:640px)]:gap-2 landscape-phone:gap-4">
                <fieldset className="m-0 flex min-w-0 flex-col gap-1.5 border-0 p-0 [@media(max-height:640px)]:gap-1">
                    <legend className={LEGEND_CLASS}>{t("study.newNote.extentLegend")}</legend>
                    {ranges.map((option) => (
                        <label
                            key={option.id}
                            className={cn(
                                "flex cursor-pointer items-start gap-2.5 rounded-md border px-3 py-2 text-sm [@media(max-height:640px)]:py-1",
                                range === option.id
                                    ? "border-wafuu-sumi bg-wafuu-washi-warm ring-1 ring-inset ring-wafuu-sumi"
                                    : "border-wafuu-border hover:bg-wafuu-washi-warm",
                            )}
                        >
                            <input
                                type="radio"
                                name={radioName}
                                className="mt-1 accent-wafuu-sumi"
                                checked={range === option.id}
                                onChange={() => setRange(option.id)}
                            />
                            <span className="flex min-w-0 flex-col">
                                <span className="font-medium text-wafuu-sumi">{option.label}</span>
                                <span className="text-xs text-wafuu-sumi-light">{option.note}</span>
                            </span>
                        </label>
                    ))}
                </fieldset>

                <div className="flex min-w-0 flex-col gap-4">
                    <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
                        <legend className={LEGEND_CLASS}>
                            {t("study.newNote.contentsLegend")}
                        </legend>
                        <label
                            className={cn(
                                "flex items-start gap-2 text-sm",
                                variationsDisabled
                                    ? "cursor-not-allowed text-wafuu-sumi-light"
                                    : "cursor-pointer text-wafuu-sumi",
                            )}
                        >
                            <input
                                type="checkbox"
                                className="mt-1 accent-wafuu-sumi"
                                checked={includeVariations && !variationsDisabled}
                                disabled={variationsDisabled}
                                onChange={(event) => setIncludeVariations(event.target.checked)}
                            />
                            <span className="flex min-w-0 flex-col">
                                {t("study.newNote.includeVariationsLabel")}
                                <SteadyHint
                                    candidates={[
                                        t("study.newNote.noMovesHint"),
                                        t("study.newNote.earlierVariationsHint"),
                                        t("study.newNote.allVariationsHint"),
                                        noVariationsText("upto"),
                                        noVariationsText("all"),
                                    ]}
                                >
                                    {variationsDisabled
                                        ? t("study.newNote.noMovesHint")
                                        : includeVariations && includedVariations(summary) === 0
                                          ? noVariationsText(range)
                                          : range === "upto"
                                            ? t("study.newNote.earlierVariationsHint")
                                            : t("study.newNote.allVariationsHint")}
                                </SteadyHint>
                            </span>
                        </label>
                        <label className="flex cursor-pointer items-start gap-2 text-sm text-wafuu-sumi">
                            <input
                                type="checkbox"
                                className="mt-1 accent-wafuu-sumi"
                                checked={includeAnalysis}
                                onChange={(event) => setIncludeAnalysis(event.target.checked)}
                            />
                            <span className="flex min-w-0 flex-col">
                                {t("study.newNote.includeAnalysisLabel")}
                                <SteadyHint
                                    candidates={[
                                        t("study.newNote.positionAnalysisHint"),
                                        t("study.newNote.lineAnalysisHint"),
                                    ]}
                                >
                                    {range === "here"
                                        ? t("study.newNote.positionAnalysisHint")
                                        : t("study.newNote.lineAnalysisHint")}
                                </SteadyHint>
                            </span>
                        </label>
                    </fieldset>

                    <CopyDiagram summary={summary} range={range} />
                    <p className="sr-only">
                        {tRich("study.newNote.contentsSummary", {
                            label: (chunks) => <span key="label">{chunks}</span>,
                            contents: describeCopy(
                                summary,
                                range,
                                includeVariations,
                                includeAnalysis,
                            ),
                        })}
                    </p>
                </div>
            </DialogBody>

            <StudyDialogActions
                lead={
                    <label className="flex min-w-0 flex-1 items-center gap-2 text-sm">
                        <span className="shrink-0 text-xs text-wafuu-sumi-light">
                            {t("study.newNote.titleLabel")}
                        </span>
                        <input
                            type="text"
                            aria-label={t("study.newNote.titleInputLabel")}
                            value={title}
                            onChange={(event) => setEditedTitle(event.target.value)}
                            className="h-10 min-w-0 flex-1 rounded-md border border-wafuu-border bg-background px-3 text-base text-wafuu-sumi focus:outline-none focus:ring-2 focus:ring-ring md:text-sm"
                        />
                    </label>
                }
                message={
                    // 失敗の理由が出入りしても「ノートを作る」が動かないよう、場所を取っておく。
                    <div className="grid min-h-8 content-center">
                        <p
                            role={error ? "alert" : undefined}
                            title={error ?? undefined}
                            className="line-clamp-2 text-xs text-destructive"
                        >
                            {error}
                        </p>
                    </div>
                }
                submit={
                    <Button type="submit" disabled={busy || title.trim() === ""}>
                        <SteadyLabel label={t("study.newNote.submitButton")}>
                            {copying && t("study.newNote.creatingLabel")}
                        </SteadyLabel>
                    </Button>
                }
            />
        </form>
    );
}

const LEGEND_CLASS = "mb-1.5 p-0 text-xs text-wafuu-sumi-light [@media(max-height:640px)]:sr-only";

/** 選び方で替わる説明。いちばん長い文の高さを取り、選び直しても下の行を動かさない。 */
function SteadyHint({
    candidates,
    children,
}: {
    candidates: readonly string[];
    children: string;
}): ReactElement {
    return (
        <span className="grid text-xs text-wafuu-sumi-light">
            {candidates
                .filter((text) => text !== children)
                .map((text) => (
                    <span
                        key={text}
                        aria-hidden="true"
                        className="invisible col-start-1 row-start-1"
                    >
                        {text}
                    </span>
                ))}
            <span className="col-start-1 row-start-1">{children}</span>
        </span>
    );
}

const includedVariations = ({ variationsBefore, variationsAfter }: StudyCopySummary): number =>
    variationsBefore.included + variationsAfter.included;

/** 「変化も入れる」に印があっても、その範囲に変化が無いときの説明。 */
const noVariationsText = (range: Exclude<StudyCopyRange, "here">): string =>
    range === "upto"
        ? t("study.create.noVariationsBeforeMessage")
        : t("study.create.noVariationsInNoteMessage");

/** 「入るもの」の文。図と同じことを言葉で言う（図を見られない読み上げにも届く）。 */
function describeCopy(
    summary: StudyCopySummary,
    range: StudyCopyRange,
    includeVariations: boolean,
    includeAnalysis: boolean,
): string {
    const here =
        summary.currentPly === 0
            ? t("study.position.startLabel")
            : t("study.newNote.moveNumberLabel", { ply: summary.currentPly });
    const parts: string[] = [];
    if (range === "here") {
        parts.push(t("study.newNote.rootSummary", { position: here }));
    } else if (summary.plies === 0) {
        parts.push(t("study.position.startLabel"));
    } else {
        parts.push(t("study.newNote.lineSummary", { ply: summary.plies }));
    }
    if (range !== "here") {
        const count = includedVariations(summary);
        if (!includeVariations) {
            parts.push(t("study.newNote.excludeVariationsSummary"));
        } else if (count === 0) {
            parts.push(noVariationsText(range));
        } else if (range === "upto") {
            parts.push(
                t("study.newNote.earlierVariationsSummary", {
                    position: here,
                    count,
                }),
            );
        } else {
            parts.push(t("study.newNote.allVariationsSummary", { count }));
        }
    }
    parts.push(
        includeAnalysis
            ? t("study.newNote.includeAnalysisSummary")
            : t("study.newNote.excludeAnalysisSummary"),
    );
    return t("study.newNote.summarySentence", {
        contents: parts.join(t("study.newNote.summarySeparator")),
    });
}

/**
 * 入る手順の図。本譜を開始局面・いまの局面・表示中の手順の末端の 3 点で描き、いまの局面より手前・先で
 * 分かれる変化を枝で描く。入るところを金、入らないところを薄い線にする。
 *
 * 文字が実寸に近い大きさで出るよう、描く幅を置き場所の幅（約 300px）に合わせる。2 つの枝は、文言が長くても
 * 重ならないよう段を変える。
 */
function CopyDiagram({
    summary,
    range,
}: {
    summary: StudyCopySummary;
    range: StudyCopyRange;
}): ReactElement {
    const { currentPly, linePlies, variationsBefore, variationsAfter } = summary;
    const width = 300;
    const startX = 12;
    const endX = width - startX;
    const mainY = 32;
    const showsBefore = currentPly > 0 && variationsBefore.total > 0;
    const showsAfter = variationsAfter.total > 0;
    const laterY = 66;
    const earlierY = showsAfter ? laterY + 36 : laterY;
    const height = showsBefore ? earlierY + 28 : showsAfter ? laterY + 28 : 60;
    const hasBefore = currentPly > 0;
    const hasAfter = linePlies > currentPly;
    const currentX = !hasBefore ? startX : hasAfter ? width / 2 : endX;
    const on = "stroke-wafuu-kin";
    const off = "stroke-border";
    const dot = (included: boolean) => (included ? "fill-wafuu-kin" : "fill-muted");
    const beforeIn = range !== "here";
    const afterIn = range === "all";
    const branch = (
        fromX: number,
        y: number,
        anchor: "start" | "end",
        count: number,
        included: boolean,
        label: string,
    ) => (
        <g>
            <path
                d={`M${fromX} ${mainY} L${fromX + 20} ${y} H${fromX + 80}`}
                className={cn("fill-none", included ? on : off)}
                strokeWidth={included ? 4 : 2}
                strokeLinecap="round"
                strokeLinejoin="round"
            />
            <circle cx={fromX + 80} cy={y} r={5} className={dot(included)} />
            <text
                x={anchor === "start" ? startX : endX}
                y={y + 20}
                textAnchor={anchor}
                className="fill-wafuu-sumi-light text-sm"
            >
                {t("study.newNote.branchCountLabel", { count, location: label })}
            </text>
        </g>
    );
    return (
        <figure className="m-0 max-sm:hidden landscape-phone:hidden rounded-md border border-wafuu-border bg-background p-2">
            <svg
                viewBox={`0 0 ${width} ${height}`}
                className="block h-auto w-full"
                aria-hidden="true"
            >
                {hasBefore && (
                    <line
                        x1={startX}
                        y1={mainY}
                        x2={currentX}
                        y2={mainY}
                        className={beforeIn ? on : off}
                        strokeWidth={beforeIn ? 4 : 2}
                        strokeLinecap="round"
                    />
                )}
                {hasAfter && (
                    <line
                        x1={currentX}
                        y1={mainY}
                        x2={endX}
                        y2={mainY}
                        className={afterIn ? on : off}
                        strokeWidth={afterIn ? 4 : 2}
                        strokeLinecap="round"
                    />
                )}
                {showsBefore &&
                    branch(
                        (startX + Math.min(currentX, width / 2)) / 2 - 24,
                        earlierY,
                        "start",
                        variationsBefore.total,
                        variationsBefore.included > 0,
                        t("study.newNote.earlierBranchesLabel"),
                    )}
                {showsAfter &&
                    branch(
                        hasAfter
                            ? (Math.max(currentX, width / 2) + endX) / 2 - 24
                            : Math.max(currentX - 80, startX),
                        laterY,
                        "end",
                        variationsAfter.total,
                        variationsAfter.included > 0,
                        t("study.newNote.laterBranchesLabel"),
                    )}
                {hasBefore && <circle cx={startX} cy={mainY} r={6} className={dot(beforeIn)} />}
                {hasAfter && <circle cx={endX} cy={mainY} r={6} className={dot(afterIn)} />}
                <circle
                    cx={currentX}
                    cy={mainY}
                    r={7}
                    className={cn(dot(true), "stroke-wafuu-sumi")}
                    strokeWidth={2.5}
                />
                <text
                    x={currentX}
                    y={mainY - 16}
                    textAnchor={
                        currentX === startX ? "start" : currentX === endX ? "end" : "middle"
                    }
                    className="fill-wafuu-sumi text-sm"
                >
                    {t("study.newNote.selectedPositionLabel")}
                </text>
                {hasBefore && (
                    <text
                        x={startX - 6}
                        y={mainY + 22}
                        textAnchor="start"
                        className="fill-wafuu-sumi-light text-sm"
                    >
                        {t("study.newNote.rootMarker")}
                    </text>
                )}
                {hasAfter && (
                    <text
                        x={endX}
                        y={mainY + 22}
                        textAnchor="end"
                        className="fill-wafuu-sumi-light text-sm"
                    >
                        {t("study.newNote.moveNumberLabel", { ply: linePlies })}
                    </text>
                )}
            </svg>
        </figure>
    );
}
