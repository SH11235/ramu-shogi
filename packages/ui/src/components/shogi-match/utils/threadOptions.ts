import { detectParallelism, resolveWorkerCount } from "@shogi/app-core";
import { formatNumber, t } from "@shogi/i18n";
import type { EngineOption } from "../types";

type ThreadSelectOption = { value: number; label: string };

export const PARALLEL_WORKER_OPTIONS: ThreadSelectOption[] = [
    {
        value: 0,
        get label() {
            return t("match.threadOptions.autoOption");
        },
    },
    { value: 1, label: "1" },
    { value: 2, label: "2" },
    { value: 3, label: "3" },
    { value: 4, label: "4" },
];

export function resolveBatchWorkerCount(
    setting: number,
    nativeLimit?: number,
    maxParallel?: number,
): number {
    if (nativeLimit === undefined) {
        return Math.min(resolveWorkerCount(setting), maxParallel ?? Infinity);
    }
    if (setting === 0) return Math.max(1, Math.floor(nativeLimit / 2));
    return Number.isFinite(setting) ? Math.max(1, Math.min(nativeLimit, Math.trunc(setting))) : 1;
}

export const ANALYSIS_TIME_OPTIONS: ThreadSelectOption[] = [
    {
        value: 500,
        get label() {
            return t("match.threadOptions.durationOption", { seconds: 0.5 });
        },
    },
    {
        value: 1000,
        get label() {
            return t("match.threadOptions.durationOption", { seconds: 1 });
        },
    },
    {
        value: 2000,
        get label() {
            return t("match.threadOptions.durationOption", { seconds: 2 });
        },
    },
    {
        value: 3000,
        get label() {
            return t("match.threadOptions.durationOption", { seconds: 3 });
        },
    },
];

const DEFAULT_MAX_OPTIONS = 32;

/**
 * その AI（エンジン）が使えるスレッド数の上限。複数の AI に同じ数を当てるときは小さいほうに合わせる。
 * engineId の無い AI は、対局と同じく先頭のエンジンとみなす（useEngineManager の resolveSides）。
 */
export function threadCapOf(
    engineOptions: EngineOption[] | undefined,
    engineIds: Array<string | undefined>,
): number | undefined {
    const caps = engineIds
        .map((id) => id ?? engineOptions?.[0]?.id)
        .map((id) => engineOptions?.find((option) => option.id === id)?.maxThreads)
        .filter((cap): cap is number => cap !== undefined);
    return caps.length > 0 ? Math.min(...caps) : undefined;
}

/** 上限を超えて保存してある数は、上限として見せる（エンジンも上限に丸めて動く）。0 は自動のまま。 */
export const clampThreads = (threads: number, maxThreads: number | undefined): number =>
    maxThreads !== undefined && threads > maxThreads ? maxThreads : threads;

function maxSelectableThreads(maxThreads: number | undefined): number {
    const { detectedConcurrency } = detectParallelism();
    return Math.max(1, Math.min(detectedConcurrency, DEFAULT_MAX_OPTIONS, maxThreads ?? Infinity));
}

/** 「自動」で実際に使うスレッド数。 */
function autoThreadCount(maxThreads: number | undefined): number {
    return Math.min(detectParallelism().recommendedWorkers, maxSelectableThreads(maxThreads));
}

/**
 * 研究ノートのスレッド数（0 は自動）を、選択肢にある数に丸める。選択肢の上限（端末の論理 CPU 数と
 * エンジンの上限）を超えて保存してある数（別の端末で選んだ数など）は上限にする。
 */
export const clampStudyThreads = (threads: number, maxThreads: number | undefined): number =>
    threads > 0 ? Math.min(threads, maxSelectableThreads(maxThreads)) : 0;

/** 研究ノートで実際に使うスレッド数。選択肢に見せる数と同じ上限で丸める。 */
export const resolveStudyThreads = (threads: number, maxThreads: number | undefined): number =>
    resolveThreadCount(clampStudyThreads(threads, maxThreads), maxThreads);

/** 設定したスレッド数（0 は自動）で、実際に使う数。 */
export const resolveThreadCount = (threads: number, maxThreads: number | undefined): number =>
    threads > 0 ? clampThreads(threads, maxThreads) : autoThreadCount(maxThreads);

/**
 * スレッド数の選択肢。`maxThreads` はエンジンの上限（Web の wasm は 8）で、それより多い数は出さない
 * （選んでも黙って丸められる）。`compact` は幅の狭い選択欄用（「自動（推奨: 4）」を「自動（4）」と書く）。
 */
export function buildThreadOptions(options?: {
    compact?: boolean;
    maxThreads?: number;
}): ThreadSelectOption[] {
    const maxSelectable = maxSelectableThreads(options?.maxThreads);
    const auto = autoThreadCount(options?.maxThreads);
    const result: ThreadSelectOption[] = [
        {
            value: 0,
            label: options?.compact
                ? t("match.threadOptions.autoCompactOption", { count: auto })
                : t("match.threadOptions.autoRecommendedOption", { count: auto }),
        },
    ];
    for (let i = 1; i <= maxSelectable; i += 1) {
        result.push({ value: i, label: formatNumber(i) });
    }
    return result;
}

/**
 * 全体の解析の、同時に読む局面の数と 1 局面のスレッド数。1 局面 1 スレッドで並べるのを基本にし、
 * 並べられる局面の数に上限があるとき（Web はメモリのため 4 つまで）だけ、余りを 1 局面のスレッドに回す。
 * 合わせて `totalThreads` を超えない。
 */
export function splitStudyBatchThreads(options: {
    totalThreads: number;
    nativeLimit?: number;
    maxParallel?: number;
    maxThreads?: number;
}): { workers: number; threadsPerWorker: number } {
    const total = Math.max(1, options.totalThreads);
    const workers = resolveBatchWorkerCount(total, options.nativeLimit, options.maxParallel);
    const threadsPerWorker = Math.max(
        1,
        Math.min(Math.floor(total / workers), options.maxThreads ?? Number.POSITIVE_INFINITY),
    );
    return { workers, threadsPerWorker };
}
