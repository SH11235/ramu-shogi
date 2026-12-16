import type { NnueMeta } from "@shogi/app-core";
import type { ArgSpec, NnuePaths, ToolValues } from "./api";
import { draftToValues, type FormDraft, restoreDraft } from "./formModel";

const ENGINE_PREFIX = "engine:";
export const BUNDLED_ENGINE = "bundled";
/** 評価関数を渡さず、エンジンが自分で持つものを使わせる選択。 */
export const ENGINE_DEFAULT_NNUE = "engine-default";

export interface MatchPlayer {
    /** 並べ替えても変わらない、画面の中だけの鍵。 */
    key: string;
    engineId: string;
    /** 同梱のエンジンに読ませる評価関数の id。未選択は null。外部のエンジンでは使わない。 */
    nnueId: string | null;
    label: string;
    /** 利用者が呼び名を自分で変えたか。変えていなければ、選んだものから付け直す。 */
    labelEdited: boolean;
}

export type TimeKind = "nodes" | "byoyomi" | "fischer" | "depth";
export type EndMode = "games" | "single" | "sprt";

export interface MatchDraft {
    players: MatchPlayer[];
    timeKind: TimeKind;
    nodes: string;
    byoyomiSeconds: string;
    mainMinutes: string;
    incrementSeconds: string;
    depth: string;
    endMode: EndMode;
    /** 先後それぞれの対局数。空なら既定。 */
    games: string;
    /** 3 者以上のときの組み合わせ。`base` は、基準の対局者とほかの全員だけを対局させる。 */
    pairing: "all" | "base";
    baseKey: string | null;
    sprtTestKey: string | null;
    sprtBaseKey: string | null;
    nelo0: string;
    nelo1: string;
    alpha: string;
    beta: string;
    concurrency: string;
    threads: string;
    hashMb: string;
    startposFile: string;
    startposOrder: string;
    outDir: string;
    /** 「詳細」に並べる、そのほかの引数の入力中の値。 */
    extra: FormDraft;
}

/** この画面が自分の部品で扱う引数。「詳細」には並べない。 */
export const MATCH_OWNED_ARGS: ReadonlySet<string> = new Set([
    "engines",
    "engine_labels",
    "engine_usi_options",
    "games",
    "single_game",
    "base_label",
    "sprt",
    "sprt_test_label",
    "sprt_base_label",
    "sprt_nelo0",
    "sprt_nelo1",
    "sprt_alpha",
    "sprt_beta",
    "byoyomi",
    "btime",
    "binc",
    "depth",
    "nodes",
    "concurrency",
    "threads",
    "hash_mb",
    "startpos_file",
    "startpos_order",
    "out_dir",
]);

/**
 * 対局者の番号 (INDEX) や先後で値が決まる引数。対局者を並べ替えると別の相手を指してしまうので、
 * この画面では扱わず、汎用のフォームに任せる。
 */
export const MATCH_UNSUPPORTED_ARGS: ReadonlySet<string> = new Set([
    "ponder",
    "engine_nodes",
    "engine_params_files",
    "wtime",
    "winc",
]);

/** 同梱のエンジンに評価関数を読ませるために、この画面が組む USI オプションの名前。 */
const NNUE_OPTION_NAMES = new Set([
    "EvalFile",
    "LS_BUCKET_MODE",
    "LS_PROGRESS_BUCKETS",
    "LS_PROGRESS_COEFF",
    "FV_SCALE",
]);

/** スレッド数と Hash をツールの引数で渡すツール (tournament・gensfen) で、USI オプションから外す名前。 */
export const TOURNAMENT_MANAGED_OPTIONS = new Set(["Threads", "USI_Hash", "Hash"]);

/**
 * 共通の USI オプション (`Name=Value` の並び) のうち、対局評価の画面の欄が値を決める名前。
 * スレッド数・置換表は引数で渡し、評価関数は対局者ごとに組むので、ここに書かれると二重の指定になる。
 */
