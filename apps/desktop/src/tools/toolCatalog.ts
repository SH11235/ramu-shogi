import { type SimpleMessageId, t } from "@shogi/i18n";
import type { ToolArg } from "./types";

export type ToolGroup = "compare" | "make" | "refine" | "other";

interface ToolEntry {
    group: ToolGroup;
    /** 専用の設定の画面を持つか。持つツールは、汎用のフォームを「そのほかのツール」からも開ける。 */
    dedicated?: boolean;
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
    /** 既定値が番兵 (0・無し) の引数の、既定の意味の言葉。 */
    defaultWords?: Record<string, SimpleMessageId>;
}

/** 目的の言葉で並べる順。CLI の名前は入口に出さない。 */
const TOOLS: Record<string, ToolEntry> = {
    tournament: {
        group: "compare",
        dedicated: true,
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
        name: "desktop.toolNames.gensfenName",
        description: "desktop.toolNames.gensfenDescription",
        stopHint: "desktop.toolNames.gensfenStopHint",
        args: {
            eval_file: "desktop.toolArgs.nnueLabel",
            games: "desktop.toolArgs.gamesLabel",
            out_dir: "desktop.toolArgs.outputDirLabel",
            concurrency: "desktop.toolArgs.concurrencyLabel",
            nodes: "desktop.toolArgs.nodesLabel",
            depth: "desktop.toolArgs.searchDepthLabel",
            startpos_file: "desktop.toolArgs.startposFileLabel",
        },
    },
    rescore_psv: {
        group: "make",
        name: "desktop.toolNames.rescorePsvName",
        description: "desktop.toolNames.rescorePsvDescription",
        stopHint: "desktop.toolNames.rescorePsvStopHint",
        args: {
            input: "desktop.toolArgs.inputFilesLabel",
            output_dir: "desktop.toolArgs.outputDirLabel",
            nnue: "desktop.toolArgs.nnueLabel",
            search_depth: "desktop.toolArgs.searchDepthLabel",
            threads: "desktop.toolArgs.threadsLabel",
        },
    },
    validate_psv: {
        group: "refine",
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
    },
    psv_profile: {
        group: "refine",
        name: "desktop.toolNames.psvProfileName",
        description: "desktop.toolNames.psvProfileDescription",
        stopHint: "desktop.toolNames.psvProfileStopHint",
        args: {
            inputs: "desktop.toolArgs.inputFilesLabel",
            json: "desktop.toolArgs.profileJsonLabel",
            games: "desktop.toolArgs.profileGamesLabel",
            threads: "desktop.toolArgs.threadsLabel",
        },
    },
    shuffle_psv: {
        group: "refine",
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
        name: "desktop.toolNames.mergePsvName",
        description: "desktop.toolNames.mergePsvDescription",
        stopHint: "desktop.toolNames.mergePsvStopHint",
        args: {
            input: "desktop.toolArgs.inputFilesLabel",
            input_dir: "desktop.toolArgs.inputDirLabel",
            pattern: "desktop.toolArgs.inputPatternLabel",
            output: "desktop.toolArgs.outputFileLabel",
        },
    },
    filter_teacher_data: {
        group: "refine",
        name: "desktop.toolNames.filterTeacherDataName",
        description: "desktop.toolNames.filterTeacherDataDescription",
        stopHint: "desktop.toolNames.filterTeacherDataStopHint",
        args: {
            input: "desktop.toolArgs.inputFileLabel",
            output: "desktop.toolArgs.outputFileLabel",
            filter_in_check: "desktop.toolArgs.filterInCheckLabel",
            score_abs_max: "desktop.toolArgs.scoreAbsMaxLabel",
            ply_min: "desktop.toolArgs.plyMinLabel",
        },
    },
    psv_dedup: {
        group: "refine",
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
    },
    preprocess_psv: {
        group: "refine",
        name: "desktop.toolNames.preprocessPsvName",
        description: "desktop.toolNames.preprocessPsvDescription",
        stopHint: "desktop.toolNames.preprocessPsvStopHint",
        args: {
            input: "desktop.toolArgs.inputFileLabel",
            output: "desktop.toolArgs.outputFileLabel",
            nnue: "desktop.toolArgs.nnueLabel",
            threads: "desktop.toolArgs.threadsLabel",
        },
    },
};

export const TOOL_ORDER: readonly string[] = Object.keys(TOOLS);

export const TOOL_GROUPS: readonly { group: ToolGroup; label: SimpleMessageId }[] = [
    { group: "compare", label: "desktop.toolsHome.compareGroupLabel" },
    { group: "make", label: "desktop.toolsHome.makeGroupLabel" },
    { group: "refine", label: "desktop.toolsHome.refineGroupLabel" },
    { group: "other", label: "desktop.toolsHome.otherGroupLabel" },
];

export function toolGroup(toolName: string): ToolGroup {
    return TOOLS[toolName]?.group ?? "other";
}

export function hasDedicatedScreen(toolName: string): boolean {
    return TOOLS[toolName]?.dedicated === true;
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

export function argText(toolName: string, arg: ToolArg): ArgText {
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
export function argDefaultWord(toolName: string, arg: ToolArg): string | null {
    const id = TOOLS[toolName]?.defaultWords?.[arg.id];
    if (id) return t(id);
    const only = arg.default?.length === 1 ? arg.default[0] : null;
    if (arg.value.kind === "bool" && only !== null && BOOL_WORDS[only]) return t(BOOL_WORDS[only]);
    return null;
}

export function argLabel(toolName: string, arg: ToolArg): string {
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
    if (!unit) return null;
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
