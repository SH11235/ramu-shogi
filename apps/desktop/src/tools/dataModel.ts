import type { NnueMeta } from "@shogi/app-core";
import type { ArgSpec, NnuePaths, ToolDescribe, ToolValues, ValidationPlan } from "./api";
import { activeArgs, draftToValues, type FormDraft, restoreDraft } from "./formModel";
import {
    BUNDLED_ENGINE,
    childPath,
    isAbsolutePath,
    isBundledEngine,
    nnueIdOfPath,
    nnueUsiOptions,
    parentPath,
    type SavedEngineOptions,
    savedUsiOptions,
} from "./matchModel";
import { nativeNnueArgIds, nativeNnueValues, RESCORE_NNUE_ARGS } from "./nnueArgs";
import { engineReference } from "./useEngineChoices";

/** 前の設定が指していたが、id を読み取れなかった評価関数。一覧に無いものとして選び直させる。 */
export const MISSING_NNUE = "missing";

export type DataInputSpec =
    /** ファイル 1 つ。 */
    | { kind: "single"; arg: string }
    /** 引数を繰り返して渡す複数のファイル。`glob` が真なら、`*` を使ったパスも書ける。 */
    | { kind: "many"; arg: string; glob: boolean }
    /** カンマ区切りの 1 つの文字列で渡す複数のファイルか、フォルダと読むファイル名の組。 */
    | {
          kind: "list_or_dir";
          listArg: string;
          dirArg: string;
          patternArg: string;
          recursiveArg: string | null;
      };

export interface DataOutputSpec {
    arg: string;
    kind: "file" | "dir" | "prefix";
    required: boolean;
    /** 入力を選んだときに、入力の隣の名前を入れておくか。 */
    suggest: boolean;
    /** 提案する名前に足す、中身を表す言葉。 */
    tag: string;
    /** 入力と違う拡張子で書く出力 (集計の JSON)。 */
    extension?: string;
    /** この引数が真のときは、出力を書かない。 */
    skippedBy?: string;
    /**
     * 既にある出力を、中身を確かめずに「済み」として飛ばすツールか。設定を変えて同じ出力先へ
     * もう一度実行しても、前の結果が残る。
     */
    skipsExisting?: boolean;
}

export type DataEvaluator = "none" | "optional" | "rescore";

export interface DataToolSpec {
    input: DataInputSpec;
    output: DataOutputSpec;
    /** 「設定」に並べる引数 (並べる順)。 */
    settings: readonly string[];
    /** 「出力先」に、主な出力に続けて並べる引数。 */
    outputExtras: readonly string[];
    evaluator: DataEvaluator;
}

const single = (arg = "input"): DataInputSpec => ({ kind: "single", arg });
const fileOutput = (tag: string, overrides: Partial<DataOutputSpec> = {}): DataOutputSpec => ({
    arg: "output",
    kind: "file",
    required: true,
    suggest: true,
    tag,
    ...overrides,
});

