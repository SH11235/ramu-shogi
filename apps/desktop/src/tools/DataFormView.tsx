import { cn } from "@shogi/design-system";
import { formatDateTime, type SimpleMessageId, t } from "@shogi/i18n";
import { Button, ChoiceGroup, PAGE_TITLE_CLASS, SECTION_TITLE_CLASS } from "@shogi/ui";
import { type ReactElement, type ReactNode, useEffect, useState } from "react";
import { PathInput } from "./ArgField";
import type { ToolDescribe, ToolValues, ValidationPlan } from "./api";
import { useToolsRuntime } from "./client";
import {
    buildDataValues,
    type DataArgGroups,
    type DataDraft,
    type DataProblemCode,
    type DataToolSpec,
    dataArgGroups,
    dataDraftFromValues,
    type RescoreMethod,
    rescoreOutputTag,
    suggestOutput,
} from "./dataModel";
import { EngineEvaluatorRow } from "./EngineEvaluatorFields";
import { errorText } from "./errorText";
import { FieldRow } from "./FieldRow";
import { FormLayout } from "./FormLayout";
import { formatBytes, formatCount } from "./format";
import { activeArgs } from "./formModel";
import { groupIssues, warningViews } from "./issueText";
import type { ToolFormRequest } from "./JobDetailView";
import { isBundledEngine } from "./matchModel";
import { NumberField } from "./NumberField";
import { nnueNamesOf } from "./nnueNames";
import { ArgRows, ToolForm } from "./ToolForm";
import { ToolFormView } from "./ToolFormView";
import { argLabel, toolDisplayName } from "./toolCatalog";
import { useEngineChoices } from "./useEngineChoices";
import { useEvaluatorResources } from "./useEvaluatorResources";
import { useJobLauncher } from "./useJobLauncher";
import { useNnues } from "./useNnues";

const PSV_RECORD_BYTES = 40;

const INPUT_PROBLEMS: Partial<Record<DataProblemCode, SimpleMessageId>> = {
    input_relative: "desktop.toolsData.inputRelativeProblem",
    input_comma: "desktop.toolsData.inputCommaProblem",
};
const OUTPUT_PROBLEMS: Partial<Record<DataProblemCode, SimpleMessageId>> = {
    output_relative: "desktop.toolsData.outputRelativeProblem",
    output_same_as_previous: "desktop.toolsData.outputSameAsPreviousProblem",
};
const EVALUATOR_PROBLEMS: Partial<Record<DataProblemCode, SimpleMessageId>> = {
    nnue_missing: "desktop.toolsMatch.nnueMissingProblem",
    nnue_settings: "desktop.toolsMatch.nnueSettingsProblem",
    coeff_missing: "desktop.toolsMatch.coeffMissingProblem",
    engine_options_invalid: "desktop.toolsMatch.optionInvalidProblem",
    scale_unsupported: "desktop.toolsData.scaleUnsupportedProblem",
};

const UNFILLED: ReadonlySet<DataProblemCode> = new Set([
    "input_empty",
    "output_empty",
    "nnue_unselected",
]);

function problemTexts(
    problems: readonly DataProblemCode[],
    table: Partial<Record<DataProblemCode, SimpleMessageId>>,
): string[] {
    return problems.flatMap((code) => {
        const id = table[code];
        return id ? [t(id)] : [];
    });
}

/** 主な出力の欄の下に出す、そのツールで知っておくこと。 */
const OUTPUT_NOTES: Record<string, SimpleMessageId> = {
    rescore_psv: "desktop.toolsData.rescoreSkipNote",
    split_psv: "desktop.toolsData.splitNameNote",
};
const OUTPUT_PLACEHOLDERS: Record<string, SimpleMessageId> = {
    validate_psv: "desktop.toolsData.validateOutputPlaceholder",
    psv_profile: "desktop.toolsData.profileOutputPlaceholder",
};
/** 設定の行の下に出す 1 行 (引数の id ごと)。 */
const SETTING_NOTES: Record<string, Record<string, SimpleMessageId>> = {
    preprocess_psv: { skip_in_check: "desktop.toolsData.preprocessCheckNote" },
    psv_profile: { games: "desktop.toolsData.profileGamesNote" },
};

interface InputTotals {
    files: number;
    bytes: number;
    records: number;
    truncated: boolean;
}

/**
 * 検証が展開した入力のうち、教師データの分の件数と大きさ。評価関数や係数のファイルも入力に
 * 載るので、入力の引数に渡していない値のパスは除く。
 */
