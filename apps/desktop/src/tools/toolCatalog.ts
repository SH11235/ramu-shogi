import { type SimpleMessageId, t } from "@shogi/i18n";
import type { ArgSpec } from "./api";

export type ToolGroup = "compare" | "make" | "refine" | "other";

export type ToolScreen = "match" | "data" | "gensfen";

interface ToolEntry {
    group: ToolGroup;
    /**
     * 専用の設定の画面。`match` は一部の引数を専用の画面で扱えないので、汎用のフォームを
     * 「そのほかのツール」からも開ける。`data`・`gensfen` は専用の画面の「詳細」に残りの引数を全部並べる。
     */
    screen?: ToolScreen;
    name: SimpleMessageId;
    description: SimpleMessageId;
    stopHint: SimpleMessageId;
    /** 引数の id → ラベルの文言。載っていない引数は CLI の help をそのまま出す。 */
    args: Record<string, SimpleMessageId>;
    /**
     * 引数の id → その引数に意味を持たせる親の引数の id。親を指定するまで、フォームに並べない。
     * 引数定義の `requires` に載らない関係 (SPRT の仮説と SPRT のスイッチ) を画面側で補う。
     */
    shownWith?: Record<string, string>;
    /**
     * 既定の意味の言葉。既定値が番兵 (0・無し) の引数と、引数定義には既定値が載らないが
     * ツールの中に既定を持つ引数に付ける。
     */
    defaultWords?: Record<string, SimpleMessageId>;
    /** 引数の id → 欄の下の 1 行。引数定義の書式の例 (`format_hint`) より優先する。 */
    hints?: Record<string, SimpleMessageId>;
}

