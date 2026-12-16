import { cn } from "@shogi/design-system";
import { formatDateTime, type SimpleMessageId, t } from "@shogi/i18n";
import {
    Button,
    ChoiceGroup,
    NativeSelect,
    PAGE_TITLE_CLASS,
    SECTION_TITLE_CLASS,
} from "@shogi/ui";
import { type ReactElement, type ReactNode, useEffect, useState } from "react";
import { PathInput } from "./ArgField";
import type { ToolDescribe } from "./api";
import { useToolsRuntime } from "./client";
import { CONTROL_CLASS, SET_CLASS, UNSET_CLASS } from "./controlStyles";
import { EngineEvaluatorRow } from "./EngineEvaluatorFields";
import { errorText } from "./errorText";
import { FieldRow } from "./FieldRow";
import { FormLayout } from "./FormLayout";
import { activeArgs } from "./formModel";
import {
    buildGensfenValues,
    type GensfenBackend,
    type GensfenDraft,
    type GensfenProblemCode,
    type GensfenThink,
    gensfenDraftFromValues,
    gensfenExtraArgs,
    gensfenFolderName,
    gensfenRestorableArgs,
} from "./gensfenModel";
import { groupIssues, warningViews } from "./issueText";
import type { ToolFormRequest } from "./JobDetailView";
import { childPath, isBundledEngine, parentPath } from "./matchModel";
import { NumberField } from "./NumberField";
import { nnueNamesOf } from "./nnueNames";
import { ToolForm } from "./ToolForm";
import { ToolFormView } from "./ToolFormView";
import { argUnitLabel, toolDisplayName } from "./toolCatalog";
import { useEngineChoices } from "./useEngineChoices";
import { useEvaluatorResources } from "./useEvaluatorResources";
import { useJobLauncher } from "./useJobLauncher";
import { useNnues } from "./useNnues";

const TOOL_NAME = "gensfen";

