import { cn } from "@shogi/design-system";
import { formatDateTime, formatNumber, type SimpleMessageId, t } from "@shogi/i18n";
import {
    Button,
    ChoiceGroup,
    NativeSelect,
    PAGE_TITLE_CLASS,
    SECTION_TITLE_CLASS,
} from "@shogi/ui";
import { type ReactElement, useEffect, useRef, useState } from "react";
import { PathInput } from "./ArgField";
import type { ArgSpec, EngineChoice, ToolDescribe, ToolValues } from "./api";
import { useToolsRuntime } from "./client";
import { CONTROL_CLASS, SET_CLASS, UNSET_CLASS } from "./controlStyles";
import { errorText } from "./errorText";
import { FieldRow } from "./FieldRow";
import { FormLayout } from "./FormLayout";
import { activeArgs } from "./formModel";
import { groupIssues, type IssueView, warningViews } from "./issueText";
import type { ToolFormRequest } from "./JobDetailView";
import { MatchPlayers } from "./MatchPlayers";
import {
    BUNDLED_ENGINE,
    buildMatchValues,
    childPath,
    type EndMode,
    effectivePairing,
    emptyMatchDraft,
    isBundledEngine,
    MATCH_OWNED_ARGS,
    MATCH_UNSUPPORTED_ARGS,
    type MatchDraft,
    type MatchPlayer,
    type MatchProblemCode,
    managedUsiOptionNames,
    matchDraftFromValues,
    pairCount,
    parentPath,
    runFolderName,
    type TimeKind,
    totalGames,
    withAutoLabels,
} from "./matchModel";
import { NumberField } from "./NumberField";
import { nnueNamesOf } from "./nnueNames";
import { ToolForm } from "./ToolForm";
import { argUnitLabel, toolDisplayName } from "./toolCatalog";
import { engineChoiceLabel, useEngineChoices } from "./useEngineChoices";
import { useEvaluatorResources } from "./useEvaluatorResources";
import { useJobLauncher } from "./useJobLauncher";
import { useNnues } from "./useNnues";

const TOOL_NAME = "tournament";
const DEFAULT_NODES = "1000000";

const GLOBAL_PROBLEM_TEXTS: Partial<Record<MatchProblemCode, SimpleMessageId>> = {
    players_min: "desktop.toolsMatch.playersMinProblem",
    time_invalid: "desktop.toolsMatch.timeInvalidProblem",
    single_needs_two: "desktop.toolsMatch.singleNeedsTwoProblem",
    base_unselected: "desktop.toolsMatch.baseUnselectedProblem",
    sprt_sides: "desktop.toolsMatch.sprtSidesProblem",
    out_dir_empty: "desktop.toolsMatch.outDirEmptyProblem",
};

interface MatchFormViewProps {
    request: ToolFormRequest;
    onBack: () => void;
    onStarted: (jobId: string) => void;
    /** 汎用のフォーム (全部の設定) で開き直す。 */
    onOpenGeneric: (values: ToolValues) => void;
}

interface Loaded {
    description: ToolDescribe;
    draft: MatchDraft;
    /** 出力先を、対局者の呼び名から自動で付け直してよいか (利用者が自分で入れたら false)。 */
    outDirAuto: boolean;
    outBase: string | null;
    /** 前の設定に、この画面で表せない指定があった。 */
    unsupported: boolean;
}