export function managedUsiOptionNames(options: ToolValues[string] | undefined): string[] {
    const items = typeof options === "string" ? [options] : Array.isArray(options) ? options : [];
    const names = items
        .map((item) => item.split("=")[0].trim())
        .filter((name) => TOURNAMENT_MANAGED_OPTIONS.has(name) || NNUE_OPTION_NAMES.has(name));
    return [...new Set(names)];
}

export interface SavedEngineOption {
    name: string;
    value: string | number | boolean;
    /** ファイルやフォルダのパスを値に持つオプションか。 */
    isPath: boolean;
}

/** `type string` で公開されるが、値がファイルやフォルダのパスである USI オプションの名前。 */
const PATH_OPTION_NAMES = new Set(["EvalFile", "EvalDir", "BookDir", "LS_PROGRESS_COEFF"]);
/** パスの代わりに入る、パスとして解かない値 (「空」を表す USI の書き方)。 */
const NON_PATH_VALUES = new Set(["", "<empty>"]);

/** エンジンが公開する USI オプションが、パスを値に持つか。 */
export function isPathOption(name: string, type: string): boolean {
    return type === "filename" || PATH_OPTION_NAMES.has(name);
}

/** 登録済みの外部エンジンの、保存済みのオプション。 */
export interface SavedEngineOptions {
    /** エンジンの実行ファイルがあるディレクトリ。相対パスの値の基準にする。 */
    engineDir: string;
    options: SavedEngineOption[];
}

export type MatchProblemCode =
    | "players_min"
    | "label_empty"
    | "label_duplicate"
    | "nnue_unselected"
    | "nnue_missing"
    | "nnue_settings"
    | "coeff_missing"
    | "loading"
    | "time_invalid"
    | "single_needs_two"
    | "base_unselected"
    | "sprt_sides"
    | "out_dir_empty"
    | "option_invalid";

export interface MatchProblem {
    code: MatchProblemCode;
    /** 対局者に結び付く問題なら、その対局者の鍵。 */
    playerKey: string | null;
}

export interface MatchContext {
    nnues: ReadonlyMap<string, NnueMeta>;
    nnuePaths: ReadonlyMap<string, NnuePaths>;
    engineOptions: ReadonlyMap<string, SavedEngineOptions>;
    /** 「詳細」に並べている引数。 */
    extraArgs: readonly ArgSpec[];
}

export interface BuiltMatch {
    /** 組み立てられた分の `values`。`problems` があっても、表示のために作れた分は返す。 */
    values: ToolValues;
    problems: MatchProblem[];
    /** このジョブが使う、Desktop が管理する評価関数の id。 */
    nnueIds: string[];
}

export function isBundledEngine(engineId: string): boolean {
    return engineId === BUNDLED_ENGINE;
}

export function isAbsolutePath(path: string): boolean {
    return path.startsWith("/") || path.startsWith("\\\\") || /^[A-Za-z]:[\\/]/.test(path);
}

function joinPath(dir: string, name: string): string {
    const separator = dir.includes("\\") && !dir.includes("/") ? "\\" : "/";
    return `${dir.replace(/[\\/]+$/, "")}${separator}${name}`;
}

/** 秒や分で入れた値をミリ秒の整数にする。数として読めない・負の値は null。 */
export function toMilliseconds(text: string, unitMs: number): number | null {
    if (!/^\d+(\.\d+)?$/.test(text.trim())) return null;
    return Math.round(Number(text.trim()) * unitMs);
}

function isPositiveInteger(text: string): boolean {
    return /^\d+$/.test(text.trim()) && Number(text.trim()) > 0;
}

/**
 * 同梱のエンジンに評価関数を読ませる USI オプション (`Name=Value`)。
 * 振り分けの指定を保存に持たない評価関数は、ヘッダに指定を持つものとして `EvalFile` だけを渡す
 * (`LS_*` を重ねると、ヘッダと食い違ったときにエンジンが止まる)。
 */