/** 目的の言葉で並べる順。CLI の名前は入口に出さない。 */
const TOOLS: Record<string, ToolEntry> = {
    tournament: {
        group: "compare",
        screen: "match",
        name: "desktop.toolNames.tournamentName",
        description: "desktop.toolNames.tournamentDescription",
        stopHint: "desktop.toolNames.tournamentStopHint",
        args: {
            engines: "desktop.toolArgs.enginesLabel",
            engine_labels: "desktop.toolArgs.engineLabelsLabel",
            games: "desktop.toolArgs.gamesPerPairLabel",
            single_game: "desktop.toolArgs.singleGameLabel",
            concurrency: "desktop.toolArgs.concurrencyLabel",
            out_dir: "desktop.toolArgs.outputDirLabel",
            startpos_file: "desktop.toolArgs.startposFileLabel",
            nodes: "desktop.toolArgs.nodesLabel",
            byoyomi: "desktop.toolArgs.byoyomiLabel",
            depth: "desktop.toolArgs.searchDepthLabel",
            threads: "desktop.toolArgs.threadsLabel",
            sprt: "desktop.toolArgs.sprtStopLabel",
            base_label: "desktop.toolArgs.baseLabelLabel",
            sprt_test_label: "desktop.toolArgs.sprtTestLabelLabel",
            sprt_base_label: "desktop.toolArgs.sprtBaseLabelLabel",
            sprt_nelo0: "desktop.toolArgs.sprtNelo0Label",
            sprt_nelo1: "desktop.toolArgs.sprtNelo1Label",
            sprt_alpha: "desktop.toolArgs.sprtAlphaLabel",
            sprt_beta: "desktop.toolArgs.sprtBetaLabel",
            preserve_start_history: "desktop.toolArgs.preserveStartHistoryLabel",
            max_live_engines_per_worker: "desktop.toolArgs.maxLiveEnginesLabel",
            btime: "desktop.toolArgs.btimeLabel",
            binc: "desktop.toolArgs.bincLabel",
            wtime: "desktop.toolArgs.wtimeLabel",
            winc: "desktop.toolArgs.wincLabel",
            nps_scaling: "desktop.toolArgs.npsScalingLabel",
            reference_nps: "desktop.toolArgs.referenceNpsLabel",
            min_nps_ratio: "desktop.toolArgs.minNpsRatioLabel",
            cpu_affinity: "desktop.toolArgs.cpuAffinityLabel",
            hash_mb: "desktop.toolArgs.hashLabel",
            usi_options: "desktop.toolArgs.usiOptionsLabel",
            engine_usi_options: "desktop.toolArgs.engineUsiOptionsLabel",
            ponder: "desktop.toolArgs.ponderLabel",
            strict_engine_usi_option: "desktop.toolArgs.strictEngineUsiOptionLabel",
            engine_params_files: "desktop.toolArgs.engineParamsFilesLabel",
            max_moves: "desktop.toolArgs.maxMovesLabel",
            adjudicate_resign: "desktop.toolArgs.adjudicateResignLabel",
            adjudicate_win: "desktop.toolArgs.adjudicateWinLabel",
            adjudicate_draw: "desktop.toolArgs.adjudicateDrawLabel",
            adjudicate_agreement: "desktop.toolArgs.adjudicateAgreementLabel",
            startpos_order: "desktop.toolArgs.startposOrderLabel",
            seed: "desktop.toolArgs.seedLabel",
            report_interval: "desktop.toolArgs.reportIntervalLabel",
            timeout_margin_ms: "desktop.toolArgs.timeoutMarginLabel",
            engine_nodes: "desktop.toolArgs.engineNodesLabel",
            sprt_report_interval: "desktop.toolArgs.sprtReportIntervalLabel",
        },
        shownWith: {
            sprt_test_label: "sprt",
            sprt_base_label: "sprt",
            sprt_nelo0: "sprt",
            sprt_nelo1: "sprt",
            sprt_alpha: "sprt",
            sprt_beta: "sprt",
            sprt_report_interval: "sprt",
        },
        defaultWords: {
            byoyomi: "desktop.toolsForm.notUsedWord",
            btime: "desktop.toolsForm.notUsedWord",
            binc: "desktop.toolsForm.notUsedWord",
            wtime: "desktop.toolsForm.sameAsSenteWord",
            winc: "desktop.toolsForm.sameAsSenteWord",
            seed: "desktop.toolsForm.randomEachTimeWord",
            adjudicate_resign: "desktop.toolsForm.notUsedWord",
            adjudicate_win: "desktop.toolsForm.notUsedWord",
            adjudicate_draw: "desktop.toolsForm.notUsedWord",
            adjudicate_agreement: "desktop.toolsForm.notUsedWord",
        },
    },
    analyze_selfplay: {
        group: "compare",
        name: "desktop.toolNames.analyzeSelfplayName",
        description: "desktop.toolNames.analyzeSelfplayDescription",
        stopHint: "desktop.toolNames.analyzeSelfplayStopHint",
        args: {
            files: "desktop.toolArgs.gameLogsLabel",
            sprt: "desktop.toolArgs.sprtLabel",
            by_startpos: "desktop.toolArgs.byStartposLabel",
            json: "desktop.toolArgs.jsonOutputLabel",
            allow_partial: "desktop.toolArgs.allowPartialLabel",
            sprt_test_label: "desktop.toolArgs.sprtTestLabelLabel",
            sprt_base_label: "desktop.toolArgs.sprtBaseLabelLabel",
            sprt_nelo0: "desktop.toolArgs.sprtNelo0Label",
            sprt_nelo1: "desktop.toolArgs.sprtNelo1Label",
            sprt_alpha: "desktop.toolArgs.sprtAlphaLabel",
            sprt_beta: "desktop.toolArgs.sprtBetaLabel",
            adjudication_sweep: "desktop.toolArgs.adjudicationSweepLabel",
            sweep_scores: "desktop.toolArgs.sweepScoresLabel",
            sweep_movecounts: "desktop.toolArgs.sweepMovecountsLabel",
        },
        shownWith: {
            sprt_test_label: "sprt",
            sprt_base_label: "sprt",
            sprt_nelo0: "sprt",
            sprt_nelo1: "sprt",
            sprt_alpha: "sprt",
            sprt_beta: "sprt",
            sweep_scores: "adjudication_sweep",
            sweep_movecounts: "adjudication_sweep",
        },
    },
    gensfen: {
        group: "make",
        screen: "gensfen",
        name: "desktop.toolNames.gensfenName",
        description: "desktop.toolNames.gensfenDescription",
        stopHint: "desktop.toolNames.gensfenStopHint",
        args: {
            games: "desktop.toolArgs.gamesLabel",
            concurrency: "desktop.toolArgs.concurrencyLabel",
            nodes: "desktop.toolArgs.nodesLabel",
            depth: "desktop.toolArgs.searchDepthLabel",
            byoyomi: "desktop.toolArgs.byoyomiLabel",
            out_dir: "desktop.toolArgs.outputDirLabel",
            startpos_file: "desktop.toolArgs.startposFileLabel",
            native: "desktop.toolArgs.nativeEngineLabel",
            eval_file: "desktop.toolArgs.nnueLabel",
            bucket_mode: "desktop.toolArgs.bucketModeLabel",
            progress_buckets: "desktop.toolArgs.progressBucketsLabel",
            progress_file: "desktop.toolArgs.progressCoeffLabel",
            fv_scale: "desktop.toolArgs.fvScaleLabel",
            engine_path: "desktop.toolArgs.externalEngineLabel",
            usi_options: "desktop.toolArgs.engineUsiOptionsAllLabel",
            threads: "desktop.toolArgs.threadsLabel",
            hash_mb: "desktop.toolArgs.hashLabel",
            max_moves: "desktop.toolArgs.maxMovesLabel",
            nodes_max: "desktop.toolArgs.nodesMaxLabel",
            eval_limit: "desktop.toolArgs.evalLimitLabel",
            eval_limit_plies: "desktop.toolArgs.evalLimitPliesLabel",
            search_params_file: "desktop.toolArgs.searchParamsFileLabel",
            random_multi_pv: "desktop.toolArgs.randomMultiPvLabel",
            random_multi_pv_diff: "desktop.toolArgs.randomMultiPvDiffLabel",
            random_move_count: "desktop.toolArgs.randomMoveCountLabel",
            random_move_min_ply: "desktop.toolArgs.randomMoveMinPlyLabel",
            random_move_max_ply: "desktop.toolArgs.randomMoveMaxPlyLabel",
            random_move_see_min: "desktop.toolArgs.randomMoveSeeMinLabel",
            random_move_eval_limit: "desktop.toolArgs.randomMoveEvalLimitLabel",
            log_info: "desktop.toolArgs.logInfoLabel",
            omit_diversions: "desktop.toolArgs.omitDiversionsLabel",
            emit_eval_file: "desktop.toolArgs.emitEvalFileLabel",
            emit_metrics: "desktop.toolArgs.emitMetricsLabel",
            output_training_data: "desktop.toolArgs.trainingDataPathLabel",
            emit_game_id_sidecar: "desktop.toolArgs.gameIdSidecarLabel",
            skip_initial_ply: "desktop.toolArgs.skipInitialPlyLabel",
            skip_in_check: "desktop.toolArgs.skipInCheckLabel",
            training_data_format: "desktop.toolArgs.trainingDataFormatLabel",
            hcpe3_policy_total: "desktop.toolArgs.hcpe3PolicyTotalLabel",
            hcpe3_policy_temp: "desktop.toolArgs.hcpe3PolicyTempLabel",
            hcpe3_eval_drop_threshold: "desktop.toolArgs.hcpe3EvalDropLabel",
        },
        defaultWords: {
            byoyomi: "desktop.toolsForm.notUsedWord",
            fv_scale: "desktop.toolsForm.autoWord",
            native: "desktop.toolsForm.onChoiceLabel",
            keep_tt: "desktop.toolsForm.offChoiceLabel",
            startpos_no_repeat: "desktop.toolsForm.onChoiceLabel",
            dedup_hash_size: "desktop.toolsForm.dedupTableDefaultWord",
        },
    },
    rescore_psv: {
        group: "make",
        screen: "data",
        name: "desktop.toolNames.rescorePsvName",
        description: "desktop.toolNames.rescorePsvDescription",
        stopHint: "desktop.toolNames.rescorePsvStopHint",
        args: {
            input: "desktop.toolArgs.inputFilesLabel",
            output_dir: "desktop.toolArgs.outputDirLabel",
            use_qsearch: "desktop.toolArgs.useQsearchLabel",
            search_depth: "desktop.toolArgs.searchDepthLabel",
            threads: "desktop.toolArgs.threadsLabel",
            nnue: "desktop.toolArgs.nnueLabel",
            ls_bucket_mode: "desktop.toolArgs.bucketModeLabel",
            ls_progress_buckets: "desktop.toolArgs.progressBucketsLabel",
            ls_progress_coeff: "desktop.toolArgs.progressCoeffLabel",
            engine: "desktop.toolArgs.externalEngineLabel",
            engine_nodes: "desktop.toolArgs.engineNodesEachLabel",
            usi_options: "desktop.toolArgs.engineUsiOptionsAllLabel",
            engine_timeout: "desktop.toolArgs.engineTimeoutLabel",
            engine_threads: "desktop.toolArgs.engineThreadsLabel",
            emit_bestmove: "desktop.toolArgs.emitBestmoveLabel",
            hash_mb: "desktop.toolArgs.hashLabel",
            max_nodes: "desktop.toolArgs.maxNodesLabel",
            max_time: "desktop.toolArgs.maxTimeLabel",
            apply_qsearch_leaf: "desktop.toolArgs.applyQsearchLeafLabel",
            max_ply: "desktop.toolArgs.qsearchMaxPlyLabel",
            out_scores: "desktop.toolArgs.outScoresLabel",
            skip_in_check: "desktop.toolArgs.skipInCheckLabel",
        },
        hints: { input: "desktop.toolArgs.inputGlobHint" },
        defaultWords: {
            threads: "desktop.toolsForm.autoWord",
            max_nodes: "desktop.toolsForm.unlimitedWord",
            max_time: "desktop.toolsForm.unlimitedWord",
        },
    },
    validate_psv: {
        group: "refine",
        screen: "data",
        name: "desktop.toolNames.validatePsvName",
        description: "desktop.toolNames.validatePsvDescription",
        stopHint: "desktop.toolNames.validatePsvStopHint",
        args: {
            data: "desktop.toolArgs.inputFilesLabel",
            input_dir: "desktop.toolArgs.inputDirLabel",
            pattern: "desktop.toolArgs.inputPatternLabel",
            output: "desktop.toolArgs.cleanOutputLabel",
            threads: "desktop.toolArgs.threadsLabel",
        },
        defaultWords: { threads: "desktop.toolsForm.autoWord" },
    },
    psv_profile: {
        group: "refine",
        screen: "data",
        name: "desktop.toolNames.psvProfileName",
        description: "desktop.toolNames.psvProfileDescription",
        stopHint: "desktop.toolNames.psvProfileStopHint",
        args: {
            inputs: "desktop.toolArgs.inputFilesLabel",
            json: "desktop.toolArgs.profileJsonLabel",
            games: "desktop.toolArgs.profileGamesLabel",
            threads: "desktop.toolArgs.threadsLabel",
        },
        defaultWords: { threads: "desktop.toolsForm.autoWord" },
    },
    shuffle_psv: {
        group: "refine",
        screen: "data",
        name: "desktop.toolNames.shufflePsvName",
        description: "desktop.toolNames.shufflePsvDescription",
        stopHint: "desktop.toolNames.shufflePsvStopHint",
        args: {
            input: "desktop.toolArgs.inputFileLabel",
            output: "desktop.toolArgs.outputFileLabel",
            seed: "desktop.toolArgs.seedLabel",
            chunk_size: "desktop.toolArgs.chunkSizeLabel",
        },
        defaultWords: {
            seed: "desktop.toolsForm.randomEachTimeWord",
            chunk_size: "desktop.toolsForm.allAtOnceWord",
        },
    },
    split_psv: {
        group: "refine",
        screen: "data",
        name: "desktop.toolNames.splitPsvName",
        description: "desktop.toolNames.splitPsvDescription",
        stopHint: "desktop.toolNames.splitPsvStopHint",
        args: {
            input: "desktop.toolArgs.inputFileLabel",
            output_prefix: "desktop.toolArgs.outputPrefixLabel",
            records_per_file: "desktop.toolArgs.recordsPerFileLabel",
            bytes_per_file: "desktop.toolArgs.bytesPerFileLabel",
        },
    },
    merge_psv: {
        group: "refine",
        screen: "data",
        name: "desktop.toolNames.mergePsvName",
        description: "desktop.toolNames.mergePsvDescription",
        stopHint: "desktop.toolNames.mergePsvStopHint",
        args: {
            input: "desktop.toolArgs.inputFilesLabel",
            input_dir: "desktop.toolArgs.inputDirLabel",
            pattern: "desktop.toolArgs.inputPatternLabel",
            recursive: "desktop.toolArgs.recursiveLabel",
            output: "desktop.toolArgs.outputFileLabel",
        },
    },
    filter_teacher_data: {
        group: "refine",
        screen: "data",
        name: "desktop.toolNames.filterTeacherDataName",
        description: "desktop.toolNames.filterTeacherDataDescription",
        stopHint: "desktop.toolNames.filterTeacherDataStopHint",
        args: {
            input: "desktop.toolArgs.inputFileLabel",
            output: "desktop.toolArgs.outputFileLabel",
            filter_in_check: "desktop.toolArgs.filterInCheckLabel",
            score_abs_max: "desktop.toolArgs.scoreAbsMaxLabel",
            score_clip: "desktop.toolArgs.scoreClipLabel",
            ply_min: "desktop.toolArgs.plyMinLabel",
            stats: "desktop.toolArgs.statsLabel",
            stats_only: "desktop.toolArgs.statsOnlyLabel",
        },
    },
    psv_dedup: {
        group: "refine",
        screen: "data",
        name: "desktop.toolNames.psvDedupName",
        description: "desktop.toolNames.psvDedupDescription",
        stopHint: "desktop.toolNames.psvDedupStopHint",
        args: {
            input: "desktop.toolArgs.inputFilesLabel",
            input_dir: "desktop.toolArgs.inputDirLabel",
            pattern: "desktop.toolArgs.inputPatternLabel",
            output: "desktop.toolArgs.outputFileLabel",
            max_positions: "desktop.toolArgs.maxPositionsLabel",
        },
        defaultWords: { max_positions: "desktop.toolsForm.allRecordsWord" },
    },
    preprocess_psv: {
        group: "refine",
        screen: "data",
        name: "desktop.toolNames.preprocessPsvName",
        description: "desktop.toolNames.preprocessPsvDescription",
        stopHint: "desktop.toolNames.preprocessPsvStopHint",
        args: {
            input: "desktop.toolArgs.inputFileLabel",
            output: "desktop.toolArgs.outputFileLabel",
            nnue: "desktop.toolArgs.nnueLabel",
            rescore: "desktop.toolArgs.rescoreAfterLabel",
            skip_in_check: "desktop.toolArgs.skipInCheckLabel",
            threads: "desktop.toolArgs.threadsLabel",
            ls_bucket_mode: "desktop.toolArgs.bucketModeLabel",
            ls_progress_buckets: "desktop.toolArgs.progressBucketsLabel",
            ls_progress_coeff: "desktop.toolArgs.progressCoeffLabel",
        },
    },
};

