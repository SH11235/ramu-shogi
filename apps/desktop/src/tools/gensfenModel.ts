import type { NnueMeta } from "@shogi/app-core";
import type { ArgSpec, NnuePaths, ToolDescribe, ToolValues } from "./api";
import { MISSING_NNUE } from "./dataModel";
import { activeArgs, draftToValues, type FormDraft, restoreDraft } from "./formModel";
import {
    BUNDLED_ENGINE,
    isAbsolutePath,
    isBundledEngine,
    nnueIdOfPath,
    nnueUsiOptions,
    type SavedEngineOptions,
    savedUsiOptions,
    TOURNAMENT_MANAGED_OPTIONS,
    toMilliseconds,
} from "./matchModel";
import { GENSFEN_NNUE_ARGS, nativeNnueArgIds, nativeNnueValues } from "./nnueArgs";
import { engineReference } from "./useEngineChoices";

/** 局面を生成するエンジン。`native` はツールの中のエンジン、`usi` は外部の USI エンジン。 */
export type GensfenBackend = "native" | "usi";
export type GensfenThink = "nodes" | "depth" | "byoyomi";

export interface GensfenDraft {
    backend: GensfenBackend;
    nnueId: string | null;
    engineId: string;
    games: string;
    concurrency: string;
    thinkKind: GensfenThink;
    /** ノード数・深さはそのままの数、秒読みは秒。 */
    thinkValue: string;
    startposFile: string;
    outDir: string;
    /** 出力の形式。空は既定 (psv)。 */
    format: string;
    extra: FormDraft;
}

export function emptyGensfenDraft(): GensfenDraft {
    return {
        backend: "native",
        nnueId: null,
        engineId: BUNDLED_ENGINE,
        games: "",
        concurrency: "",
        thinkKind: "nodes",
        thinkValue: "",
        startposFile: "",
        outDir: "",
        format: "",
        extra: {},
    };
}

const THINK_ARGS: Record<GensfenThink, string> = {
    nodes: "nodes",
    depth: "depth",
    byoyomi: "byoyomi",
};

/** 専用の欄が値を決める引数。「詳細」のフォームには並べない。 */
export const GENSFEN_OWNED_ARGS: ReadonlySet<string> = new Set([
    "games",
    "concurrency",
    ...Object.values(THINK_ARGS),
    "startpos_file",
    "out_dir",
    "training_data_format",
    "native",
    "engine_path",
    "usi_options",
    ...nativeNnueArgIds(GENSFEN_NNUE_ARGS),
]);

/**
 * 先手・後手で別のエンジン・USI オプションを指定する引数。片側だけ指定すると、その側では共通の
 * USI オプション (この画面が組む評価関数の指定) が丸ごと置き換わるので、この画面では扱わない。
 */
export const GENSFEN_UNSUPPORTED_ARGS: ReadonlySet<string> = new Set([
    "engine_path_black",
    "engine_path_white",
    "usi_options_black",
    "usi_options_white",
]);

/** エンジンを起動しない生成でだけ使える引数 (USI エンジンでは、ツールが断る)。 */
const NATIVE_ONLY_ARGS: ReadonlySet<string> = new Set([
    "search_params_file",
    "tree_sample_p",
    "tree_sample_out",
]);

/** USI エンジンを起動する生成でだけ効く引数 (起動しない生成では、渡しても使われない)。 */
const USI_ONLY_ARGS: ReadonlySet<string> = new Set([
    "threads",
    "threads_black",
    "threads_white",
    "network_delay",
    "network_delay2",
    "minimum_thinking_time",
    "slowmover",
    "ponder",
]);

/** 前の設定から戻せる、専用の欄を持たない引数 (生成の方法によらず全部)。 */
export function gensfenRestorableArgs(description: ToolDescribe): ArgSpec[] {
    return activeArgs(description)
        .filter((arg) => !GENSFEN_OWNED_ARGS.has(arg.id) && !GENSFEN_UNSUPPORTED_ARGS.has(arg.id))
        .map((arg) => ({ ...arg, ui: { ...arg.ui, section: "advanced" } }));
}

/**
 * 「詳細」に並べる引数。全部を畳んだ 1 つの節にし、選んだ生成の方法で使える引数だけを並べる
 * (並べない引数の値は送らない)。
 */