export function nnueUsiOptions(
    meta: NnueMeta,
    paths: NnuePaths,
): { options: string[]; problem: "nnue_settings" | "coeff_missing" | null } {
    const options = [`EvalFile=${paths.nnue_path}`];
    const layerStacks = meta.layerStacks;
    if (layerStacks?.bucketMode === "kingrank9") {
        options.push("LS_BUCKET_MODE=kingrank9");
    } else if (layerStacks) {
        const buckets = layerStacks.progressBuckets;
        if (buckets === undefined || !Number.isInteger(buckets) || buckets < 1) {
            return { options, problem: "nnue_settings" };
        }
        options.push(`LS_BUCKET_MODE=${layerStacks.bucketMode}`, `LS_PROGRESS_BUCKETS=${buckets}`);
        if (buckets !== 1) {
            if (paths.progress_coeff_path === null) return { options, problem: "coeff_missing" };
            options.push(`LS_PROGRESS_COEFF=${paths.progress_coeff_path}`);
        }
    }
    if (meta.fvScale !== undefined) options.push(`FV_SCALE=${meta.fvScale}`);
    return { options, problem: null };
}

/** 登録済みの外部エンジンの保存済みオプションを `Name=Value` にする。相対パスはエンジンの場所を基準に直す。 */
export function savedUsiOptions(
    saved: SavedEngineOptions,
    /** ツールの引数で渡すので、USI オプションとして重ねて渡さない名前。 */
    managed: ReadonlySet<string> = TOURNAMENT_MANAGED_OPTIONS,
): string[] | null {
    const options: string[] = [];
    for (const option of saved.options) {
        if (managed.has(option.name)) continue;
        let value = String(option.value);
        if (/[\n\r\0]/.test(value) || /[\n\r\0=]/.test(option.name)) return null;
        if (option.isPath && !NON_PATH_VALUES.has(value) && !isAbsolutePath(value)) {
            value = joinPath(saved.engineDir, value);
        }
        options.push(`${option.name}=${value}`);
    }
    return options;
}

/** 対局する組の数。`base` は基準とほかの全員、`all` は総当たり。 */
export function pairCount(players: number, pairing: MatchDraft["pairing"]): number {
    if (players < 2) return 0;
    return pairing === "base" ? players - 1 : (players * (players - 1)) / 2;
}

/** 全部で指す対局数 (上限)。1 組は先後を入れ替えて 2 方向を指す。 */
export function totalGames(draft: MatchDraft, defaultGames: number): number | null {
    if (draft.endMode === "single") return 1;
    const perDirection = draft.games.trim() === "" ? defaultGames : Number(draft.games);
    if (!Number.isInteger(perDirection) || perDirection <= 0) return null;
    return perDirection * 2 * pairCount(draft.players.length, effectivePairing(draft));
}

export function effectivePairing(draft: MatchDraft): MatchDraft["pairing"] {
    return draft.players.length > 2 && draft.endMode === "games" ? draft.pairing : "all";
}

function timeValues(draft: MatchDraft): ToolValues | null {
    switch (draft.timeKind) {
        case "nodes":
            return isPositiveInteger(draft.nodes) ? { nodes: draft.nodes.trim() } : null;
        case "depth":
            return isPositiveInteger(draft.depth) ? { depth: draft.depth.trim() } : null;
        case "byoyomi": {
            const ms = toMilliseconds(draft.byoyomiSeconds, 1000);
            return ms !== null && ms > 0 ? { byoyomi: String(ms) } : null;
        }
        case "fischer": {
            const main =
                draft.mainMinutes.trim() === "" ? 0 : toMilliseconds(draft.mainMinutes, 60_000);
            const increment =
                draft.incrementSeconds.trim() === ""
                    ? 0
                    : toMilliseconds(draft.incrementSeconds, 1000);
            if (main === null || increment === null || (main === 0 && increment === 0)) return null;
            return {
                ...(main > 0 ? { btime: String(main) } : {}),
                ...(increment > 0 ? { binc: String(increment) } : {}),
            };
        }
    }
}

function setIfFilled(values: ToolValues, id: string, text: string): void {
    if (text.trim() !== "") values[id] = text.trim();
}

/**
 * 対局評価の設定から、tournament に渡す `values` を組む。
 * 対局者の並びから `engines`・`engine_labels`・`engine_usi_options` を毎回組み直すので、
 * 並べ替えや削除で番号がずれない。思考の条件と終わり方は、選んだ 1 つの引数だけを入れる。
 */