/** 教師データの加工の 9 ツール。専用の画面は、この表にあるツールだけを扱う。 */
export const DATA_TOOLS: Record<string, DataToolSpec> = {
    validate_psv: {
        input: {
            kind: "list_or_dir",
            listArg: "data",
            dirArg: "input_dir",
            patternArg: "pattern",
            recursiveArg: null,
        },
        output: fileOutput("valid", { required: false, suggest: false }),
        settings: [],
        outputExtras: [],
        evaluator: "none",
    },
    psv_profile: {
        input: { kind: "many", arg: "inputs", glob: false },
        output: fileOutput("profile", {
            arg: "json",
            required: false,
            suggest: false,
            extension: ".json",
        }),
        settings: ["games"],
        outputExtras: [],
        evaluator: "none",
    },
    shuffle_psv: {
        input: single(),
        output: fileOutput("shuffled"),
        settings: ["chunk_size", "seed"],
        outputExtras: [],
        evaluator: "none",
    },
    split_psv: {
        input: single(),
        output: {
            arg: "output_prefix",
            kind: "prefix",
            required: true,
            suggest: true,
            tag: "part",
        },
        settings: ["records_per_file", "bytes_per_file"],
        outputExtras: [],
        evaluator: "none",
    },
    merge_psv: {
        input: {
            kind: "list_or_dir",
            listArg: "input",
            dirArg: "input_dir",
            patternArg: "pattern",
            recursiveArg: "recursive",
        },
        output: fileOutput("merged"),
        settings: [],
        outputExtras: [],
        evaluator: "none",
    },
    filter_teacher_data: {
        input: single(),
        output: fileOutput("filtered", { required: false, skippedBy: "stats_only" }),
        settings: ["filter_in_check", "score_abs_max", "score_clip", "ply_min"],
        outputExtras: ["stats", "stats_only"],
        evaluator: "none",
    },
    psv_dedup: {
        input: {
            kind: "list_or_dir",
            listArg: "input",
            dirArg: "input_dir",
            patternArg: "pattern",
            recursiveArg: null,
        },
        output: fileOutput("dedup"),
        settings: [],
        outputExtras: [],
        evaluator: "none",
    },
    preprocess_psv: {
        input: single(),
        output: fileOutput("qsearch", { required: false }),
        settings: ["rescore", "skip_in_check", "threads"],
        outputExtras: [],
        evaluator: "optional",
    },
    rescore_psv: {
        input: { kind: "many", arg: "input", glob: true },
        output: {
            arg: "output_dir",
            kind: "dir",
            required: true,
            suggest: true,
            tag: "rescored",
            skipsExisting: true,
        },
        settings: ["threads"],
        outputExtras: [],
        evaluator: "rescore",
    },
};

export function dataToolSpec(toolName: string): DataToolSpec | null {
    return DATA_TOOLS[toolName] ?? null;
}

/** 評価値の付け直しの、評価の方法。1 つだけ選ぶ。 */
export type RescoreMethod = "static" | "qsearch" | "depth" | "engine";

export interface DataDraft {
    /** `list_or_dir` の入力を、ファイルで指すかフォルダで指すか。 */
    inputMode: "files" | "dir";
    files: string[];
    dir: string;
    output: string;
    /** 出力先を、入力から提案し直してよいか (利用者が自分で入れたら false)。 */
    outputAuto: boolean;
    /** 再実行の出力先を提案するときに避けるパス。 */
    avoidOutput: string | null;
    nnueId: string | null;
    method: RescoreMethod;
    depth: string;
    engineId: string;
    engineNodes: string;
    /** 専用の欄を持たない引数の入力。 */
    extra: FormDraft;
}

export function emptyDataDraft(): DataDraft {
    return {
        inputMode: "files",
        files: [],
        dir: "",
        output: "",
        outputAuto: true,
        avoidOutput: null,
        nnueId: null,
        method: "static",
        depth: "",
        engineId: BUNDLED_ENGINE,
        engineNodes: "",
        extra: {},
    };
}

const RESCORE_METHOD_ARGS = [
    "use_qsearch",
    "search_depth",
    "engine",
    "engine_nodes",
    "usi_options",
];

/** 専用の欄が値を決める引数。「詳細」のフォームには並べない。 */
export function dataOwnedArgs(spec: DataToolSpec, description: ToolDescribe): Set<string> {
    const owned = new Set<string>([spec.output.arg]);
    if (spec.input.kind === "list_or_dir") {
        owned.add(spec.input.listArg);
        owned.add(spec.input.dirArg);
    } else {
        owned.add(spec.input.arg);
    }
    if (spec.evaluator !== "none") {
        for (const id of nativeNnueArgIds(RESCORE_NNUE_ARGS)) owned.add(id);
    }
    if (!activeArgs(description).some((arg) => arg.id === "fv_scale")) owned.delete("fv_scale");
    if (spec.evaluator === "rescore") for (const id of RESCORE_METHOD_ARGS) owned.add(id);
    return owned;
}