export function gensfenExtraArgs(description: ToolDescribe, backend: GensfenBackend): ArgSpec[] {
    const hidden = backend === "native" ? USI_ONLY_ARGS : NATIVE_ONLY_ARGS;
    return gensfenRestorableArgs(description).filter((arg) => !hidden.has(arg.id));
}

export type GensfenProblemCode =
    | "nnue_unselected"
    | "nnue_missing"
    | "scale_unsupported"
    | "nnue_settings"
    | "coeff_missing"
    | "engine_options_invalid"
    | "think_invalid"
    | "startpos_relative"
    | "out_dir_empty"
    | "out_dir_relative"
    | "loading";

export interface GensfenContext {
    supportsFvScale: boolean;
    nnues: ReadonlyMap<string, NnueMeta>;
    nnuePaths: ReadonlyMap<string, NnuePaths>;
    engineOptions: ReadonlyMap<string, SavedEngineOptions>;
    extraArgs: readonly ArgSpec[];
}

export interface BuiltGensfen {
    values: ToolValues;
    problems: GensfenProblemCode[];
    nnueIds: string[];
}

function resolveNnue(
    draft: GensfenDraft,
    context: GensfenContext,
): { meta: NnueMeta; paths: NnuePaths } | GensfenProblemCode {
    if (draft.nnueId === null) return "nnue_unselected";
    const meta = context.nnues.get(draft.nnueId);
    if (!meta) return "nnue_missing";
    const paths = context.nnuePaths.get(meta.id);
    return paths ? { meta, paths } : "loading";
}

/**
 * 画面の設定から、送る `values` を組み立てる。ツールの中のエンジンと外部の USI エンジンでは
 * 使える引数が分かれるので、選んだ側の引数だけを入れる。
 */
export function buildGensfenValues(draft: GensfenDraft, context: GensfenContext): BuiltGensfen {
    const values = draftToValues(draft.extra, context.extraArgs);
    const problems: GensfenProblemCode[] = [];
    const nnueIds: string[] = [];

    if (draft.backend === "native") {
        const resolved = resolveNnue(draft, context);
        if (typeof resolved === "string") problems.push(resolved);
        else {
            const built = nativeNnueValues(
                resolved.meta,
                resolved.paths,
                GENSFEN_NNUE_ARGS,
                context.supportsFvScale,
            );
            Object.assign(values, built.values);
            if (built.problem) problems.push(built.problem);
            nnueIds.push(resolved.meta.id);
        }
    } else {
        values.native = false;
        values.engine_path = engineReference(draft.engineId);
        if (isBundledEngine(draft.engineId)) {
            const resolved = resolveNnue(draft, context);
            if (typeof resolved === "string") problems.push(resolved);
            else {
                const built = nnueUsiOptions(resolved.meta, resolved.paths);
                values.usi_options = built.options;
                if (built.problem) problems.push(built.problem);
                nnueIds.push(resolved.meta.id);
            }
        } else {
            const saved = context.engineOptions.get(draft.engineId);
            const options = saved ? savedUsiOptions(saved, TOURNAMENT_MANAGED_OPTIONS) : undefined;
            if (options === undefined) problems.push("loading");
            else if (options === null) problems.push("engine_options_invalid");
            else if (options.length > 0) values.usi_options = options;
        }
    }

    if (draft.games.trim() !== "") values.games = draft.games.trim();
    if (draft.concurrency.trim() !== "") values.concurrency = draft.concurrency.trim();

    const think = draft.thinkValue.trim();
    if (draft.thinkKind === "byoyomi") {
        const ms = toMilliseconds(think, 1000);
        if (ms === null || ms <= 0) problems.push("think_invalid");
        else values.byoyomi = String(ms);
    } else if (/^\d+$/.test(think) && Number(think) > 0) {
        values[THINK_ARGS[draft.thinkKind]] = think;
    } else {
        problems.push("think_invalid");
    }

    const startpos = draft.startposFile.trim();
    if (startpos !== "") {
        values.startpos_file = startpos;
        if (!isAbsolutePath(startpos)) problems.push("startpos_relative");
    }
    const outDir = draft.outDir.trim();
    if (outDir === "") problems.push("out_dir_empty");
    else {
        values.out_dir = outDir;
        if (!isAbsolutePath(outDir)) problems.push("out_dir_relative");
    }
    if (draft.format !== "") values.training_data_format = draft.format;

    return { values, problems: [...new Set(problems)], nnueIds };
}