export function buildMatchValues(draft: MatchDraft, context: MatchContext): BuiltMatch {
    const problems: MatchProblem[] = [];
    const problem = (code: MatchProblemCode, playerKey: string | null = null) =>
        problems.push({ code, playerKey });
    const values: ToolValues = draftToValues(draft.extra, context.extraArgs);
    const nnueIds: string[] = [];
    const engineOptions: string[] = [];

    if (draft.players.length < 2) problem("players_min");
    const labels = draft.players.map((player) => player.label.trim());
    for (const [index, player] of draft.players.entries()) {
        if (labels[index] === "") problem("label_empty", player.key);
        else if (labels.indexOf(labels[index]) !== index) problem("label_duplicate", player.key);

        if (!isBundledEngine(player.engineId)) {
            const saved = context.engineOptions.get(player.engineId);
            if (!saved) {
                problem("loading", player.key);
                continue;
            }
            const options = savedUsiOptions(saved);
            if (options === null) problem("option_invalid", player.key);
            else engineOptions.push(...options.map((option) => `${index}:${option}`));
            continue;
        }
        if (player.nnueId === null) {
            problem("nnue_unselected", player.key);
            continue;
        }
        if (player.nnueId === ENGINE_DEFAULT_NNUE) continue;
        const meta = context.nnues.get(player.nnueId);
        if (!meta) {
            problem("nnue_missing", player.key);
            continue;
        }
        if (!nnueIds.includes(meta.id)) nnueIds.push(meta.id);
        const paths = context.nnuePaths.get(meta.id);
        if (!paths) {
            problem("loading", player.key);
            continue;
        }
        const built = nnueUsiOptions(meta, paths);
        if (built.problem) problem(built.problem, player.key);
        else engineOptions.push(...built.options.map((option) => `${index}:${option}`));
    }

    if (draft.players.length > 0) {
        values.engines = draft.players.map((player) => `${ENGINE_PREFIX}${player.engineId}`);
        values.engine_labels = labels;
    }
    if (engineOptions.length > 0) values.engine_usi_options = engineOptions;

    const time = timeValues(draft);
    if (time) Object.assign(values, time);
    else problem("time_invalid");

    const labelOf = (key: string | null) => {
        const index = draft.players.findIndex((player) => player.key === key);
        return index < 0 ? null : labels[index];
    };
    if (draft.endMode === "single") {
        if (draft.players.length !== 2) problem("single_needs_two");
        values.single_game = true;
    } else {
        setIfFilled(values, "games", draft.games);
        if (draft.endMode === "sprt") {
            const test = labelOf(draft.sprtTestKey);
            const base = labelOf(draft.sprtBaseKey);
            if (!test || !base || draft.sprtTestKey === draft.sprtBaseKey) problem("sprt_sides");
            values.sprt = true;
            if (test) values.sprt_test_label = test;
            if (base) values.sprt_base_label = base;
            setIfFilled(values, "sprt_nelo0", draft.nelo0);
            setIfFilled(values, "sprt_nelo1", draft.nelo1);
            setIfFilled(values, "sprt_alpha", draft.alpha);
            setIfFilled(values, "sprt_beta", draft.beta);
        } else if (effectivePairing(draft) === "base") {
            const base = labelOf(draft.baseKey);
            if (base) values.base_label = base;
            else problem("base_unselected");
        }
    }

    setIfFilled(values, "concurrency", draft.concurrency);
    setIfFilled(values, "threads", draft.threads);
    setIfFilled(values, "hash_mb", draft.hashMb);
    if (draft.startposFile !== "") {
        values.startpos_file = draft.startposFile;
        if (draft.startposOrder !== "") values.startpos_order = draft.startposOrder;
    }
    if (draft.outDir === "") problem("out_dir_empty");
    else values.out_dir = draft.outDir;

    return { values, problems, nnueIds };
}

/** 呼び名の元にする名前から、ファイル名にも使える文字だけを残す。 */
function labelBase(name: string): string {
    const cleaned = name
        .replace(/\.(nnue|bin)$/i, "")
        .replace(/[^A-Za-z0-9_-]+/g, "-")
        .replace(/^-+|-+$/g, "");
    return cleaned === "" ? "engine" : cleaned;
}