/** フォルダで指すときだけ意味を持つ引数 (読むファイル名、下のフォルダも探す)。 */
function dirOnlyArgs(spec: DataToolSpec): string[] {
    if (spec.input.kind !== "list_or_dir") return [];
    return [spec.input.patternArg, ...(spec.input.recursiveArg ? [spec.input.recursiveArg] : [])];
}

export interface DataArgGroups {
    /** 専用の欄を持たない引数の全部 (`extra` の入力の対象)。 */
    extra: ArgSpec[];
    settings: ArgSpec[];
    outputExtras: ArgSpec[];
    dirOnly: ArgSpec[];
    /** 「詳細」に畳む残り。 */
    advanced: ArgSpec[];
}

export function dataArgGroups(description: ToolDescribe, spec: DataToolSpec): DataArgGroups {
    const owned = dataOwnedArgs(spec, description);
    const extra = activeArgs(description).filter((arg) => !owned.has(arg.id));
    const pick = (ids: readonly string[]) =>
        ids.flatMap((id) => extra.find((arg) => arg.id === id) ?? []);
    const settings = pick(spec.settings);
    const outputExtras = pick(spec.outputExtras);
    const dirOnly = pick(dirOnlyArgs(spec));
    const placed = new Set([...settings, ...outputExtras, ...dirOnly].map((arg) => arg.id));
    return {
        extra,
        settings,
        outputExtras,
        dirOnly,
        advanced: extra
            .filter((arg) => !placed.has(arg.id))
            .map((arg) => ({ ...arg, ui: { ...arg.ui, section: "advanced" } })),
    };
}