const EVALUATOR_PROBLEMS: Partial<Record<GensfenProblemCode, SimpleMessageId>> = {
    nnue_missing: "desktop.toolsMatch.nnueMissingProblem",
    scale_unsupported: "desktop.toolsData.scaleUnsupportedProblem",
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
            <NumberField
                value={value}
                label={label}
                placeholder={placeholder}
                decimal={decimal}
                onChange={onChange}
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

function Frame({ onBack, children }: { onBack: () => void; children?: ReactNode }): ReactElement {
    return (
        <div className="flex flex-col gap-3">
            <div>
                <Button variant="outline" size="sm" onClick={onBack}>
                    {t("desktop.toolsForm.backButton")}
                </Button>
            </div>
            <header className="flex flex-col gap-1">
                <h1 className={PAGE_TITLE_CLASS}>{toolDisplayName(TOOL_NAME)}</h1>
                <p className="font-mono text-xs text-wafuu-sumi-light">{TOOL_NAME}</p>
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

interface Loaded {
    description: ToolDescribe;
    /** この画面で表せない設定だったときは null (汎用のフォームで開く)。 */
    draft: GensfenDraft | null;
    /** 出力先を、評価関数の名前から自動で付け直してよいか (利用者が自分で入れたら false)。 */
    outDirAuto: boolean;
    outBase: string | null;
}

/** 教師の生成の設定の画面。 */
export function GensfenFormView({
    request,
    onBack,
    onStarted,
}: GensfenFormViewProps): ReactElement {
    const { client, host, now } = useToolsRuntime();
    const engines = useEngineChoices();
    const nnueList = useNnues();
    const [loaded, setLoaded] = useState<Loaded | null>(null);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [title, setTitle] = useState<string | null>(request.title);

    const { toolId, values: initialValues } = request;
    useEffect(() => {
        let current = true;
        Promise.all([client.describeTool(toolId), client.listJobs(50, null)]).then(
            async ([description, page]) => {
                // 出力先は、前の生成の出力先と同じ置き場の中に、生成ごとのフォルダを作る形で提案する。
                const previous = page.jobs.find((job) => job.tool_name === TOOL_NAME);
                const previousOut = previous
                    ? (await client.getJob(previous.job_id)).request.values.out_dir
                    : undefined;
                if (!current) return;
                const draft = gensfenDraftFromValues(initialValues, {
                    extraArgs: gensfenRestorableArgs(description),
                });
                setLoaded({
                    description,
                    draft,
                    outDirAuto:
                        draft !== null && (draft.outDir === "" || request.parentJobId !== null),
                    outBase:
                        draft?.outDir && request.parentJobId !== null
                            ? parentPath(draft.outDir)
                            : typeof previousOut === "string"
                              ? parentPath(previousOut)
                              : null,
                });
            },
            (error: unknown) => {
                if (current) setLoadError(errorText(error));
            },
        );
        return () => {
            current = false;
        };
    }, [client, toolId, initialValues, request.parentJobId]);

    const stored = loaded?.draft ?? null;
    const nnues = nnueList.nnues;
    const nnueById = new Map(nnues.map((meta) => [meta.id, meta]));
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
        ? {
              ...stored,
              outDir:
                  suggestedOut && suggestedOut === stored.outDir
                      ? `${suggestedOut}-2`
                      : (suggestedOut ?? stored.outDir),
          }
        : null;

    const resources = useEvaluatorResources(
        usesNnue && stored.nnueId !== null && nnueById.has(stored.nnueId) ? [stored.nnueId] : [],
        stored !== null && stored.backend === "usi" && !isBundledEngine(stored.engineId)
            ? [stored.engineId]
            : [],
    );

    const allArgs = loaded ? activeArgs(loaded.description) : [];
    const extraArgs = loaded && stored ? gensfenExtraArgs(loaded.description, stored.backend) : [];
    const built =
        loaded && draft
            ? buildGensfenValues(draft, {
                  nnues: nnueById,
                  ...resources,
                  extraArgs,
                  supportsFvScale: allArgs.some((arg) => arg.id === "fv_scale"),
              })
            : { values: {}, problems: [], nnueIds: [] };
    const resourceError =
        (stored?.nnueId ? resources.nnueErrors.get(stored.nnueId) : undefined) ??
        (stored ? resources.engineErrors.get(stored.engineId) : undefined);
    const waiting =
        (built.problems.includes("loading") && resourceError === undefined) ||
        (usesNnue && !nnueList.ready);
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
        blocked:
            mistakes.length > 0 || resourceError !== undefined
                ? "errors"
                : blocking.length > 0 || waiting
                  ? "required"
                  : null,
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
            <Frame onBack={onBack}>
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
                    note={t(
                        draft.backend === "usi"
                            ? "desktop.toolsGensfen.usiBackendNote"
                            : "desktop.toolsGensfen.nativeBackendNote",
                    )}
                >
                    <ChoiceGroup
                        size="sm"
                        options={backendOptions}
                        value={draft.backend}
                        onChange={(backend) => change({ backend })}
                    />
                </FieldRow>
                <EngineEvaluatorRow
                    argId={draft.backend === "usi" ? "engine_path" : "eval_file"}
                    engineId={draft.backend === "usi" ? draft.engineId : null}
                    nnueId={draft.nnueId}
                    engines={engines}
                    nnues={nnues}
                    nnuesReady={nnueList.ready}
                    waiting={waiting}
                    errors={[
                        ...evaluatorErrors,
                        ...(draft.backend === "usi"
                            ? argErrors(["engine_path", "usi_options"])
                            : []),
                    ]}
                    onEngineChange={(engineId) => change({ engineId })}
                    onNnueChange={(nnueId) => change({ nnueId })}
                    onNnuesReload={nnueList.reload}
                />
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
                        unit={
                            argUnitLabel("games", Number(draft.games || defaultOf("games"))) ??
                            undefined
                        }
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
                        unit={
                            argUnitLabel(
                                "games",
                                Number(draft.concurrency || defaultOf("concurrency")),
                            ) ?? undefined
                        }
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

    const notices = [
        ...(mistakes.includes("scale_unsupported")
            ? [t("desktop.toolsData.scaleUnsupportedProblem")]
            : mistakes.length > 0
              ? [t("desktop.toolsData.problemsMessage")]
              : []),
        ...(resourceError !== undefined
            ? [t("desktop.toolsEvaluator.resourceError", { detail: resourceError })]
            : []),
    ];
    return (
        <Frame onBack={onBack}>
            <FormLayout
                toolName={TOOL_NAME}
                launcher={launcher}
                runLabel={t("desktop.toolsPreflight.runButton")}
                errors={issues.all}
                warnings={warningViews(result?.warnings ?? [], allArgs)}
                notices={notices}
                pristine={blocking.length > 0}
                title={title}
                defaultTitle={defaultTitle}
                nnueNames={nnueNamesOf(nnues)}
                onRetry={resourceError !== undefined ? resources.retry : undefined}
                onTitleChange={setTitle}
            >
                <ToolForm
                    toolName={TOOL_NAME}
                    args={extraArgs}
                    draft={draft.extra}
                    values={built.values}
                    errors={errorsByArg}
                    allArgs={allArgs}
                    restoreIssues={[]}
                    engines={engines}
                    leading={dedicated}
                    onDraftChange={(extra) => change({ extra })}
                />
            </FormLayout>
        </Frame>
    );
}