/**
 * 利用者が変えていない呼び名を、選んだ評価関数・エンジンの名前から付け直す。
 * 同じ名前が重なるときは 2 つ目から番号を足す (tournament は呼び名の重なりを断る)。
 */
export function withAutoLabels(
    players: readonly MatchPlayer[],
    names: { nnue: (id: string) => string | null; engine: (id: string) => string },
): MatchPlayer[] {
    const used = new Set(
        players.filter((player) => player.labelEdited).map((player) => player.label.trim()),
    );
    return players.map((player) => {
        if (player.labelEdited) return player;
        const source =
            isBundledEngine(player.engineId) &&
            player.nnueId !== null &&
            player.nnueId !== ENGINE_DEFAULT_NNUE
                ? (names.nnue(player.nnueId) ?? names.engine(player.engineId))
                : names.engine(player.engineId);
        const base = labelBase(source);
        let label = base;
        for (let suffix = 2; used.has(label); suffix++) label = `${base}-${suffix}`;
        used.add(label);
        return { ...player, label };
    });
}

export function emptyMatchDraft(): MatchDraft {
    return {
        players: [],
        timeKind: "nodes",
        nodes: "",
        byoyomiSeconds: "",
        mainMinutes: "",
        incrementSeconds: "",
        depth: "",
        endMode: "games",
        games: "",
        pairing: "all",
        baseKey: null,
        sprtTestKey: null,
        sprtBaseKey: null,
        nelo0: "",
        nelo1: "",
        alpha: "",
        beta: "",
        concurrency: "",
        threads: "",
        hashMb: "",
        startposFile: "",
        startposOrder: "",
        outDir: "",
        extra: {},
    };
}

function single(value: ToolValues[string] | undefined): string | null {
    if (value === undefined) return "";
    if (typeof value === "string") return value;
    return Array.isArray(value) && value.length === 1 ? value[0] : null;
}

function fromMilliseconds(text: string, unitMs: number): string | null {
    if (!/^\d+$/.test(text)) return null;
    return String(Number(text) / unitMs);
}

/** `<dir>/<id>.nnue` の id。Desktop が管理する評価関数のパスは、この形で id を持つ。 */
export function nnueIdOfPath(path: string): string | null {
    return /([^\\/]+)\.nnue$/.exec(path)?.[1] ?? null;
}

/**
 * 保存してあった tournament の `values` を、この画面の設定に戻す。
 * この画面で表せない指定 (対局者の番号ごとのノード数、後手だけの持ち時間など) があれば null を返し、
 * 呼ぶ側は汎用のフォームへ案内する (表せない値を黙って落とさない)。
 */