export function inputTotals(
    plan: ValidationPlan | null,
    values: ToolValues,
    spec: DataToolSpec,
): InputTotals | null {
    if (!plan) return null;
    const inputArgs =
        spec.input.kind === "list_or_dir"
            ? [spec.input.listArg, spec.input.dirArg]
            : [spec.input.arg];
    const others = new Set(
        Object.entries(values)
            .filter(([id]) => !inputArgs.includes(id))
            .flatMap(([, value]) => (typeof value === "string" ? [value] : [])),
    );
    const candidates = plan.inputs.filter((input) => !others.has(input.path));
    // 局面数の分かる入力があれば、それだけを教師データとして数える (エンジンの実行ファイルなど、
    // 値とは別のパスに解決されて載る入力を、大きさ ÷ 40 の局面数に入れない)。
    const counted = candidates.filter((input) => input.records !== null);
    const inputs = counted.length > 0 ? counted : candidates;
    if (inputs.length === 0) return null;
    return {
        files: inputs.length,
        bytes: inputs.reduce((sum, input) => sum + (input.bytes ?? 0), 0),
        records: inputs.reduce(
            (sum, input) =>
                sum + (input.records ?? Math.floor((input.bytes ?? 0) / PSV_RECORD_BYTES)),
            0,
        ),
        truncated: plan.inputs_truncated,
    };
}

function Section({ title, children }: { title: string; children: ReactNode }): ReactElement {
    return (
        <section className="flex flex-col">
            <h2 className={cn(SECTION_TITLE_CLASS, "border-b border-border pb-1.5")}>{title}</h2>
            <div className="flex flex-col pt-1.5">{children}</div>
        </section>
    );
}

interface Loaded {
    description: ToolDescribe;
    groups: DataArgGroups;
    /** この画面で表せない設定だったときは null (汎用のフォームで開く)。 */
    draft: DataDraft | null;
}

interface DataFormViewProps {
    request: ToolFormRequest;
    spec: DataToolSpec;
    onBack: () => void;
    onStarted: (jobId: string) => void;
}

/**
 * 教師データの加工の設定の画面。どのツールも「入力を選ぶ → そのツールの設定 → 出力先」の順に並べ、
 * 入力を選ぶとその大きさと局面数を出し、出力先は入力の隣の名前を提案する。
 */
