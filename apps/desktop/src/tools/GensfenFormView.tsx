import type { NnueMeta } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { formatDateTime, type SimpleMessageId, t } from "@shogi/i18n";
import {
    Button,
    ChoiceGroup,
    Input,
    NativeSelect,
    PAGE_TITLE_CLASS,
    SECTION_TITLE_CLASS,
} from "@shogi/ui";
import { type ReactElement, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { CONTROL_CLASS, PathInput, SET_CLASS, UNSET_CLASS } from "./ArgField";
import type { ArgSpec, JobDetail, ToolDescribe, ToolValues } from "./api";
import { useToolsRuntime } from "./client";
import { EvaluatorSelect } from "./EvaluatorSelect";
import { errorText } from "./errorText";
import { FieldRow } from "./FieldRow";
import { activeArgs, resumeArgValues } from "./formModel";
import {
    buildGensfenValues,
    type GensfenBackend,
    type GensfenDraft,
    type GensfenProblemCode,
    type GensfenThink,
    gensfenDraftFromValues,
    gensfenExtraArgs,
    gensfenFolderName,
} from "./gensfenModel";
import { groupIssues, warningViews } from "./issueText";
import type { ToolFormRequest } from "./JobDetailView";
import { JobSettings } from "./JobSettings";
import { jobKind } from "./jobState";
import { childPath, isBundledEngine, parentPath } from "./matchModel";
import { PreflightPanel } from "./PreflightPanel";
import { NarrowRunBar, RunConfirmDialog } from "./RunControl";
import { ToolForm } from "./ToolForm";
import { jumpToArg, ToolFormView } from "./ToolFormView";
import { toolDisplayName } from "./toolCatalog";
import { engineChoiceLabel, useEngineChoices } from "./useEngineChoices";
import { useEvaluatorResources } from "./useEvaluatorResources";
import { useJobLauncher } from "./useJobLauncher";

const TOOL_NAME = "gensfen";
/** 出力先の lock が残っていて始められなかったときに、ツールが標準エラーに出す文。 */
const LOCKED_LOG_TEXT = "is locked by another gensfen process";
const LOG_TAIL_BYTES = 16_384;

const EVALUATOR_PROBLEMS: Partial<Record<GensfenProblemCode, SimpleMessageId>> = {
    nnue_missing: "desktop.toolsMatch.nnueMissingProblem",
    nnue_settings: "desktop.toolsMatch.nnueSettingsProblem",
    coeff_missing: "desktop.toolsMatch.coeffMissingProblem",
    engine_options_invalid: "desktop.toolsMatch.optionInvalidProblem",
};
const OUT_DIR_PROBLEMS: Partial<Record<GensfenProblemCode, SimpleMessageId>> = {
    out_dir_relative: "desktop.toolsData.outputRelativeProblem",
};

function problemTexts(
    problems: readonly GensfenProblemCode[],
    table: Partial<Record<GensfenProblemCode, SimpleMessageId>>,
): string[] {
    return problems.flatMap((code) => {
        const id = table[code];
        return id ? [t(id)] : [];
    });
}

function Section({ title, children }: { title: string; children: ReactNode }): ReactElement {
    return (
        <section className="flex flex-col">
            <h2 className={cn(SECTION_TITLE_CLASS, "border-b border-border pb-1.5")}>{title}</h2>
            <div className="flex flex-col pt-1.5">{children}</div>
        </section>
    );
}

function Figure({
    label,
    value,
    placeholder,
    unit,
    decimal = false,
    onChange,
}: {
    label: string;
    value: string;
    placeholder: string;
    unit?: string;
    decimal?: boolean;
    onChange: (value: string) => void;
}): ReactElement {
    return (
        <>
            <Input
                value={value}
                aria-label={label}
                placeholder={placeholder}
                inputMode={decimal ? "decimal" : "numeric"}
                spellCheck={false}
                onChange={(event) => onChange(event.target.value)}
                className={cn(
                    CONTROL_CLASS,
                    "w-32 font-mono tabular-nums placeholder:font-sans",
                    value === "" ? UNSET_CLASS : SET_CLASS,
                )}
            />
            {unit && <span className="shrink-0 text-xs text-wafuu-sumi-light">{unit}</span>}
        </>
    );
}

function shortDate(date: Date): string {
    return formatDateTime(date, {
        month: "numeric",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
    });
}

function TitleField({
    id,
    title,
    placeholder,
    onChange,
}: {
    id: string;
    title: string | null;
    placeholder: string;
    onChange: (title: string) => void;
}): ReactElement {
    return (
        <div className="flex flex-col gap-1 pb-1">
            <label htmlFor={id} className="text-xs text-wafuu-sumi-light">
                {t("desktop.toolsForm.titleLabel")}
            </label>
            <Input
                id={id}
                value={title ?? ""}
                placeholder={placeholder}
                onChange={(event) => onChange(event.target.value)}
                className="h-9 bg-background text-sm placeholder:text-wafuu-sumi-light/70"
            />
        </div>
    );
}

function Frame({
    onBack,
    resume,
    children,
}: {
    onBack: () => void;
    resume: boolean;
    children?: ReactNode;
}): ReactElement {
    return (
        <div className="flex flex-col gap-3">
            <div>
                <Button variant="outline" size="sm" onClick={onBack}>
                    {t("desktop.toolsForm.backButton")}
                </Button>
            </div>
            <header className="flex flex-col gap-1">
                <h1 className={PAGE_TITLE_CLASS}>{toolDisplayName(TOOL_NAME)}</h1>
                <p className="flex flex-wrap items-center gap-x-3 text-xs text-wafuu-sumi-light">
                    <span className="font-mono">{TOOL_NAME}</span>
                    {resume && <span>{t("desktop.toolsForm.resumeMessage")}</span>}
                </p>
            </header>
            {children}
        </div>
    );
}

interface GensfenFormViewProps {
    request: ToolFormRequest;
    onBack: () => void;
    onStarted: (jobId: string) => void;
}

/** 教師の生成の設定の画面。止めたジョブの続きからは、設定を変えられない確認の画面にする。 */
export function GensfenFormView(props: GensfenFormViewProps): ReactElement {
    return props.request.resume ? <GensfenResumeView {...props} /> : <GensfenNewView {...props} />;
}

interface Loaded {
    description: ToolDescribe;
    nnues: NnueMeta[];
    extraArgs: ArgSpec[];
    /** この画面で表せない設定だったときは null (汎用のフォームで開く)。 */
    draft: GensfenDraft | null;
    /** 出力先を、評価関数の名前から自動で付け直してよいか (利用者が自分で入れたら false)。 */
    outDirAuto: boolean;
    outBase: string | null;
}

function GensfenNewView({ request, onBack, onStarted }: GensfenFormViewProps): ReactElement {
    const { client, host, now } = useToolsRuntime();
    const engines = useEngineChoices();
    const titleId = useId();
    const [loaded, setLoaded] = useState<Loaded | null>(null);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [title, setTitle] = useState<string | null>(request.title);
    const panel = useRef<HTMLElement>(null);

    const { toolId, values: initialValues } = request;
    useEffect(() => {
        let current = true;
        Promise.all([
            client.describeTool(toolId),
            host.listNnues(),
            client.listJobs(50, null),
        ]).then(
            async ([description, listed, page]) => {
                const nnues = [...listed].sort(
                    (a, b) => (b.lastUsedAt ?? b.createdAt) - (a.lastUsedAt ?? a.createdAt),
                );
                // 出力先は、前の生成の出力先と同じ置き場の中に、生成ごとのフォルダを作る形で提案する。
                const previous = page.jobs.find((job) => job.tool_name === TOOL_NAME);
                const previousOut = previous
                    ? (await client.getJob(previous.job_id)).request.values.out_dir
                    : undefined;
                if (!current) return;
                const extraArgs = gensfenExtraArgs(description);
                const draft = gensfenDraftFromValues(initialValues, {
                    nnues: new Map(nnues.map((meta) => [meta.id, meta])),
                    extraArgs,
                });
                setLoaded({
                    description,
                    nnues,
                    extraArgs,
                    draft,
                    outDirAuto: draft !== null && draft.outDir === "",
                    outBase: typeof previousOut === "string" ? parentPath(previousOut) : null,
                });
            },
            (error: unknown) => {
                if (current) setLoadError(errorText(error));
            },
        );
        return () => {
            current = false;
        };
    }, [client, host, toolId, initialValues]);

    const stored = loaded?.draft ?? null;
    const nnueById = new Map((loaded?.nnues ?? []).map((meta) => [meta.id, meta]));
    const usesNnue =
        stored !== null && (stored.backend === "native" || isBundledEngine(stored.engineId));
    const sourceName = !stored
        ? null
        : usesNnue
          ? (nnueById.get(stored.nnueId ?? "")?.displayName ?? null)
          : (engines.find((choice) => choice.id === stored.engineId)?.display_name ?? null);
    const suggestedOut =
        loaded?.outDirAuto && loaded.outBase
            ? childPath(loaded.outBase, gensfenFolderName(now(), sourceName))
            : null;
    const draft: GensfenDraft | null = stored
        ? { ...stored, outDir: suggestedOut ?? stored.outDir }
        : null;

    const resources = useEvaluatorResources(
        usesNnue && stored.nnueId !== null && nnueById.has(stored.nnueId) ? [stored.nnueId] : [],
        stored !== null && stored.backend === "usi" && !isBundledEngine(stored.engineId)
            ? [stored.engineId]
            : [],
    );

    const allArgs = loaded ? activeArgs(loaded.description) : [];
    const built =
        loaded && draft
            ? buildGensfenValues(draft, {
                  nnues: nnueById,
                  ...resources,
                  extraArgs: loaded.extraArgs,
              })
            : { values: {}, problems: [], nnueIds: [] };
    const waiting = built.problems.includes("loading");
    const blocking = built.problems.filter((code) => code !== "loading");
    // まだ入れていないだけの項目は、赤い字にせず「必須」の欄と主ボタンの隣の 1 行で促す。
    const mistakes = blocking.filter(
        (code) =>
            code !== "nnue_unselected" &&
            code !== "out_dir_empty" &&
            !(code === "think_invalid" && draft?.thinkValue.trim() === ""),
    );
    const displayName = toolDisplayName(TOOL_NAME);
    const defaultTitle = t("desktop.toolsForm.defaultTitleValue", {
        tool: displayName,
        date: shortDate(now()),
    });

    const launcher = useJobLauncher({
        toolId,
        values: built.values,
        // 画面の側で分かっている問題が残っている間は、検証を呼ばない (相対パスは command が断る)。
        enabled: loaded !== null && draft !== null && built.problems.length === 0,
        args: allArgs,
        pristine: blocking.length > 0,
        blocked: blocking.length > 0 || waiting ? "required" : null,
        title: title?.trim() || defaultTitle,
        nnueIds: built.nnueIds,
        parentJobId: request.parentJobId,
        onStarted,
    });

    if (loaded && !stored) {
        return <ToolFormView request={request} onBack={onBack} onStarted={onStarted} />;
    }
    if (!loaded || !draft || !stored) {
        return (
            <Frame onBack={onBack} resume={false}>
                {loadError && (
                    <p role="alert" className="text-sm text-destructive">
                        {t("desktop.toolsForm.loadError", { detail: loadError })}
                    </p>
                )}
            </Frame>
        );
    }

    const result = launcher.validation.response?.validation ?? null;
    const issues = groupIssues(result?.errors ?? [], allArgs, TOOL_NAME);
    const errorsByArg = blocking.length > 0 ? new Map() : issues.byArg;
    const argErrors = (ids: readonly string[]) =>
        ids.flatMap((id) =>
            (errorsByArg.get(id) ?? []).map((issue: { text: string }) => issue.text),
        );
    const change = (patch: Partial<GensfenDraft>) =>
        setLoaded({ ...loaded, draft: { ...stored, ...patch } });
    const defaultOf = (id: string) => allArgs.find((arg) => arg.id === id)?.default?.[0] ?? null;
    const defaultPlaceholder = (id: string) => {
        const value = defaultOf(id);
        return value === null
            ? t("desktop.toolsForm.unsetPlaceholder")
            : t("desktop.toolsForm.defaultPlaceholder", { value });
    };

    const backendOptions: { value: GensfenBackend; label: string }[] = [
        { value: "native", label: t("desktop.toolsGensfen.nativeBackendButton") },
        { value: "usi", label: t("desktop.toolsGensfen.usiBackendButton") },
    ];
    const thinkOptions: { value: GensfenThink; label: string }[] = [
        { value: "nodes", label: t("desktop.toolsMatch.nodesTimeButton") },
        { value: "depth", label: t("desktop.toolsMatch.depthTimeButton") },
        { value: "byoyomi", label: t("desktop.toolsMatch.byoyomiTimeButton") },
    ];
    const thinkUnits: Record<GensfenThink, string> = {
        nodes: t("desktop.toolsForm.nodesUnit"),
        depth: t("desktop.toolsForm.pliesUnit"),
        byoyomi: t("desktop.toolsMatch.secondsUnit"),
    };
    const nnueLabel = t("desktop.toolArgs.nnueLabel");
    const evaluatorErrors = [
        ...problemTexts(mistakes, EVALUATOR_PROBLEMS),
        ...argErrors([
            "eval_file",
            "bucket_mode",
            "progress_buckets",
            "progress_file",
            "fv_scale",
            "native",
        ]),
    ];
    const formatArg = allArgs.find((arg) => arg.id === "training_data_format");
    const formats = (formatArg?.ui.format_hint ?? "")
        .split("|")
        .map((name) => name.trim())
        .filter((name) => name !== "");
    const pick = (kind: "open_file" | "open_dir", currentPath: string, extensions: string[]) =>
        host.pickPath({ kind, extensions, currentPath: currentPath === "" ? null : currentPath });

    const dedicated = (
        <>
            <Section title={t("desktop.toolsGensfen.engineSectionTitle")}>
                <FieldRow
                    label={t("desktop.toolsGensfen.backendLabel")}
                    explicit={draft.backend !== "native"}
                >
                    <ChoiceGroup
                        size="sm"
                        options={backendOptions}
                        value={draft.backend}
                        onChange={(backend) => change({ backend })}
                    />
                </FieldRow>
                {draft.backend === "usi" && (
                    <FieldRow
                        argId="engine_path"
                        label={t("desktop.toolsData.engineLabel")}
                        explicit
                        errors={argErrors(["engine_path", "usi_options"])}
                        note={
                            isBundledEngine(draft.engineId)
                                ? undefined
                                : t("desktop.toolsMatch.savedOptionsMessage")
                        }
                    >
                        <NativeSelect
                            value={draft.engineId}
                            aria-label={t("desktop.toolsData.engineLabel")}
                            onChange={(event) => change({ engineId: event.target.value })}
                            className={cn(CONTROL_CLASS, SET_CLASS, "py-0")}
                            wrapperClassName="w-60"
                        >
                            {!engines.some((choice) => choice.id === draft.engineId) && (
                                <option value={draft.engineId}>{draft.engineId}</option>
                            )}
                            {engines.map((choice) => (
                                <option
                                    key={choice.id}
                                    value={choice.id}
                                    disabled={!choice.available}
                                >
                                    {engineChoiceLabel(choice)}
                                </option>
                            ))}
                        </NativeSelect>
                    </FieldRow>
                )}
                {usesNnue && (
                    <FieldRow
                        argId="eval_file"
                        label={nnueLabel}
                        explicit={draft.nnueId !== null}
                        errors={evaluatorErrors}
                        note={
                            loaded.nnues.length === 0
                                ? t("desktop.toolsMatch.noNnueMessage")
                                : waiting
                                  ? t("desktop.toolsMatch.loadingMessage")
                                  : undefined
                        }
                    >
                        <EvaluatorSelect
                            label={nnueLabel}
                            value={draft.nnueId}
                            nnues={loaded.nnues}
                            invalid={evaluatorErrors.length > 0}
                            emptyLabel={t("desktop.toolsMatch.nnueUnselectedOption")}
                            onChange={(nnueId) => change({ nnueId })}
                        />
                    </FieldRow>
                )}
            </Section>
            <Section title={t("desktop.toolsGensfen.amountSectionTitle")}>
                <FieldRow
                    argId="games"
                    label={t("desktop.toolArgs.gamesLabel")}
                    explicit={draft.games !== ""}
                    errors={argErrors(["games"])}
                >
                    <Figure
                        label={t("desktop.toolArgs.gamesLabel")}
                        value={draft.games}
                        placeholder={defaultPlaceholder("games")}
                        unit={t("desktop.toolsForm.gamesUnit")}
                        onChange={(games) => change({ games })}
                    />
                </FieldRow>
                <FieldRow
                    argId="concurrency"
                    label={t("desktop.toolArgs.concurrencyLabel")}
                    explicit={draft.concurrency !== ""}
                    errors={argErrors(["concurrency"])}
                >
                    <Figure
                        label={t("desktop.toolArgs.concurrencyLabel")}
                        value={draft.concurrency}
                        placeholder={defaultPlaceholder("concurrency")}
                        unit={t("desktop.toolsForm.gamesUnit")}
                        onChange={(concurrency) => change({ concurrency })}
                    />
                </FieldRow>
                <FieldRow
                    argId={draft.thinkKind}
                    label={t("desktop.toolsMatch.timeLabel")}
                    explicit={draft.thinkValue !== ""}
                    alignTop
                    errors={[
                        ...(mistakes.includes("think_invalid")
                            ? [t("desktop.toolsMatch.timeInvalidProblem")]
                            : []),
                        ...argErrors(["nodes", "depth", "byoyomi"]),
                    ]}
                >
                    <div className="flex min-w-0 flex-col gap-2">
                        <ChoiceGroup
                            size="sm"
                            options={thinkOptions}
                            value={draft.thinkKind}
                            onChange={(thinkKind) => change({ thinkKind, thinkValue: "" })}
                        />
                        <div className="flex items-center gap-2">
                            <Figure
                                label={t("desktop.toolsMatch.timeLabel")}
                                value={draft.thinkValue}
                                placeholder={t("desktop.toolsForm.requiredPlaceholder")}
                                unit={thinkUnits[draft.thinkKind]}
                                decimal={draft.thinkKind === "byoyomi"}
                                onChange={(thinkValue) => change({ thinkValue })}
                            />
                        </div>
                    </div>
                </FieldRow>
                <FieldRow
                    argId="startpos_file"
                    label={t("desktop.toolArgs.startposFileLabel")}
                    explicit={draft.startposFile !== ""}
                    errors={[
                        ...(mistakes.includes("startpos_relative")
                            ? [t("desktop.toolsGensfen.startposRelativeProblem")]
                            : []),
                        ...argErrors(["startpos_file"]),
                    ]}
                >
                    <PathInput
                        value={draft.startposFile}
                        ariaLabel={t("desktop.toolArgs.startposFileLabel")}
                        placeholder={t("desktop.toolsMatch.startposPlaceholder")}
                        disabled={false}
                        invalid={false}
                        onChange={(startposFile) => change({ startposFile })}
                    />
                    <Button
                        variant="outline"
                        size="sm"
                        aria-label={t("desktop.toolsForm.chooseLabel", {
                            name: t("desktop.toolArgs.startposFileLabel"),
                        })}
                        onClick={() => {
                            void pick("open_file", draft.startposFile, []).then((picked) => {
                                if (picked !== null) change({ startposFile: picked });
                            });
                        }}
                    >
                        {t("desktop.toolsForm.chooseButton")}
                    </Button>
                </FieldRow>
            </Section>
            <Section title={t("desktop.toolsData.outputSectionTitle")}>
                <FieldRow
                    argId="out_dir"
                    label={t("desktop.toolArgs.outputDirLabel")}
                    explicit={draft.outDir !== ""}
                    errors={[
                        ...problemTexts(mistakes, OUT_DIR_PROBLEMS),
                        ...argErrors(["out_dir"]),
                    ]}
                    note={t("desktop.toolsGensfen.outDirHint")}
                >
                    <PathInput
                        value={draft.outDir}
                        ariaLabel={t("desktop.toolArgs.outputDirLabel")}
                        placeholder={t("desktop.toolsForm.requiredPlaceholder")}
                        disabled={false}
                        invalid={false}
                        onChange={(outDir) =>
                            setLoaded({
                                ...loaded,
                                outDirAuto: false,
                                draft: { ...stored, outDir },
                            })
                        }
                    />
                    <Button
                        variant="outline"
                        size="sm"
                        aria-label={t("desktop.toolsMatch.chooseOutBaseLabel")}
                        onClick={() => {
                            void pick("open_dir", loaded.outBase ?? "", []).then((picked) => {
                                if (picked === null) return;
                                // 選んだ場所そのものでなく、その中に生成ごとのフォルダを作る。
                                setLoaded({
                                    ...loaded,
                                    outDirAuto: true,
                                    outBase: picked,
                                    draft: { ...stored, outDir: "" },
                                });
                            });
                        }}
                    >
                        {t("desktop.toolsForm.chooseButton")}
                    </Button>
                </FieldRow>
                {formats.length > 0 && (
                    <FieldRow
                        argId="training_data_format"
                        label={t("desktop.toolArgs.trainingDataFormatLabel")}
                        explicit={draft.format !== ""}
                        errors={argErrors(["training_data_format"])}
                    >
                        <NativeSelect
                            value={draft.format}
                            aria-label={t("desktop.toolArgs.trainingDataFormatLabel")}
                            onChange={(event) => change({ format: event.target.value })}
                            className={cn(
                                CONTROL_CLASS,
                                "py-0",
                                draft.format === "" ? UNSET_CLASS : SET_CLASS,
                            )}
                            wrapperClassName="w-60"
                        >
                            <option value="">
                                {t("desktop.toolsGensfen.formatDefaultOption")}
                            </option>
                            {formats.map((name) => (
                                <option key={name} value={name}>
                                    {name}
                                </option>
                            ))}
                            {draft.format !== "" && !formats.includes(draft.format) && (
                                <option value={draft.format}>{draft.format}</option>
                            )}
                        </NativeSelect>
                    </FieldRow>
                )}
            </Section>
        </>
    );

    const runLabel = t("desktop.toolsPreflight.runButton");
    const notices = mistakes.length > 0 ? [t("desktop.toolsData.problemsMessage")] : [];
    return (
        <Frame onBack={onBack} resume={false}>
            <div className="mt-2 grid items-start gap-x-10 gap-y-6 lg:grid-cols-[minmax(0,1fr)_360px]">
                <ToolForm
                    toolName={TOOL_NAME}
                    args={loaded.extraArgs}
                    draft={draft.extra}
                    values={built.values}
                    errors={errorsByArg}
                    restoreIssues={[]}
                    engines={engines}
                    leading={dedicated}
                    onDraftChange={(extra) => change({ extra })}
                />
                <PreflightPanel
                    panelRef={panel}
                    validation={launcher.validation}
                    errors={issues.all}
                    notices={notices}
                    pristine={blocking.length > 0}
                    block={launcher.block}
                    runLabel={runLabel}
                    startError={launcher.startError}
                    unreadableJobId={launcher.unreadableJobId}
                    onRun={launcher.requestRun}
                    onJump={jumpToArg}
                    titleField={
                        <TitleField
                            id={titleId}
                            title={title}
                            placeholder={defaultTitle}
                            onChange={setTitle}
                        />
                    }
                />
            </div>
            <NarrowRunBar
                launcher={launcher}
                runLabel={runLabel}
                errorCount={blocking.length > 0 ? notices.length : issues.all.length}
                warningCount={warningViews(result?.warnings ?? []).length}
                onShowPanel={() => panel.current?.scrollIntoView({ block: "start" })}
            />
            <RunConfirmDialog launcher={launcher} toolName={TOOL_NAME} />
        </Frame>
    );
}

type LockState = "none" | "maybe" | "left";

/**
 * 前の生成の終わり方から、出力先に lock が残っているかを見立てる。lock が残っていて始められなかった
 * 実行は標準エラーにその旨を出すので、それがあれば「残っている」、強制停止・中断なら「かもしれない」。
 */
function lockStateOf(parent: JobDetail, stderrTail: string): LockState {
    if (stderrTail.includes(LOCKED_LOG_TEXT)) return "left";
    const kind = jobKind(parent);
    return kind === "killed" || kind === "interrupted" ? "maybe" : "none";
}

interface ResumeLoaded {
    description: ToolDescribe;
    parent: JobDetail | null;
    lock: LockState;
}

function GensfenResumeView({ request, onBack, onStarted }: GensfenFormViewProps): ReactElement {
    const { client, now } = useToolsRuntime();
    const titleId = useId();
    const [loaded, setLoaded] = useState<ResumeLoaded | null>(null);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [revealError, setRevealError] = useState<string | null>(null);
    const [title, setTitle] = useState<string | null>(request.title);
    const panel = useRef<HTMLElement>(null);

    const { toolId, parentJobId } = request;
    useEffect(() => {
        let current = true;
        const parent =
            parentJobId === null
                ? Promise.resolve(null)
                : Promise.all([
                      client.getJob(parentJobId),
                      client.readLog(parentJobId, "stderr", null, LOG_TAIL_BYTES),
                  ]).catch(() => null);
        Promise.all([client.describeTool(toolId), parent]).then(
            ([description, found]) => {
                if (!current) return;
                setLoaded({
                    description,
                    parent: found?.[0] ?? null,
                    lock: found ? lockStateOf(found[0], found[1].text) : "none",
                });
            },
            (error: unknown) => {
                if (current) setLoadError(errorText(error));
            },
        );
        return () => {
            current = false;
        };
    }, [client, toolId, parentJobId]);

    const args = loaded ? activeArgs(loaded.description) : [];
    const resume = loaded ? resumeArgValues(request.values, loaded.description) : null;
    // 続きからは、前の実行と同じ引数に、続きからの引数を足したものをそのまま送る。
    const values: ToolValues = resume?.valid ? request.values : {};
    const defaultTitle = t("desktop.toolsForm.defaultTitleValue", {
        tool: toolDisplayName(TOOL_NAME),
        date: shortDate(now()),
    });
    const launcher = useJobLauncher({
        toolId,
        values,
        enabled: loaded !== null && resume?.valid === true,
        args,
        pristine: false,
        blocked: resume !== null && !resume.valid ? "restore" : null,
        title: title?.trim() || defaultTitle,
        nnueIds: loaded?.parent?.request.resources.nnue_ids ?? [],
        parentJobId,
        onStarted,
    });

    if (!loaded) {
        return (
            <Frame onBack={onBack} resume>
                {loadError && (
                    <p role="alert" className="text-sm text-destructive">
                        {t("desktop.toolsForm.loadError", { detail: loadError })}
                    </p>
                )}
            </Frame>
        );
    }

    const result = launcher.validation.response?.validation ?? null;
    const issues = groupIssues(result?.errors ?? [], args, TOOL_NAME);
    const outDir = typeof request.values.out_dir === "string" ? request.values.out_dir : null;
    const runLabel = t("desktop.toolsPreflight.resumeRunButton");
    const notices =
        resume !== null && !resume.valid ? [t("desktop.toolsForm.resumeInvalidMessage")] : [];
    const { resume: _resumeFlag, ...shownValues } = request.values;

    return (
        <Frame onBack={onBack} resume={false}>
            <div className="mt-2 grid items-start gap-x-10 gap-y-6 lg:grid-cols-[minmax(0,1fr)_360px]">
                <div className="flex min-w-0 flex-col gap-5">
                    <p className="text-sm text-wafuu-sumi">
                        {t("desktop.toolsGensfen.resumeMessage")}
                    </p>
                    {loaded.lock !== "none" && (
                        <div
                            role="note"
                            className="flex flex-col items-start gap-2 border-l-2 border-l-status-warning pl-3"
                        >
                            <p className="text-sm font-semibold text-status-warning">
                                {t(
                                    loaded.lock === "left"
                                        ? "desktop.toolsGensfen.lockLeftTitle"
                                        : "desktop.toolsGensfen.lockMaybeTitle",
                                )}
                            </p>
                            <p className="text-sm text-wafuu-sumi">
                                {t("desktop.toolsGensfen.lockMessage")}
                            </p>
                            {parentJobId !== null && outDir !== null && (
                                <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => {
                                        setRevealError(null);
                                        client
                                            .revealPath(parentJobId, "artifact", outDir)
                                            .catch((error: unknown) =>
                                                setRevealError(errorText(error)),
                                            );
                                    }}
                                >
                                    {t("desktop.toolsGensfen.openOutDirButton")}
                                </Button>
                            )}
                            {revealError && (
                                <p role="alert" className="text-xs text-destructive">
                                    {revealError}
                                </p>
                            )}
                        </div>
                    )}
                    <JobSettings
                        title={t("desktop.toolsGensfen.resumeSettingsTitle")}
                        toolName={TOOL_NAME}
                        values={shownValues}
                        description={loaded.description}
                    />
                </div>
                <PreflightPanel
                    panelRef={panel}
                    validation={launcher.validation}
                    errors={issues.all}
                    notices={notices}
                    pristine={false}
                    block={launcher.block}
                    runLabel={runLabel}
                    startError={launcher.startError}
                    unreadableJobId={launcher.unreadableJobId}
                    onRun={launcher.requestRun}
                    onJump={jumpToArg}
                    titleField={
                        <TitleField
                            id={titleId}
                            title={title}
                            placeholder={defaultTitle}
                            onChange={setTitle}
                        />
                    }
                />
            </div>
            <NarrowRunBar
                launcher={launcher}
                runLabel={runLabel}
                errorCount={issues.all.length + notices.length}
                warningCount={warningViews(result?.warnings ?? []).length}
                onShowPanel={() => panel.current?.scrollIntoView({ block: "start" })}
            />
            <RunConfirmDialog launcher={launcher} toolName={TOOL_NAME} />
        </Frame>
    );
}