export const TOOL_ORDER: readonly string[] = Object.keys(TOOLS);

/** 文言の表が鍵に使っている引数の id (ラベル・親の引数・既定の言葉・書式の説明)。 */
export function catalogArgIds(toolName: string): string[] {
    const entry = TOOLS[toolName];
    if (!entry) return [];
    return [
        ...new Set([
            ...Object.keys(entry.args),
            ...Object.entries(entry.shownWith ?? {}).flat(),
            ...Object.keys(entry.defaultWords ?? {}),
            ...Object.keys(entry.hints ?? {}),
        ]),
    ];
}

export const TOOL_GROUPS: readonly { group: ToolGroup; label: SimpleMessageId }[] = [
    { group: "compare", label: "desktop.toolsHome.compareGroupLabel" },
    { group: "make", label: "desktop.toolsHome.makeGroupLabel" },
    { group: "refine", label: "desktop.toolsHome.refineGroupLabel" },
    { group: "other", label: "desktop.toolsHome.otherGroupLabel" },
];

export function toolGroup(toolName: string): ToolGroup {
    return TOOLS[toolName]?.group ?? "other";
}

export function toolScreen(toolName: string): ToolScreen | null {
    return TOOLS[toolName]?.screen ?? null;
}

/** 専用の画面とは別に、汎用のフォームの入口も出すツールか。 */
export function hasGenericEntry(toolName: string): boolean {
    return TOOLS[toolName]?.screen === "match";
}