export function matchDraftFromValues(
    values: ToolValues,
    context: Pick<MatchContext, "nnues" | "extraArgs">,
    newKey: () => string,
): MatchDraft | null {
    for (const id of MATCH_UNSUPPORTED_ARGS) if (values[id] !== undefined) return null;
    const engines = values.engines;
    const labels = values.engine_labels;
    if (!Array.isArray(engines) || !Array.isArray(labels) || engines.length !== labels.length) {
        return null;
    }
    const draft = emptyMatchDraft();
    const players: MatchPlayer[] = [];
    for (const [index, reference] of engines.entries()) {
        if (!reference.startsWith(ENGINE_PREFIX)) return null;
        const engineId = reference.slice(ENGINE_PREFIX.length);
        players.push({
            key: newKey(),
            engineId,
            nnueId: isBundledEngine(engineId) ? ENGINE_DEFAULT_NNUE : null,
            label: labels[index],
            labelEdited: true,
        });
    }
    const options = values.engine_usi_options ?? [];
    if (!Array.isArray(options)) return null;
    for (const option of options) {
        const match = /^(\d+):([^=]+)=(.*)$/s.exec(option);
        const player = match ? players[Number(match[1])] : undefined;
        if (!match || !player) return null;
        // 外部のエンジンの分は、保存済みのオプションから組み直す。
        if (!isBundledEngine(player.engineId)) continue;
        if (!NNUE_OPTION_NAMES.has(match[2])) return null;
        if (match[2] === "EvalFile") {
            const id = nnueIdOfPath(match[3]);
            if (id === null || !context.nnues.has(id)) return null;
            player.nnueId = id;
        }
    }
    draft.players = players;

    const text = (id: string): string | null => single(values[id]);
    const fields = [
        "games",
        "concurrency",
        "threads",
        "hash_mb",
        "startpos_file",
        "startpos_order",
        "out_dir",
        "nodes",
        "depth",
        "byoyomi",
        "btime",
        "binc",
        "sprt_nelo0",
        "sprt_nelo1",
        "sprt_alpha",
        "sprt_beta",
        "sprt_test_label",
        "sprt_base_label",
        "base_label",
    ];
    const read: Record<string, string> = {};
    for (const id of fields) {
        const value = text(id);
        if (value === null) return null;
        read[id] = value;
    }

    const timeKinds: TimeKind[] = [];
    if (read.nodes !== "") timeKinds.push("nodes");
    if (read.depth !== "") timeKinds.push("depth");
    if (read.byoyomi !== "") timeKinds.push("byoyomi");
    if (read.btime !== "" || read.binc !== "") timeKinds.push("fischer");
    if (timeKinds.length !== 1) return null;
    draft.timeKind = timeKinds[0];
    draft.nodes = read.nodes;
    draft.depth = read.depth;
    const byoyomi = read.byoyomi === "" ? "" : fromMilliseconds(read.byoyomi, 1000);
    const main = read.btime === "" ? "" : fromMilliseconds(read.btime, 60_000);
    const increment = read.binc === "" ? "" : fromMilliseconds(read.binc, 1000);
    if (byoyomi === null || main === null || increment === null) return null;
    draft.byoyomiSeconds = byoyomi;
    draft.mainMinutes = main;
    draft.incrementSeconds = increment;

    const keyOfLabel = (label: string) =>
        players.find((player) => player.label === label)?.key ?? null;
    if (values.single_game === true) {
        draft.endMode = "single";
    } else if (values.sprt === true) {
        draft.endMode = "sprt";
        draft.sprtTestKey = keyOfLabel(read.sprt_test_label);
        draft.sprtBaseKey = keyOfLabel(read.sprt_base_label || read.base_label);
    } else if (read.base_label !== "") {
        draft.pairing = "base";
        draft.baseKey = keyOfLabel(read.base_label);
    }
    draft.games = read.games;
    draft.nelo0 = read.sprt_nelo0;
    draft.nelo1 = read.sprt_nelo1;
    draft.alpha = read.sprt_alpha;
    draft.beta = read.sprt_beta;
    draft.concurrency = read.concurrency;
    draft.threads = read.threads;
    draft.hashMb = read.hash_mb;
    draft.startposFile = read.startpos_file;
    draft.startposOrder = read.startpos_order;
    draft.outDir = read.out_dir;

    const rest: ToolValues = {};
    for (const [id, value] of Object.entries(values)) {
        if (!MATCH_OWNED_ARGS.has(id)) rest[id] = value;
    }
    const restored = restoreDraft(rest, context.extraArgs);
    if (restored.issues.length > 0) return null;
    draft.extra = restored.draft;
    return draft;
}

/** 出力先のフォルダの名前の提案 (`20261216-1343-new-vs-base`)。実行のたびに別の場所になるようにする。 */
export function runFolderName(now: Date, labels: readonly string[]): string {
    const pad = (value: number) => String(value).padStart(2, "0");
    const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
    const names = labels.map(labelBase).slice(0, 3).join("-vs-");
    return names === "" ? stamp : `${stamp}-${names}`;
}

export function childPath(dir: string, name: string): string {
    return joinPath(dir, name);
}

/** パスの親のディレクトリ。取れなければ null。 */
export function parentPath(path: string): string | null {
    const trimmed = path.replace(/[\\/]+$/, "");
    const cut = Math.max(trimmed.lastIndexOf("/"), trimmed.lastIndexOf("\\"));
    return cut <= 0 ? null : trimmed.slice(0, cut);
}