export function DataFormView({
    request,
    spec,
    onBack,
    onStarted,
}: DataFormViewProps): ReactElement {
    const { client, host, now } = useToolsRuntime();
    const engines = useEngineChoices();
    const nnueList = useNnues(spec.evaluator !== "none");
    const [loaded, setLoaded] = useState<Loaded | null>(null);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [title, setTitle] = useState<string | null>(request.title);

    const { toolId, values: initialValues } = request;
    // 前のジョブの設定でもう一度実行するときは、済んだ分が飛ばされないように出力先を変えさせる。
    const rerun = request.parentJobId !== null;
    useEffect(() => {
        let current = true;
        client.describeTool(toolId).then(
            (description) => {
                if (!current) return;
                const groups = dataArgGroups(description, spec);
                setLoaded({
                    description,
                    groups,
                    draft: dataDraftFromValues(
                        spec,
                        initialValues,
                        { extraArgs: groups.extra },
                        { rerun },
                    ),
                });
            },
            (error: unknown) => {
                if (current) setLoadError(errorText(error));
            },
        );
        return () => {
            current = false;
        };
    }, [client, toolId, initialValues, spec, rerun]);

    const toolName = loaded?.description.tool ?? toolId.replace(/^[a-z]+:/, "");
    const displayName = toolDisplayName(toolName);
    const stored = loaded?.draft ?? null;
    const nnues = nnueList.nnues;
    const outputTag =
        stored && spec.evaluator === "rescore"
            ? rescoreOutputTag(stored, {
                  nnue: nnues.find((meta) => meta.id === stored.nnueId)?.displayName ?? null,
                  engine:
                      engines.find((choice) => choice.id === stored.engineId)?.display_name ?? null,
              })
            : spec.output.tag;
    const suggestion = stored ? suggestOutput(spec, stored, outputTag) : null;
    const draft: DataDraft | null =
        stored?.outputAuto && spec.output.suggest
            ? { ...stored, output: suggestion ?? "" }
            : stored;

    const usesNnue =
        draft !== null &&
        spec.evaluator !== "none" &&
        (draft.method !== "engine" || isBundledEngine(draft.engineId));
    const resources = useEvaluatorResources(
        usesNnue && draft.nnueId !== null && nnues.some((meta) => meta.id === draft.nnueId)
            ? [draft.nnueId]
            : [],
        draft !== null && draft.method === "engine" && !isBundledEngine(draft.engineId)
            ? [draft.engineId]
            : [],
    );

    const allArgs = loaded ? activeArgs(loaded.description) : [];
    const built =
        loaded && draft
            ? buildDataValues(spec, draft, {
                  nnues: new Map(nnues.map((meta) => [meta.id, meta])),
                  ...resources,
                  extraArgs: loaded.groups.extra,
                  supportsFvScale: allArgs.some((arg) => arg.id === "fv_scale"),
              })
            : { values: {}, problems: [], nnueIds: [] };
    const resourceError =
        (draft?.nnueId ? resources.nnueErrors.get(draft.nnueId) : undefined) ??
        (draft ? resources.engineErrors.get(draft.engineId) : undefined);
    const waiting =
        (built.problems.includes("loading") && resourceError === undefined) ||
        (usesNnue && !nnueList.ready);
    const blocking = built.problems.filter((code) => code !== "loading");
    // まだ入れていないだけの項目は、赤い字にせず「必須」の欄と主ボタンの隣の 1 行で促す。
    const mistakes = blocking.filter(
        (code) => !UNFILLED.has(code) && (code !== "depth_invalid" || draft?.depth.trim() !== ""),
    );

    const defaultTitle = t("desktop.toolsForm.defaultTitleValue", {
        tool: displayName,
        date: formatDateTime(now(), {
            month: "numeric",
            day: "numeric",
            hour: "2-digit",
            minute: "2-digit",
            hour12: false,
        }),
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
            <div className="flex flex-col gap-3">
                <div>
                    <Button variant="outline" size="sm" onClick={onBack}>
                        {t("desktop.toolsForm.backButton")}
                    </Button>
                </div>
                <h1 className={PAGE_TITLE_CLASS}>{displayName}</h1>
                {loadError && (
                    <p role="alert" className="text-sm text-destructive">
                        {t("desktop.toolsForm.loadError", { detail: loadError })}
                    </p>
                )}
            </div>
        );
    }

    const result = launcher.validation.response?.validation ?? null;
    const issues = groupIssues(result?.errors ?? [], allArgs, toolName);
    const errorsByArg = blocking.length > 0 ? new Map() : issues.byArg;
    const argErrors = (ids: readonly string[]) =>
        ids.flatMap((id) =>
            (errorsByArg.get(id) ?? []).map((issue: { text: string }) => issue.text),
        );
    const change = (patch: Partial<DataDraft>) =>
        setLoaded({ ...loaded, draft: { ...stored, ...patch } });
    const changeExtra = (extra: DataDraft["extra"]) => change({ extra });
    const rowContext = {
        toolName,
        allArgs,
        draft: draft.extra,
        values: built.values,
        errors: errorsByArg,
        engines,
        onDraftChange: changeExtra,
    };

    const { input, output } = spec;
    const usesDir = input.kind === "list_or_dir" && draft.inputMode === "dir";
    const inputArgIds = input.kind === "list_or_dir" ? [input.listArg, input.dirArg] : [input.arg];
    const inputArg = allArgs.find((arg) => arg.id === (usesDir ? inputArgIds[1] : inputArgIds[0]));
    const extensions = inputArg && !usesDir ? inputArg.ui.file_kinds : [];
    const totals = launcher.validation.current
        ? inputTotals(result?.plan ?? null, built.values, spec)
        : null;
    const rows = draft.files.length > 0 ? draft.files : [""];
    const setFile = (index: number, path: string) =>
        change({ files: rows.map((file, i) => (i === index ? path : file)) });

    const inputSummary = totals && (
        <p className="font-mono tabular-nums">
            {totals.files === 1
                ? t("desktop.toolsPreflight.inputSummaryMessage", {
                      bytes: formatBytes(totals.bytes),
                      records: formatCount(totals.records),
                  })
                : t("desktop.toolsData.inputTotalMessage", {
                      files: formatCount(totals.files),
                      bytes: formatBytes(totals.bytes),
                      records: formatCount(totals.records),
                  })}
            {totals.truncated && (
                <span className="ml-2 font-sans">{t("desktop.toolsData.inputMoreMessage")}</span>
            )}
        </p>
    );

    const inputSection = (
        <Section title={t("desktop.toolsData.inputSectionTitle")}>
            {input.kind === "list_or_dir" && (
                <FieldRow label={t("desktop.toolsData.inputModeLabel")} explicit={false}>
                    <ChoiceGroup
                        size="sm"
                        options={[
                            { value: "files", label: t("desktop.toolsData.filesModeButton") },
                            { value: "dir", label: t("desktop.toolsData.dirModeButton") },
                        ]}
                        value={draft.inputMode}
                        onChange={(inputMode) => change({ inputMode })}
                    />
                </FieldRow>
            )}
            <FieldRow
                argId={usesDir ? inputArgIds[1] : inputArgIds[0]}
                label={inputArg ? argLabel(toolName, inputArg) : ""}
                explicit={usesDir ? draft.dir !== "" : draft.files.some((file) => file !== "")}
                alignTop={!usesDir && input.kind !== "single"}
                errors={[...problemTexts(mistakes, INPUT_PROBLEMS), ...argErrors(inputArgIds)]}
                note={inputSummary}
            >
                {usesDir ? (
                    <>
                        <PathInput
                            value={draft.dir}
                            ariaLabel={inputArg ? argLabel(toolName, inputArg) : undefined}
                            placeholder={t("desktop.toolsData.dirPlaceholder")}
                            disabled={false}
                            invalid={false}
                            onChange={(dir) => change({ dir })}
                        />
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                                void host
                                    .pickPath({
                                        kind: "open_dir",
                                        extensions: [],
                                        currentPath: draft.dir === "" ? null : draft.dir,
                                    })
                                    .then((picked) => {
                                        if (picked !== null) change({ dir: picked });
                                    });
                            }}
                        >
                            {t("desktop.toolsForm.chooseButton")}
                        </Button>
                    </>
                ) : input.kind === "single" ? (
                    <>
                        <PathInput
                            value={rows[0]}
                            ariaLabel={inputArg ? argLabel(toolName, inputArg) : undefined}
                            placeholder={t("desktop.toolsData.inputPlaceholder")}
                            disabled={false}
                            invalid={false}
                            onChange={(path) => change({ files: path === "" ? [] : [path] })}
                        />
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                                void host
                                    .pickPath({
                                        kind: "open_file",
                                        extensions,
                                        currentPath: rows[0] === "" ? null : rows[0],
                                    })
                                    .then((picked) => {
                                        if (picked !== null) change({ files: [picked] });
                                    });
                            }}
                        >
                            {t("desktop.toolsForm.chooseButton")}
                        </Button>
                    </>
                ) : (
                    <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                        {[...rows.entries()].map(([index, file]) => (
                            <div key={index} className="flex min-w-0 items-center gap-2">
                                <PathInput
                                    value={file}
                                    ariaLabel={t("desktop.toolsData.inputFileLabel", {
                                        index: index + 1,
                                    })}
                                    placeholder={t(
                                        input.kind === "many" && input.glob
                                            ? "desktop.toolsData.inputGlobPlaceholder"
                                            : "desktop.toolsData.inputPlaceholder",
                                    )}
                                    disabled={false}
                                    invalid={false}
                                    onChange={(path) => setFile(index, path)}
                                />
                                {draft.files.length > 0 && (
                                    <Button
                                        variant="ghost"
                                        size="sm"
                                        aria-label={t("desktop.toolsData.removeInputLabel", {
                                            index: index + 1,
                                        })}
                                        onClick={() =>
                                            change({ files: rows.filter((_, i) => i !== index) })
                                        }
                                    >
                                        {t("desktop.toolsForm.removeValueButton")}
                                    </Button>
                                )}
                            </div>
                        ))}
                        <div className="flex flex-wrap gap-2">
                            <Button
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                    const kept = rows.filter((file) => file !== "");
                                    void host
                                        .pickFiles({ extensions, currentPath: kept.at(-1) ?? null })
                                        .then((picked) => {
                                            if (picked.length === 0) return;
                                            change({
                                                files: [
                                                    ...kept,
                                                    ...picked.filter(
                                                        (path) => !kept.includes(path),
                                                    ),
                                                ],
                                            });
                                        });
                                }}
                            >
                                {t("desktop.toolsData.pickFilesButton")}
                            </Button>
                            <Button
                                variant="outline"
                                size="sm"
                                disabled={rows.at(-1) === ""}
                                onClick={() => change({ files: [...rows, ""] })}
                            >
                                {t("desktop.toolsData.addRowButton")}
                            </Button>
                        </div>
                    </div>
                )}
            </FieldRow>
            {usesDir && <ArgRows {...rowContext} args={loaded.groups.dirOnly} />}
        </Section>
    );

    const evaluatorErrors = [
        ...problemTexts(mistakes, EVALUATOR_PROBLEMS),
        ...argErrors([
            "nnue",
            "fv_scale",
            "ls_bucket_mode",
            "ls_progress_buckets",
            "ls_progress_coeff",
        ]),
    ];
    const methodOptions: { value: RescoreMethod; label: string }[] = [
        { value: "static", label: t("desktop.toolsData.staticMethodButton") },
        { value: "qsearch", label: t("desktop.toolsData.qsearchMethodButton") },
        { value: "depth", label: t("desktop.toolsData.depthMethodButton") },
        { value: "engine", label: t("desktop.toolsData.engineMethodButton") },
    ];
    const engineArg = allArgs.find((arg) => arg.id === "engine_nodes");
    const usesEngine = spec.evaluator === "rescore" && draft.method === "engine";
    const evaluatorRow = spec.evaluator !== "none" && (
        <EngineEvaluatorRow
            argId={usesEngine ? "engine" : "nnue"}
            engineId={usesEngine ? draft.engineId : null}
            nnueId={draft.nnueId}
            engines={engines}
            nnues={nnues}
            nnuesReady={nnueList.ready}
            optional={spec.evaluator === "optional"}
            waiting={waiting}
            errors={[
                ...evaluatorErrors,
                ...(usesEngine ? argErrors(["engine", "usi_options"]) : []),
            ]}
            onEngineChange={(engineId) => change({ engineId })}
            onNnueChange={(nnueId) => change({ nnueId })}
            onNnuesReload={nnueList.reload}
        />
    );

    const settingNotes = SETTING_NOTES[toolName] ?? {};
    const caveats: Record<string, string | undefined> = Object.fromEntries(
        Object.entries(settingNotes).map(([id, message]) => [id, t(message)]),
    );
    if (toolName === "shuffle_psv") {
        const chunk = built.values.chunk_size;
        const records = totals?.records ?? null;
        const inMemory =
            typeof chunk !== "string" ||
            !/^\d+$/.test(chunk) ||
            Number(chunk) === 0 ||
            (records !== null && Number(chunk) >= records);
        caveats.chunk_size = t(
            inMemory
                ? "desktop.toolsData.shuffleInMemoryNote"
                : "desktop.toolsData.shuffleChunkedNote",
        );
    }

    const hasSettings = spec.evaluator !== "none" || loaded.groups.settings.length > 0;
    const settingsSection = hasSettings && (
        <Section title={t("desktop.toolsData.settingsSectionTitle")}>
            {spec.evaluator === "rescore" && (
                <FieldRow
                    label={t("desktop.toolsData.methodLabel")}
                    explicit={draft.method !== "static"}
                    note={t(
                        draft.method === "engine"
                            ? "desktop.toolsData.engineMethodNote"
                            : "desktop.toolsData.directMethodNote",
                    )}
                >
                    <ChoiceGroup
                        size="sm"
                        options={methodOptions}
                        value={draft.method}
                        onChange={(method) => change({ method })}
                    />
                </FieldRow>
            )}
            {evaluatorRow}
            {spec.evaluator === "rescore" && draft.method === "depth" && (
                <FieldRow
                    argId="search_depth"
                    label={t("desktop.toolArgs.searchDepthLabel")}
                    explicit={draft.depth !== ""}
                    errors={
                        mistakes.includes("depth_invalid")
                            ? [t("desktop.toolsData.depthInvalidProblem")]
                            : argErrors(["search_depth"])
                    }
                >
                    <NumberField
                        label={t("desktop.toolArgs.searchDepthLabel")}
                        value={draft.depth}
                        placeholder={t("desktop.toolsForm.requiredPlaceholder")}
                        onChange={(depth) => change({ depth })}
                    />
                    <span className="shrink-0 text-xs text-wafuu-sumi-light">
                        {t("desktop.toolsForm.pliesUnit")}
                    </span>
                </FieldRow>
            )}
            {spec.evaluator === "rescore" && draft.method === "engine" && (
                <FieldRow
                    argId="engine_nodes"
                    label={t("desktop.toolArgs.engineNodesEachLabel")}
                    explicit={draft.engineNodes !== ""}
                    errors={argErrors(["engine_nodes"])}
                >
                    <NumberField
                        label={t("desktop.toolArgs.engineNodesEachLabel")}
                        value={draft.engineNodes}
                        placeholder={t("desktop.toolsForm.defaultPlaceholder", {
                            value: engineArg?.default?.[0] ?? "1",
                        })}
                        onChange={(engineNodes) => change({ engineNodes })}
                    />
                    <span className="shrink-0 text-xs text-wafuu-sumi-light">
                        {t("desktop.toolsForm.nodesUnit")}
                    </span>
                </FieldRow>
            )}
            <ArgRows {...rowContext} args={loaded.groups.settings} caveats={caveats} />
        </Section>
    );

    const outputArg = allArgs.find((arg) => arg.id === output.arg);
    const outputLabel = outputArg ? argLabel(toolName, outputArg) : "";
    const outputSkipped = output.skippedBy !== undefined && built.values[output.skippedBy] === true;
    const skippedByArg = allArgs.find((arg) => arg.id === output.skippedBy);
    const outputErrors = [...problemTexts(mistakes, OUTPUT_PROBLEMS), ...argErrors([output.arg])];
    const outputNote = OUTPUT_NOTES[toolName];
    const outputPlaceholder = OUTPUT_PLACEHOLDERS[toolName];
    const outputSection = (
        <Section title={t("desktop.toolsData.outputSectionTitle")}>
            <FieldRow
                argId={output.arg}
                label={outputLabel}
                explicit={draft.output !== "" && !outputSkipped}
                errors={outputErrors}
                note={
                    outputErrors.length
                        ? undefined
                        : outputSkipped && skippedByArg
                          ? t("desktop.toolsForm.conflictReason", {
                                other: argLabel(toolName, skippedByArg),
                            })
                          : output.skipsExisting && stored.outputAuto && stored.avoidOutput !== null
                            ? t("desktop.toolsData.rerunOutputNote")
                            : outputNote
                              ? t(outputNote)
                              : stored.outputAuto && output.suggest && suggestion !== null
                                ? t("desktop.toolsData.outputSuggestedNote")
                                : undefined
                }
            >
                <PathInput
                    value={draft.output}
                    ariaLabel={outputLabel}
                    placeholder={t(
                        output.required
                            ? "desktop.toolsForm.requiredPlaceholder"
                            : (outputPlaceholder ?? "desktop.toolsData.optionalOutputPlaceholder"),
                    )}
                    disabled={outputSkipped}
                    invalid={false}
                    onChange={(path) => change({ output: path, outputAuto: false })}
                />
                <Button
                    variant="outline"
                    size="sm"
                    disabled={outputSkipped}
                    aria-label={t("desktop.toolsForm.chooseLabel", { name: outputLabel })}
                    onClick={() => {
                        void host
                            .pickPath({
                                kind: output.kind === "dir" ? "open_dir" : "save_file",
                                extensions:
                                    output.kind === "file" ? (outputArg?.ui.file_kinds ?? []) : [],
                                currentPath:
                                    draft.output !== ""
                                        ? draft.output
                                        : suggestOutput(spec, draft, outputTag),
                            })
                            .then((picked) => {
                                if (picked !== null) change({ output: picked, outputAuto: false });
                            });
                    }}
                >
                    {t("desktop.toolsForm.chooseButton")}
                </Button>
            </FieldRow>
            <ArgRows {...rowContext} args={loaded.groups.outputExtras} />
        </Section>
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
        <div className="flex flex-col gap-3">
            <div>
                <Button variant="outline" size="sm" onClick={onBack}>
                    {t("desktop.toolsForm.backButton")}
                </Button>
            </div>
            <header className="flex flex-col gap-1">
                <h1 className={PAGE_TITLE_CLASS}>{displayName}</h1>
                <p className="font-mono text-xs text-wafuu-sumi-light">{toolName}</p>
            </header>
            <FormLayout
                toolName={toolName}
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
                    toolName={toolName}
                    args={loaded.groups.advanced}
                    draft={draft.extra}
                    values={built.values}
                    errors={errorsByArg}
                    allArgs={allArgs}
                    restoreIssues={[]}
                    engines={engines}
                    leading={
                        <>
                            {inputSection}
                            {settingsSection}
                            {outputSection}
                        </>
                    }
                    onDraftChange={changeExtra}
                />
            </FormLayout>
        </div>
    );
}