function Figure({
    value,
    label,
    placeholder,
    unit,
    decimal = false,
    onChange,
}: {
    value: string;
    label: string;
    placeholder?: string;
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

function PlayerSelect({
    label,
    value,
    players,
    onChange,
}: {
    label: string;
    value: string | null;
    players: readonly MatchPlayer[];
    onChange: (key: string | null) => void;
}): ReactElement {
    return (
        <NativeSelect
            value={value ?? ""}
            aria-label={label}
            onChange={(event) => onChange(event.target.value === "" ? null : event.target.value)}
            className={cn(CONTROL_CLASS, "py-0", value ? SET_CLASS : UNSET_CLASS)}
            wrapperClassName="w-52"
        >
            <option value="">{t("desktop.toolsMatch.choosePlayerOption")}</option>
            {players.map((player) => (
                <option key={player.key} value={player.key}>
                    {player.label}
                </option>
            ))}
        </NativeSelect>
    );
}

const defaultOf = (args: readonly ArgSpec[], id: string): string | null =>
    args.find((arg) => arg.id === id)?.default?.[0] ?? null;

const defaultPlaceholder = (args: readonly ArgSpec[], id: string): string | undefined => {
    const value = defaultOf(args, id);
    return value === null ? undefined : t("desktop.toolsForm.defaultPlaceholder", { value });
};

/**
 * 対局評価の設定の画面。先頭の節で対局者 (エンジンと評価関数) を決め、終わり方と 1 手の思考は
 * 選んだ 1 つの項目だけを出す (排他な引数を利用者に見せない)。残りの引数は「詳細」に畳む。
 */
export function MatchFormView({
    request,
    onBack,
    onStarted,
    onOpenGeneric,
}: MatchFormViewProps): ReactElement {
    const { client, host, now } = useToolsRuntime();
    const engines = useEngineChoices();
    const nnueList = useNnues();
    const [loaded, setLoaded] = useState<Loaded | null>(null);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [title, setTitle] = useState<string | null>(request.title);
    const nextKey = useRef(0);
    const newKey = () => `player-${nextKey.current++}`;

    const { toolId, values: initialValues } = request;
    useEffect(() => {
        let current = true;
        const keys = { next: 0 };
        const key = () => `restored-${keys.next++}`;
        Promise.all([
            client.describeTool(toolId),
            host.listNnues(),
            client.listJobs(50, null),
        ]).then(
            async ([description, listed, page]) => {
                const nnues = [...listed].sort(
                    (a, b) => (b.lastUsedAt ?? b.createdAt) - (a.lastUsedAt ?? a.createdAt),
                );
                // 出力先は、前の対局評価の出力先と同じ置き場の中に、対局ごとのフォルダを作る形で提案する。
                const previous = page.jobs.find((job) => job.tool_name === TOOL_NAME);
                const previousOut = previous
                    ? (await client.getJob(previous.job_id)).request.values.out_dir
                    : undefined;
                if (!current) return;
                const outBase = typeof previousOut === "string" ? parentPath(previousOut) : null;
                const extraArgs = matchExtraArgs(description);
                const hasInitial = Object.keys(initialValues).length > 0;
                const restored = hasInitial
                    ? matchDraftFromValues(
                          initialValues,
                          { nnues: new Map(nnues.map((meta) => [meta.id, meta])), extraArgs },
                          key,
                      )
                    : null;
                if (restored) {
                    // 同じ出力先には実行できないので、設定を引き継いでも出力先は新しく提案する。
                    setLoaded({
                        description,
                        draft: { ...restored, outDir: "" },
                        outDirAuto: true,
                        outBase: parentPath(restored.outDir) ?? outBase,
                        unsupported: false,
                    });
                    return;
                }
                const draft = emptyMatchDraft();
                draft.nodes = DEFAULT_NODES;
                draft.players = [0, 1].map((index) => ({
                    key: key(),
                    engineId: BUNDLED_ENGINE,
                    nnueId: (nnues[index] ?? nnues[0])?.id ?? null,
                    label: "",
                    labelEdited: false,
                }));
                setLoaded({
                    description,
                    draft,
                    outDirAuto: true,
                    outBase,
                    unsupported: hasInitial,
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

    const nnues = nnueList.nnues;
    const nnueById = new Map(nnues.map((meta) => [meta.id, meta]));
    const players = withAutoLabels(loaded?.draft.players ?? [], {
        nnue: (id) => nnueById.get(id)?.displayName ?? null,
        engine: (id) => engineName(engines, id),
    });
    const labels = players.map((player) => player.label.trim());
    const suggestedOut =
        loaded?.outDirAuto && loaded.outBase
            ? childPath(loaded.outBase, runFolderName(now(), labels))
            : null;
    const draft: MatchDraft | null = loaded
        ? {
              ...loaded.draft,
              players,
              outDir:
                  suggestedOut && suggestedOut === initialValues.out_dir
                      ? `${suggestedOut}-2`
                      : (suggestedOut ?? loaded.draft.outDir),
          }
        : null;

    const { nnuePaths, engineOptions, nnueErrors, engineErrors, retry } = useEvaluatorResources(
        players.flatMap((player) =>
            isBundledEngine(player.engineId) && player.nnueId && nnueById.has(player.nnueId)
                ? [player.nnueId]
                : [],
        ),
        players.flatMap((player) => (isBundledEngine(player.engineId) ? [] : [player.engineId])),
    );
    const resourceError = players
        .map((player) =>
            isBundledEngine(player.engineId)
                ? nnueErrors.get(player.nnueId ?? "")
                : engineErrors.get(player.engineId),
        )
        .find((error) => error !== undefined);

    const allArgs = loaded ? activeArgs(loaded.description) : [];
    const extraArgs = loaded ? matchExtraArgs(loaded.description) : [];
    const built = draft
        ? buildMatchValues(draft, { nnues: nnueById, nnuePaths, engineOptions, extraArgs })
        : { values: {}, problems: [], nnueIds: [] };
    const waiting =
        built.problems.some((problem) => problem.code === "loading") && resourceError === undefined;
    // この画面の欄が値を決める USI オプションを「詳細」にも書くと、どちらが効くか分からなくなる。
    const managedNames = managedUsiOptionNames(built.values.usi_options);
    const blockingProblems = built.problems.filter((problem) => problem.code !== "loading");
    // まだ選んでいないだけの項目は、赤い字にせず主ボタンの隣の 1 行で促す。
    const mistakes = blockingProblems.filter(
        (problem) => problem.code !== "nnue_unselected" && problem.code !== "out_dir_empty",
    );

    const displayName = toolDisplayName(TOOL_NAME);
    const defaultTitle =
        labels.length === 2
            ? t("desktop.toolsMatch.defaultTitleValue", {
                  first: labels[0],
                  second: labels[1],
                  date: shortDate(now()),
              })
            : t("desktop.toolsForm.defaultTitleValue", {
                  tool: displayName,
                  date: shortDate(now()),
              });

    const launcher = useJobLauncher({
        toolId,
        values: built.values,
        enabled: loaded !== null && !loaded.unsupported && !waiting,
        args: allArgs,
        pristine: blockingProblems.length > 0,
        blocked:
            mistakes.length > 0 || resourceError !== undefined || managedNames.length > 0
                ? "errors"
                : blockingProblems.length > 0 || waiting
                  ? "required"
                  : null,
        title: title?.trim() || defaultTitle,
        nnueIds: built.nnueIds,
        parentJobId: request.parentJobId,
        onStarted,
    });
    const result = launcher.validation.response?.validation ?? null;
    const issues = groupIssues(result?.errors ?? [], allArgs, TOOL_NAME);
    const hasPlayerProblem = mistakes.some((problem) => problem.playerKey !== null);
    const notices = [
        ...new Set(
            mistakes.flatMap((problem) => {
                const id = GLOBAL_PROBLEM_TEXTS[problem.code];
                return id ? [t(id)] : [];
            }),
        ),
        ...(hasPlayerProblem ? [t("desktop.toolsMatch.playerProblemMessage")] : []),
        ...(resourceError !== undefined
            ? [t("desktop.toolsEvaluator.resourceError", { detail: resourceError })]
            : []),
    ];
    const managedIssue: IssueView[] =
        managedNames.length > 0
            ? [
                  {
                      key: "managed-usi-options",
                      text: t("desktop.toolsMatch.managedOptionProblem", {
                          names: managedNames.join(t("desktop.toolsFormat.listSeparator")),
                      }),
                      detail: null,
                      argIds: ["usi_options"],
                  },
              ]
            : [];
    const runLabel = t("desktop.toolsMatch.runButton");
    const argErrors = (ids: readonly string[]) =>
        blockingProblems.length > 0
            ? []
            : ids.flatMap((id) => (issues.byArg.get(id) ?? []).map((issue) => issue.text));

    if (!loaded || !draft) {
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

    const change = (patch: Partial<MatchDraft>) =>
        setLoaded({ ...loaded, draft: { ...loaded.draft, players, ...patch } });
    const setPlayers = (next: MatchPlayer[]) => {
        const keys = new Set(next.map((player) => player.key));
        const kept = (key: string | null) => (key !== null && keys.has(key) ? key : null);
        change({
            players: next,
            baseKey: kept(draft.baseKey),
            sprtTestKey: kept(draft.sprtTestKey),
            sprtBaseKey: kept(draft.sprtBaseKey),
        });
    };
    const setEndMode = (endMode: EndMode) =>
        change({
            endMode,
            // SPRT は、先に並べた側を試す側、次を基準の側として始める。
            ...(endMode === "sprt" && draft.sprtTestKey === null && draft.sprtBaseKey === null
                ? { sprtTestKey: players[0]?.key ?? null, sprtBaseKey: players[1]?.key ?? null }
                : {}),
        });
    const pick = (kind: "open_file" | "open_dir", currentPath: string, extensions: string[]) =>
        host.pickPath({ kind, extensions, currentPath: currentPath === "" ? null : currentPath });

    const games = totalGames(draft, Number(defaultOf(allArgs, "games") ?? "100"));
    const pairs = pairCount(players.length, effectivePairing(draft));
    const concurrency = Number(draft.concurrency || defaultOf(allArgs, "concurrency") || "1");
    const threads = Number(draft.threads || defaultOf(allArgs, "threads") || "1");
    const summary = (
        <dl className="grid tools-summary-columns gap-x-3 gap-y-2.5 text-sm text-wafuu-sumi">
            <dt className="text-xs leading-5 text-wafuu-sumi-light">
                {t("desktop.toolsMatch.summaryMatchLabel")}
            </dt>
            <dd className="flex min-w-0 flex-col">
                <span className="break-words">
                    {players.length === 2
                        ? t("desktop.toolsMatch.versusValue", {
                              first: labels[0],
                              second: labels[1],
                          })
                        : t("desktop.toolsMatch.playersCountValue", {
                              count: players.length,
                              pairs,
                          })}
                </span>
                <span className="text-xs text-wafuu-sumi-light">
                    {draft.endMode === "single"
                        ? t("desktop.toolsMatch.singleGameSummary")
                        : games === null
                          ? t("desktop.toolsMatch.gamesUnknownSummary")
                          : draft.endMode === "sprt"
                            ? t("desktop.toolsMatch.sprtGamesSummary", {
                                  games: formatNumber(games),
                              })
                            : t("desktop.toolsMatch.gamesSummary", {
                                  games: formatNumber(games),
                              })}
                </span>
            </dd>
            {built.nnueIds.length > 0 && (
                <>
                    <dt className="whitespace-nowrap text-xs leading-5 text-wafuu-sumi-light">
                        {t("desktop.toolArgs.nnueLabel")}
                    </dt>
                    <dd className="wrap-anywhere">
                        {built.nnueIds
                            .map(
                                (id) =>
                                    nnueById.get(id)?.displayName ??
                                    t("desktop.toolsMatch.nnueMissingOption"),
                            )
                            .join(t("desktop.toolsFormat.listSeparator"))}
                    </dd>
                </>
            )}
            {Number.isInteger(concurrency) && Number.isInteger(threads) && (
                <>
                    <dt className="text-xs leading-5 text-wafuu-sumi-light">
                        {t("desktop.toolsMatch.summaryCpuLabel")}
                    </dt>
                    <dd>
                        {t("desktop.toolsMatch.cpuSummary", {
                            total: concurrency * threads,
                            concurrency,
                            threads,
                        })}
                    </dd>
                </>
            )}
        </dl>
    );

    const timeOptions: { value: TimeKind; label: string }[] = [
        { value: "nodes", label: t("desktop.toolsMatch.nodesTimeButton") },
        { value: "byoyomi", label: t("desktop.toolsMatch.byoyomiTimeButton") },
        { value: "fischer", label: t("desktop.toolsMatch.fischerTimeButton") },
        { value: "depth", label: t("desktop.toolsMatch.depthTimeButton") },
    ];
    const orderOptions = allArgs.find((arg) => arg.id === "startpos_order")?.value.possible_values;

    const dedicated = (
        <>
            <MatchPlayers
                players={players}
                engines={engines}
                nnues={nnues}
                nnuesReady={nnueList.ready}
                onNnuesReload={nnueList.reload}
                problems={built.problems.filter((problem) => problem.code !== "nnue_unselected")}
                onChange={setPlayers}
                onAdd={() =>
                    setPlayers([
                        ...players,
                        {
                            key: newKey(),
                            engineId: BUNDLED_ENGINE,
                            nnueId: nnues[0]?.id ?? null,
                            label: "",
                            labelEdited: false,
                        },
                    ])
                }
            />
            <section className="flex flex-col">
                <div className="border-b border-border pb-1.5">
                    <h2 className={SECTION_TITLE_CLASS}>
                        {t("desktop.toolsMatch.conditionsTitle")}
                    </h2>
                </div>
                <div className="flex flex-col pt-1.5">
                    <FieldRow
                        label={t("desktop.toolsMatch.endModeLabel")}
                        explicit={draft.endMode !== "games"}
                    >
                        <ChoiceGroup
                            size="sm"
                            options={[
                                { value: "games", label: t("desktop.toolsMatch.gamesEndButton") },
                                { value: "sprt", label: t("desktop.toolsMatch.sprtEndButton") },
                                { value: "single", label: t("desktop.toolsMatch.singleEndButton") },
                            ]}
                            value={draft.endMode}
                            onChange={setEndMode}
                        />
                    </FieldRow>
                    {draft.endMode !== "single" && (
                        <FieldRow
                            explicit={draft.games !== ""}
                            errors={argErrors(["games"])}
                            argId="games"
                            label={t(
                                draft.endMode === "sprt"
                                    ? "desktop.toolsMatch.gamesLimitLabel"
                                    : "desktop.toolsMatch.gamesLabel",
                            )}
                        >
                            <Figure
                                value={draft.games}
                                label={t("desktop.toolsMatch.gamesLabel")}
                                placeholder={defaultPlaceholder(allArgs, "games")}
                                unit={t("desktop.toolsMatch.gamesPerSideUnit")}
                                onChange={(value) => change({ games: value })}
                            />
                        </FieldRow>
                    )}
                    {draft.endMode === "single" && (
                        <FieldRow label={t("desktop.toolsMatch.singleOrderLabel")} explicit={false}>
                            <span className="text-sm text-wafuu-sumi">
                                {t("desktop.toolsMatch.singleOrderValue", {
                                    first: labels[0] ?? "",
                                    second: labels[1] ?? "",
                                })}
                            </span>
                        </FieldRow>
                    )}
                    {draft.endMode === "games" && players.length > 2 && (
                        <FieldRow
                            argId="base_label"
                            label={t("desktop.toolsMatch.pairingLabel")}
                            explicit={draft.pairing !== "all"}
                        >
                            <ChoiceGroup
                                size="sm"
                                options={[
                                    {
                                        value: "all",
                                        label: t("desktop.toolsMatch.allPairingButton"),
                                    },
                                    {
                                        value: "base",
                                        label: t("desktop.toolsMatch.basePairingButton"),
                                    },
                                ]}
                                value={draft.pairing}
                                onChange={(pairing) => change({ pairing })}
                            />
                            {draft.pairing === "base" && (
                                <PlayerSelect
                                    label={t("desktop.toolsMatch.basePlayerLabel")}
                                    value={draft.baseKey}
                                    players={players}
                                    onChange={(baseKey) => change({ baseKey })}
                                />
                            )}
                        </FieldRow>
                    )}
                    {draft.endMode === "sprt" && (
                        <>
                            <FieldRow
                                explicit
                                argId="sprt_test_label"
                                label={t("desktop.toolsMatch.sprtTestLabel")}
                            >
                                <PlayerSelect
                                    label={t("desktop.toolsMatch.sprtTestLabel")}
                                    value={draft.sprtTestKey}
                                    players={players}
                                    onChange={(sprtTestKey) => change({ sprtTestKey })}
                                />
                            </FieldRow>
                            <FieldRow
                                explicit
                                argId="sprt_base_label"
                                label={t("desktop.toolsMatch.sprtBaseLabel")}
                            >
                                <PlayerSelect
                                    label={t("desktop.toolsMatch.sprtBaseLabel")}
                                    value={draft.sprtBaseKey}
                                    players={players}
                                    onChange={(sprtBaseKey) => change({ sprtBaseKey })}
                                />
                            </FieldRow>
                            <FieldRow
                                explicit={draft.nelo0 !== "" || draft.nelo1 !== ""}
                                argId="sprt_nelo0"
                                label={t("desktop.toolsMatch.sprtHypothesesLabel")}
                                note={t("desktop.toolsMatch.sprtHypothesesHint")}
                            >
                                <span className="text-xs text-wafuu-sumi-light">H0</span>
                                <Figure
                                    value={draft.nelo0}
                                    decimal
                                    label={t("desktop.toolArgs.sprtNelo0Label")}
                                    placeholder={defaultPlaceholder(allArgs, "sprt_nelo0")}
                                    onChange={(nelo0) => change({ nelo0 })}
                                />
                                <span className="text-xs text-wafuu-sumi-light">H1</span>
                                <Figure
                                    value={draft.nelo1}
                                    decimal
                                    label={t("desktop.toolArgs.sprtNelo1Label")}
                                    placeholder={defaultPlaceholder(allArgs, "sprt_nelo1")}
                                    onChange={(nelo1) => change({ nelo1 })}
                                />
                            </FieldRow>
                            <FieldRow
                                argId="sprt_alpha"
                                label={t("desktop.toolsMatch.sprtErrorsLabel")}
                                explicit={draft.alpha !== "" || draft.beta !== ""}
                            >
                                <span className="text-xs text-wafuu-sumi-light">α</span>
                                <Figure
                                    value={draft.alpha}
                                    decimal
                                    label={t("desktop.toolArgs.sprtAlphaLabel")}
                                    placeholder={defaultPlaceholder(allArgs, "sprt_alpha")}
                                    onChange={(alpha) => change({ alpha })}
                                />
                                <span className="text-xs text-wafuu-sumi-light">β</span>
                                <Figure
                                    value={draft.beta}
                                    decimal
                                    label={t("desktop.toolArgs.sprtBetaLabel")}
                                    placeholder={defaultPlaceholder(allArgs, "sprt_beta")}
                                    onChange={(beta) => change({ beta })}
                                />
                            </FieldRow>
                        </>
                    )}
                    <FieldRow
                        explicit
                        argId={draft.timeKind === "fischer" ? "btime" : draft.timeKind}
                        label={t("desktop.toolsMatch.timeLabel")}
                    >
                        <ChoiceGroup
                            size="sm"
                            options={timeOptions}
                            value={draft.timeKind}
                            onChange={(timeKind) => change({ timeKind })}
                        />
                        {draft.timeKind === "nodes" && (
                            <Figure
                                value={draft.nodes}
                                label={t("desktop.toolArgs.nodesLabel")}
                                unit={t("desktop.toolsForm.nodesUnit")}
                                onChange={(nodes) => change({ nodes })}
                            />
                        )}
                        {draft.timeKind === "byoyomi" && (
                            <Figure
                                value={draft.byoyomiSeconds}
                                decimal
                                label={t("desktop.toolArgs.byoyomiLabel")}
                                unit={t("desktop.toolsMatch.secondsUnit")}
                                onChange={(byoyomiSeconds) => change({ byoyomiSeconds })}
                            />
                        )}
                        {draft.timeKind === "fischer" && (
                            <>
                                <Figure
                                    value={draft.mainMinutes}
                                    decimal
                                    label={t("desktop.toolsMatch.mainTimeLabel")}
                                    unit={t("desktop.toolsMatch.minutesPlusUnit")}
                                    onChange={(mainMinutes) => change({ mainMinutes })}
                                />
                                <Figure
                                    value={draft.incrementSeconds}
                                    decimal
                                    label={t("desktop.toolsMatch.incrementLabel")}
                                    unit={t("desktop.toolsMatch.secondsPerMoveUnit")}
                                    onChange={(incrementSeconds) => change({ incrementSeconds })}
                                />
                            </>
                        )}
                        {draft.timeKind === "depth" && (
                            <Figure
                                value={draft.depth}
                                label={t("desktop.toolArgs.searchDepthLabel")}
                                unit={t("desktop.toolsForm.pliesUnit")}
                                onChange={(depth) => change({ depth })}
                            />
                        )}
                    </FieldRow>
                    {draft.endMode !== "single" && (
                        <FieldRow
                            argId="concurrency"
                            label={t("desktop.toolArgs.concurrencyLabel")}
                            explicit={draft.concurrency !== ""}
                        >
                            <Figure
                                value={draft.concurrency}
                                label={t("desktop.toolArgs.concurrencyLabel")}
                                placeholder={defaultPlaceholder(allArgs, "concurrency")}
                                unit={argUnitLabel("games", concurrency) ?? undefined}
                                onChange={(value) => change({ concurrency: value })}
                            />
                        </FieldRow>
                    )}
                    <FieldRow
                        argId="threads"
                        label={t("desktop.toolsMatch.engineResourcesLabel")}
                        explicit={draft.threads !== "" || draft.hashMb !== ""}
                    >
                        <Figure
                            value={draft.threads}
                            label={t("desktop.toolArgs.threadsLabel")}
                            placeholder={defaultPlaceholder(allArgs, "threads")}
                            unit={argUnitLabel("threads", threads) ?? undefined}
                            onChange={(value) => change({ threads: value })}
                        />
                        <Figure
                            value={draft.hashMb}
                            label={t("desktop.toolArgs.hashLabel")}
                            placeholder={defaultPlaceholder(allArgs, "hash_mb")}
                            unit={t("desktop.toolsMatch.hashUnit")}
                            onChange={(value) => change({ hashMb: value })}
                        />
                    </FieldRow>
                    <FieldRow
                        explicit={draft.startposFile !== ""}
                        errors={argErrors(["startpos_file", "startpos_order"])}
                        argId="startpos_file"
                        label={t("desktop.toolArgs.startposFileLabel")}
                        note={
                            draft.startposFile === ""
                                ? t("desktop.toolsMatch.noStartposHint")
                                : undefined
                        }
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
                            onClick={() => {
                                void pick("open_file", draft.startposFile, []).then((picked) => {
                                    if (picked !== null) change({ startposFile: picked });
                                });
                            }}
                        >
                            {t("desktop.toolsForm.chooseButton")}
                        </Button>
                        {draft.startposFile !== "" && orderOptions && (
                            <NativeSelect
                                value={draft.startposOrder}
                                aria-label={t("desktop.toolArgs.startposOrderLabel")}
                                onChange={(event) => change({ startposOrder: event.target.value })}
                                className={cn(
                                    CONTROL_CLASS,
                                    "py-0",
                                    draft.startposOrder === "" ? UNSET_CLASS : SET_CLASS,
                                )}
                                wrapperClassName="w-56 shrink-0"
                            >
                                <option value="">
                                    {t("desktop.toolsMatch.orderDefaultOption")}
                                </option>
                                {orderOptions.map((option) => (
                                    <option key={option.name} value={option.name}>
                                        {startposOrderLabel(option.name)}
                                    </option>
                                ))}
                            </NativeSelect>
                        )}
                    </FieldRow>
                    <FieldRow
                        explicit={draft.outDir !== ""}
                        errors={argErrors(["out_dir"])}
                        argId="out_dir"
                        label={t("desktop.toolArgs.outputDirLabel")}
                        note={t("desktop.toolsMatch.outDirHint")}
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
                                    draft: { ...loaded.draft, players, outDir },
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
                                    // 選んだ場所そのものでなく、その中に対局ごとのフォルダを作る。
                                    setLoaded({
                                        ...loaded,
                                        outDirAuto: true,
                                        outBase: picked,
                                        draft: { ...loaded.draft, players },
                                    });
                                });
                            }}
                        >
                            {t("desktop.toolsForm.chooseButton")}
                        </Button>
                    </FieldRow>
                </div>
            </section>
        </>
    );

    return (
        <div className="flex flex-col gap-3">
            <div>
                <Button variant="outline" size="sm" onClick={onBack}>
                    {t("desktop.toolsForm.backButton")}
                </Button>
            </div>
            <header className="flex flex-col gap-1">
                <h1 className={PAGE_TITLE_CLASS}>{displayName}</h1>
                <p className="font-mono text-xs text-wafuu-sumi-light">{TOOL_NAME}</p>
            </header>
            {loaded.unsupported ? (
                <div className="flex flex-col items-start gap-3 pt-2">
                    <p className="text-sm text-wafuu-sumi">
                        {t("desktop.toolsMatch.unsupportedMessage")}
                    </p>
                    <Button variant="outline" onClick={() => onOpenGeneric(initialValues)}>
                        {t("desktop.toolsMatch.openGenericButton")}
                    </Button>
                </div>
            ) : (
                <FormLayout
                    toolName={TOOL_NAME}
                    launcher={launcher}
                    runLabel={runLabel}
                    errors={[...managedIssue, ...issues.all]}
                    warnings={warningViews(result?.warnings ?? [], allArgs)}
                    notices={notices}
                    pristine={blockingProblems.length > 0}
                    title={title}
                    defaultTitle={defaultTitle}
                    nnueNames={nnueNamesOf(nnues)}
                    summary={summary}
                    onRetry={resourceError !== undefined ? retry : undefined}
                    onTitleChange={setTitle}
                >
                    <div className="flex min-w-0 flex-col gap-4">
                        <ToolForm
                            toolName={TOOL_NAME}
                            args={extraArgs}
                            draft={draft.extra}
                            values={built.values}
                            errors={
                                blockingProblems.length > 0
                                    ? new Map()
                                    : managedIssue.length > 0
                                      ? new Map([
                                            ...issues.byArg,
                                            [
                                                "usi_options",
                                                [
                                                    ...managedIssue,
                                                    ...(issues.byArg.get("usi_options") ?? []),
                                                ],
                                            ],
                                        ])
                                      : issues.byArg
                            }
                            allArgs={allArgs}
                            restoreIssues={[]}
                            engines={engines}
                            leading={dedicated}
                            onDraftChange={(extra) => change({ extra })}
                        />
                        <div>
                            <Button
                                variant="outline"
                                size="sm"
                                onClick={() => onOpenGeneric(built.values)}
                            >
                                {t("desktop.toolsMatch.openGenericButton")}
                            </Button>
                        </div>
                    </div>
                </FormLayout>
            )}
        </div>
    );
}

/** 「詳細」に並べる引数。全部を畳んだ 1 つの節にする。 */
function matchExtraArgs(description: ToolDescribe): ArgSpec[] {
    return activeArgs(description)
        .filter((arg) => !MATCH_OWNED_ARGS.has(arg.id) && !MATCH_UNSUPPORTED_ARGS.has(arg.id))
        .map((arg) => ({ ...arg, ui: { ...arg.ui, section: "advanced" } }));
}

function engineName(engines: readonly EngineChoice[], engineId: string): string {
    const choice = engines.find((candidate) => candidate.id === engineId);
    if (!choice) return engineId;
    return isBundledEngine(engineId) ? "rshogi" : engineChoiceLabel(choice);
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

const ORDER_LABELS: Record<string, SimpleMessageId> = {
    random: "desktop.toolsMatch.randomOrderOption",
    sequential: "desktop.toolsMatch.sequentialOrderOption",
    cycle: "desktop.toolsMatch.cycleOrderOption",
};

function startposOrderLabel(name: string): string {
    const id = ORDER_LABELS[name];
    return id ? t(id) : name;
}