/** 欄の下に出す書式の説明。表に無ければ、引数定義の例をそのまま使う。 */
export function argHint(toolName: string, arg: ArgSpec): string | null {
    const id = TOOLS[toolName]?.hints?.[arg.id];
    if (id) return t(id);
    return arg.ui.format_hint
        ? t("desktop.toolsForm.formatHintMessage", { example: arg.ui.format_hint })
        : null;
}

/** 目的の言葉。表に無いツール (外部の置き場のもの) は CLI の名前で出す。 */
export function toolDisplayName(toolName: string): string {
    const entry = TOOLS[toolName];
    return entry ? t(entry.name) : toolName;
}

export function toolPurpose(toolName: string, about: string | null): string {
    const entry = TOOLS[toolName];
    return entry ? t(entry.description) : (about ?? "");
}

export function toolStopHint(toolName: string): string {
    const entry = TOOLS[toolName];
    return t(entry ? entry.stopHint : "desktop.toolsJob.stopDefaultHint");
}

export interface ArgText {
    label: string;
    /** 文言の表に無い引数は、ラベルが CLI の名前になるので help を添える。表にあれば null。 */
    help: string | null;
    /** ラベルが CLI の名前 (等幅で出す) か。 */
    cli: boolean;
}

export function argText(toolName: string, arg: ArgSpec): ArgText {
    const id = TOOLS[toolName]?.args[arg.id];
    if (id) return { label: t(id), help: null, cli: false };
    const cliName = arg.long ? `--${arg.long}` : arg.id;
    return { label: cliName, help: arg.help, cli: true };
}