const GLOB_CHARS = /[*?[{]/;

function isGlobPath(path: string): boolean {
    return GLOB_CHARS.test(path);
}

function lastSegment(path: string): string {
    const trimmed = path.replace(/[\\/]+$/, "");
    return trimmed.slice(Math.max(trimmed.lastIndexOf("/"), trimmed.lastIndexOf("\\")) + 1);
}

/** glob を含むパスの、glob より手前のフォルダ。 */
function globFolder(path: string): string | null {
    let folder = parentPath(path);
    while (folder !== null && isGlobPath(lastSegment(folder))) folder = parentPath(folder);
    return folder;
}

/**
 * 出力先の提案。入力が 1 つのファイルなら、その隣に「元の名前-中身を表す言葉」で置く。
 * 複数のファイル・フォルダ・glob なら、入力のフォルダの隣に置く (フォルダの中に書くと、
 * 次に同じフォルダを読んだときに出力まで入力に入る)。
 */
export function suggestOutput(
    spec: DataToolSpec,
    draft: Pick<DataDraft, "inputMode" | "files" | "dir"> & { avoidOutput?: string | null },
    /** 中身を表す言葉。省くとツールごとの決まった言葉。 */
    tag: string = spec.output.tag,
): string | null {
    const base = suggestOutputOnce(spec, draft, tag);
    if (base === null || !draft.avoidOutput) return base;
    // 前の実行の出力先と重なる名前は、番号を足して避ける。
    let candidate = base;
    for (let suffix = 2; candidate === draft.avoidOutput; suffix++) {
        candidate = suggestOutputOnce(spec, draft, `${tag}-${suffix}`) ?? base;
        if (candidate === base) break;
    }
    return candidate;
}

function suggestOutputOnce(
    spec: DataToolSpec,
    draft: Pick<DataDraft, "inputMode" | "files" | "dir">,
    tag: string,
): string | null {
    const output = { ...spec.output, tag };
    const files = draft.files.filter((file) => file !== "");
    const usesDir = spec.input.kind === "list_or_dir" && draft.inputMode === "dir";
    const first = usesDir ? draft.dir : files[0];
    if (!first || !isAbsolutePath(first)) return null;

    const oneFile = !usesDir && files.length === 1 && !isGlobPath(first);
    if (oneFile && output.kind !== "dir") {
        const folder = parentPath(first);
        if (folder === null) return null;
        const name = lastSegment(first);
        const dot = name.lastIndexOf(".");
        const stem = dot > 0 ? name.slice(0, dot) : name;
        const extension = output.extension ?? (dot > 0 ? name.slice(dot) : "");
        return childPath(
            folder,
            output.kind === "prefix"
                ? `${stem}-${output.tag}`
                : `${stem}-${output.tag}${extension}`,
        );
    }

    const folder = usesDir ? first : isGlobPath(first) ? globFolder(first) : parentPath(first);
    const container = folder === null ? null : parentPath(folder);
    if (folder === null || container === null) return null;
    const name = `${lastSegment(folder)}-${output.tag}`;
    return childPath(
        container,
        output.kind === "file" ? `${name}${output.extension ?? ".psv"}` : name,
    );
}

/** ファイル名に使える文字だけを残す。 */
function nameWord(name: string): string {
    return name
        .replace(/\.(nnue|bin)$/i, "")
        .replace(/[^A-Za-z0-9._-]+/g, "-")
        .replace(/^-+|-+$/g, "");
}

/**
 * 評価値の付け直しの出力先に付ける言葉。評価の方法と評価関数 (か外部のエンジン) の呼び名を入れて、
 * 条件を変えたら別の出力先になるようにする (同じ出力先だと、済んだファイルが飛ばされる)。
 */
export function rescoreOutputTag(
    draft: Pick<DataDraft, "method" | "depth" | "engineId" | "engineNodes" | "nnueId">,
    names: { nnue: string | null; engine: string | null },
): string {
    const parts = ["rescored"];
    const depth = draft.depth.trim();
    const nodes = draft.engineNodes.trim();
    if (draft.method === "qsearch") parts.push("qsearch");
    else if (draft.method === "depth") parts.push(/^\d+$/.test(depth) ? `d${depth}` : "depth");
    else if (draft.method === "engine") {
        if (!isBundledEngine(draft.engineId)) parts.push(nameWord(names.engine ?? "") || "engine");
        else parts.push("engine");
        if (/^\d+$/.test(nodes)) parts.push(`n${nodes}`);
    } else parts.push("static");
    const usesNnue = draft.method !== "engine" || isBundledEngine(draft.engineId);
    const nnue = usesNnue ? nameWord(names.nnue ?? "") : "";
    if (nnue !== "") parts.push(nnue);
    return parts.join("-");
}

export type DataProblemCode =
    | "input_empty"
    | "input_relative"
    | "input_comma"
    | "output_empty"
    | "output_relative"
    | "output_same_as_previous"
    | "nnue_unselected"
    | "nnue_missing"
    | "nnue_settings"
    | "coeff_missing"
    | "scale_unsupported"
    | "depth_invalid"
    | "engine_options_invalid"
    | "loading";

export interface DataContext {
    supportsFvScale: boolean;
    nnues: ReadonlyMap<string, NnueMeta>;
    nnuePaths: ReadonlyMap<string, NnuePaths>;
    engineOptions: ReadonlyMap<string, SavedEngineOptions>;
    extraArgs: readonly ArgSpec[];
}

export interface BuiltData {
    /** 組み立てられた分の `values`。`problems` があっても、表示のために作れた分は返す。 */
    values: ToolValues;
    problems: DataProblemCode[];
    /** このジョブが使う、Desktop が管理する評価関数の id。 */
    nnueIds: string[];
}

interface Evaluator {
    values: ToolValues;
    problems: DataProblemCode[];
    nnueIds: string[];
}

function resolveNnue(
    draft: DataDraft,
    context: DataContext,
): { meta: NnueMeta; paths: NnuePaths } | DataProblemCode {
    if (draft.nnueId === null) return "nnue_unselected";
    const meta = context.nnues.get(draft.nnueId);
    if (!meta) return "nnue_missing";
    const paths = context.nnuePaths.get(meta.id);
    return paths ? { meta, paths } : "loading";
}

function nativeEvaluator(draft: DataDraft, context: DataContext): Evaluator {
    const resolved = resolveNnue(draft, context);
    if (typeof resolved === "string") return { values: {}, problems: [resolved], nnueIds: [] };
    const built = nativeNnueValues(
        resolved.meta,
        resolved.paths,
        RESCORE_NNUE_ARGS,
        context.supportsFvScale,
    );
    return {
        values: built.values,
        problems: built.problem ? [built.problem] : [],
        nnueIds: [resolved.meta.id],
    };
}

function engineEvaluator(draft: DataDraft, context: DataContext): Evaluator {
    const values: ToolValues = { engine: engineReference(draft.engineId) };
    if (draft.engineNodes.trim() !== "") values.engine_nodes = draft.engineNodes.trim();
    if (!isBundledEngine(draft.engineId)) {
        const saved = context.engineOptions.get(draft.engineId);
        if (!saved) return { values, problems: ["loading"], nnueIds: [] };
        // スレッド数と Hash を引数で渡すツールではないので、保存済みのオプションを全部渡す。
        const options = savedUsiOptions(saved, new Set());
        if (options === null) return { values, problems: ["engine_options_invalid"], nnueIds: [] };
        if (options.length > 0) values.usi_options = options;
        return { values, problems: [], nnueIds: [] };
    }
    const resolved = resolveNnue(draft, context);
    if (typeof resolved === "string") return { values, problems: [resolved], nnueIds: [] };
    const built = nnueUsiOptions(resolved.meta, resolved.paths);
    values.usi_options = built.options;
    return {
        values,
        problems: built.problem ? [built.problem] : [],
        nnueIds: [resolved.meta.id],
    };
}

function evaluatorOf(spec: DataToolSpec, draft: DataDraft, context: DataContext): Evaluator {
    const none: Evaluator = { values: {}, problems: [], nnueIds: [] };
    if (spec.evaluator === "none") return none;
    if (spec.evaluator === "optional") {
        // 評価関数を選ばなければ、ツールは駒の損得だけで評価する。
        return draft.nnueId === null ? none : nativeEvaluator(draft, context);
    }
    if (draft.method === "engine") return engineEvaluator(draft, context);
    const evaluator = nativeEvaluator(draft, context);
    if (draft.method === "qsearch") evaluator.values.use_qsearch = true;
    if (draft.method === "depth") {
        const depth = draft.depth.trim();
        if (/^\d+$/.test(depth) && Number(depth) > 0) evaluator.values.search_depth = depth;
        else evaluator.problems.push("depth_invalid");
    }
    return evaluator;
}

/**
 * 画面の設定から、送る `values` を組み立てる。相対パスは Rust 側が断るので、ここで先に見つけて
 * 入力の欄で知らせる。
 */
export function buildDataValues(
    spec: DataToolSpec,
    draft: DataDraft,
    context: DataContext,
): BuiltData {
    const values = draftToValues(draft.extra, context.extraArgs);
    const problems: DataProblemCode[] = [];
    const { input, output } = spec;

    const usesDir = input.kind === "list_or_dir" && draft.inputMode === "dir";
    const files = draft.files.map((file) => file.trim()).filter((file) => file !== "");
    if (!usesDir) for (const id of dirOnlyArgs(spec)) delete values[id];
    if (usesDir) {
        const dir = draft.dir.trim();
        if (dir === "") problems.push("input_empty");
        else {
            values[input.dirArg] = dir;
            if (!isAbsolutePath(dir)) problems.push("input_relative");
        }
    } else if (files.length === 0) {
        problems.push("input_empty");
    } else {
        if (files.some((file) => !isAbsolutePath(file))) problems.push("input_relative");
        if (input.kind === "single") values[input.arg] = files[0];
        else if (input.kind === "many") values[input.arg] = files;
        else {
            // ツールがカンマで分ける 1 つの文字列なので、カンマを含むパスは表せない。
            if (files.some((file) => file.includes(","))) problems.push("input_comma");
            values[input.listArg] = files.join(",");
        }
    }

    const outputPath = draft.output.trim();
    const skipped = output.skippedBy !== undefined && values[output.skippedBy] === true;
    if (!skipped) {
        if (outputPath !== "") {
            values[output.arg] = outputPath;
            if (!isAbsolutePath(outputPath)) problems.push("output_relative");
            else if (
                output.skipsExisting &&
                draft.avoidOutput !== null &&
                samePath(outputPath, draft.avoidOutput)
            ) {
                problems.push("output_same_as_previous");
            }
        } else if (output.required) {
            problems.push("output_empty");
        }
    }

    const evaluator = evaluatorOf(spec, draft, context);
    Object.assign(values, evaluator.values);
    problems.push(...evaluator.problems);
    return { values, problems: [...new Set(problems)], nnueIds: evaluator.nnueIds };
}

function samePath(a: string, b: string): boolean {
    const trim = (path: string) => path.replace(/[\\/]+$/, "");
    return trim(a) === trim(b);
}

function textOf(value: ToolValues[string] | undefined): string | null {
    if (value === undefined) return "";
    return typeof value === "string" ? value : null;
}

/** `EvalFile=<path>` の USI オプションから、Desktop が管理する評価関数の id を拾う。 */
function nnueIdOfUsiOptions(options: readonly string[]): string | null {
    const evalFile = options.find((option) => option.startsWith("EvalFile="));
    if (!evalFile) return null;
    return nnueIdOfPath(evalFile.slice("EvalFile=".length)) ?? MISSING_NNUE;
}

/**
 * 保存してあった `values` を、この画面の設定に戻す (もう一度実行・次の加工への引き継ぎ)。
 * この画面で表せない指定があれば null を返し、呼ぶ側は汎用のフォームで開く。
 */
export function dataDraftFromValues(
    spec: DataToolSpec,
    values: ToolValues,
    context: Pick<DataContext, "extraArgs">,
    options: { rerun?: boolean } = {},
): DataDraft | null {
    const draft = emptyDataDraft();
    const { input, output } = spec;
    const rest: ToolValues = { ...values };
    const take = (id: string) => {
        const value = rest[id];
        delete rest[id];
        return value;
    };

    if (input.kind === "list_or_dir") {
        const list = textOf(take(input.listArg));
        const dir = textOf(take(input.dirArg));
        if (list === null || dir === null || (list !== "" && dir !== "")) return null;
        if (dir !== "") {
            draft.inputMode = "dir";
            draft.dir = dir;
        } else if (list !== "") {
            draft.files = list.split(",");
        }
    } else {
        const value = take(input.arg);
        if (typeof value === "boolean") return null;
        draft.files = value === undefined ? [] : Array.isArray(value) ? [...value] : [value];
        if (input.kind === "single" && draft.files.length > 1) return null;
    }

    const outputPath = textOf(take(output.arg));
    if (outputPath === null) return null;
    if (options.rerun && output.suggest && outputPath !== "") {
        draft.avoidOutput = outputPath;
        draft.outputAuto = true;
    } else {
        draft.output = outputPath;
        // 値が入っていれば、それは前の実行の出力先。入力を変えるまでは保ち、空なら提案に任せる。
        draft.outputAuto = outputPath === "" && output.suggest;
    }

    if (spec.evaluator !== "none") {
        const nnue = textOf(take(RESCORE_NNUE_ARGS.nnue));
        if (nnue === null) return null;
        for (const id of nativeNnueArgIds(RESCORE_NNUE_ARGS)) delete rest[id];
        // 一覧に無い評価関数も id を保つ (未選択に戻すと、評価関数なしの実行に変わってしまうツールがある)。
        if (nnue !== "") draft.nnueId = nnueIdOfPath(nnue) ?? MISSING_NNUE;
    }
    if (spec.evaluator === "rescore") {
        const qsearch = take("use_qsearch");
        const depth = textOf(take("search_depth"));
        const engine = textOf(take("engine"));
        const nodes = textOf(take("engine_nodes"));
        const options = take("usi_options");
        if (depth === null || engine === null || nodes === null) return null;
        if (engine !== "") {
            if (
                !engine.startsWith("engine:") ||
                (options !== undefined && !Array.isArray(options))
            ) {
                return null;
            }
            draft.method = "engine";
            draft.engineId = engine.slice("engine:".length);
            draft.engineNodes = nodes;
            if (isBundledEngine(draft.engineId)) draft.nnueId = nnueIdOfUsiOptions(options ?? []);
        } else if (depth !== "") {
            draft.method = "depth";
            draft.depth = depth;
        } else if (qsearch === true) {
            draft.method = "qsearch";
        }
    }

    const restored = restoreDraft(rest, context.extraArgs);
    if (restored.issues.length > 0) return null;
    draft.extra = restored.draft;
    return draft;
}

const TEACHER_FILE = /\.(psv|bin)$/i;

export interface NextUse {
    toolName: string;
    values: ToolValues;
}

/** 加工の後に勧める、次の加工の順。作った教師は、まず検査してから混ぜる・分ける。 */
const NEXT_ORDER: Record<string, readonly string[]> = {
    shuffle_psv: ["validate_psv", "split_psv"],
    merge_psv: ["validate_psv", "shuffle_psv"],
    split_psv: ["validate_psv"],
    validate_psv: ["shuffle_psv", "psv_profile"],
};
const DEFAULT_NEXT_ORDER: readonly string[] = ["validate_psv", "shuffle_psv"];

/**
 * 成果物を入力にできる加工の一覧 (勧める順)。教師データのファイルと、それを収めたフォルダだけを
 * 対象にする (集計の JSON や、分割の出力の名前の先頭は、次の加工の入力にならない)。
 */
export function nextUses(
    artifact: { role: string; path: string; complete: boolean },
    plan: ValidationPlan | null,
    sourceTool = "",
): NextUse[] {
    if (artifact.role !== "output" || !artifact.complete) return [];
    const kind = plan?.outputs.find((output) => output.path === artifact.path)?.kind;
    const isFile = TEACHER_FILE.test(artifact.path);
    if (kind === "prefix" || (kind !== "dir" && !isFile)) return [];
    const target = { path: artifact.path, isDir: kind === "dir" && !isFile };
    const order = NEXT_ORDER[sourceTool] ?? DEFAULT_NEXT_ORDER;
    const rank = (toolName: string) => {
        const index = order.indexOf(toolName);
        return index < 0 ? order.length : index;
    };
    return Object.entries(DATA_TOOLS)
        .flatMap(([toolName, spec]) => {
            const values = nextInputValues(spec, target);
            return values ? [{ toolName, values }] : [];
        })
        .sort((a, b) => rank(a.toolName) - rank(b.toolName));
}

/** 完了した加工の出力を、次の加工の入力として渡す `values`。受けられない組み合わせは null。 */
export function nextInputValues(
    spec: DataToolSpec,
    artifact: { path: string; isDir: boolean },
): ToolValues | null {
    const { input } = spec;
    if (artifact.isDir) {
        return input.kind === "list_or_dir" ? { [input.dirArg]: artifact.path } : null;
    }
    if (input.kind === "single") return { [input.arg]: artifact.path };
    if (input.kind === "many") return { [input.arg]: [artifact.path] };
    return artifact.path.includes(",") ? null : { [input.listArg]: artifact.path };
}