function textOf(value: ToolValues[string] | undefined): string | null {
    if (value === undefined) return "";
    return typeof value === "string" ? value : null;
}

/**
 * 保存してあった gensfen の `values` を、この画面の設定に戻す。この画面で表せない指定
 * (探索の制限を 2 つ以上、先手と後手で別のエンジン、など) があれば null を返す。
 */
export function gensfenDraftFromValues(
    values: ToolValues,
    context: Pick<GensfenContext, "extraArgs">,
): GensfenDraft | null {
    for (const id of GENSFEN_UNSUPPORTED_ARGS) if (values[id] !== undefined) return null;
    const draft = emptyGensfenDraft();
    const rest: ToolValues = { ...values };
    const take = (id: string) => {
        const value = rest[id];
        delete rest[id];
        return value;
    };
    const text = (id: string) => textOf(take(id));

    const native = take("native");
    const enginePath = text("engine_path");
    const usiOptions = take("usi_options");
    const evalFile = text(GENSFEN_NNUE_ARGS.nnue);
    for (const id of nativeNnueArgIds(GENSFEN_NNUE_ARGS)) delete rest[id];
    if (enginePath === null || evalFile === null) return null;
    if (native === false) {
        if (!enginePath.startsWith("engine:") || evalFile !== "") return null;
        if (usiOptions !== undefined && !Array.isArray(usiOptions)) return null;
        draft.backend = "usi";
        draft.engineId = enginePath.slice("engine:".length);
        if (isBundledEngine(draft.engineId)) {
            const option = (usiOptions ?? []).find((item) => item.startsWith("EvalFile="));
            // 一覧に無い評価関数も id を保ち、選び直すまで実行させない。
            draft.nnueId = option ? (nnueIdOfPath(option.slice(9)) ?? MISSING_NNUE) : null;
        }
    } else {
        if (native !== undefined || enginePath !== "" || usiOptions !== undefined) return null;
        draft.nnueId = evalFile === "" ? null : (nnueIdOfPath(evalFile) ?? MISSING_NNUE);
    }

    const games = text("games");
    const concurrency = text("concurrency");
    const startpos = text("startpos_file");
    const outDir = text("out_dir");
    const format = text("training_data_format");
    if ([games, concurrency, startpos, outDir, format].some((value) => value === null)) return null;
    draft.games = games ?? "";
    draft.concurrency = concurrency ?? "";
    draft.startposFile = startpos ?? "";
    draft.outDir = outDir ?? "";
    draft.format = format ?? "";

    const thinks = (Object.keys(THINK_ARGS) as GensfenThink[]).flatMap((kind) => {
        const value = text(THINK_ARGS[kind]);
        return value === "" ? [] : [{ kind, value }];
    });
    if (thinks.length > 1 || thinks.some((think) => think.value === null)) return null;
    const think = thinks[0];
    if (think?.value) {
        draft.thinkKind = think.kind;
        if (think.kind !== "byoyomi") draft.thinkValue = think.value;
        else if (/^\d+$/.test(think.value)) draft.thinkValue = String(Number(think.value) / 1000);
        else return null;
    }

    const restored = restoreDraft(rest, context.extraArgs);
    if (restored.issues.length > 0) return null;
    draft.extra = restored.draft;
    return draft;
}

/** 出力先のフォルダの名前の提案 (`20261216-1343-gensfen-<評価関数の名前>`)。 */
export function gensfenFolderName(now: Date, sourceName: string | null): string {
    const pad = (value: number) => String(value).padStart(2, "0");
    const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
    const base = (sourceName ?? "")
        .replace(/\.[A-Za-z0-9]+$/, "")
        .replace(/[^A-Za-z0-9._-]+/g, "-")
        .replace(/^-+|-+$/g, "");
    return base === "" ? `${stamp}-gensfen` : `${stamp}-gensfen-${base}`;
}