export function argShownWith(toolName: string, argId: string): string | null {
    return TOOLS[toolName]?.shownWith?.[argId] ?? null;
}

const BOOL_WORDS: Record<string, SimpleMessageId> = {
    true: "desktop.toolsForm.onChoiceLabel",
    false: "desktop.toolsForm.offChoiceLabel",
};

/** 既定値を数や `false` のまま見せても意味が読めない引数の、既定の意味の言葉。無ければ null。 */
export function argDefaultWord(toolName: string, arg: ArgSpec): string | null {
    const id = TOOLS[toolName]?.defaultWords?.[arg.id];
    if (id) return t(id);
    const only = arg.default?.length === 1 ? arg.default[0] : null;
    if (arg.value.kind === "bool" && only !== null && BOOL_WORDS[only]) return t(BOOL_WORDS[only]);
    return null;
}

export function argLabel(toolName: string, arg: ArgSpec): string {
    return argText(toolName, arg).label;
}

const SECTION_TITLES: Record<string, SimpleMessageId> = {
    basic: "desktop.toolsForm.basicSectionTitle",
    io: "desktop.toolsForm.ioSectionTitle",
    engine: "desktop.toolsForm.engineSectionTitle",
    time: "desktop.toolsForm.timeSectionTitle",
    search: "desktop.toolsForm.searchSectionTitle",
    output: "desktop.toolsForm.outputSectionTitle",
    advanced: "desktop.toolsForm.advancedSectionTitle",
    danger: "desktop.toolsForm.dangerSectionTitle",
};

