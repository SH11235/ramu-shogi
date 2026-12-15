import { type SimpleMessageId, t } from "@shogi/i18n";
import type { ToolArg } from "./types";

export type ToolGroup = "compare" | "make" | "refine" | "other";

interface ToolEntry {
    group: ToolGroup;
    name: SimpleMessageId;
    description: SimpleMessageId;
    stopHint: SimpleMessageId;
    /** 引数の id → ラベルの文言。載っていない引数は CLI の help をそのまま出す。 */
    args: Record<string, SimpleMessageId>;
}

/** 目的の言葉で並べる順。CLI の名前は入口に出さない。 */
const TOOLS: Record<string, ToolEntry> = {
    tournament: {
        group: "compare",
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