export function sectionTitle(section: string): string {
    return t(SECTION_TITLES[section] ?? "desktop.toolsForm.advancedSectionTitle");
}

const ARG_UNITS: Record<string, SimpleMessageId> = {
    records: "desktop.toolsForm.recordsUnit",
    bytes: "desktop.toolsForm.bytesUnit",
    mib: "desktop.toolsForm.mibUnit",
    ms: "desktop.toolsForm.msUnit",
    games: "desktop.toolsForm.gamesUnit",
    nodes: "desktop.toolsForm.nodesUnit",
    threads: "desktop.toolsForm.threadsUnit",
    plies: "desktop.toolsForm.pliesUnit",
};

export function argUnitLabel(unit: string | null): string | null {
    // 評価値は単位を添えずに数だけで読ませる。
    if (!unit || unit === "cp") return null;
    const id = ARG_UNITS[unit];
    return id ? t(id) : unit;
}

const DANGER_TEXTS: Record<string, SimpleMessageId> = {
    overwrites_output: "desktop.toolsForm.overwritesOutputDanger",
    truncates_output: "desktop.toolsForm.truncatesOutputDanger",
};

export function dangerText(danger: string): string {
    return t(DANGER_TEXTS[danger] ?? "desktop.toolsForm.otherDanger");
}
