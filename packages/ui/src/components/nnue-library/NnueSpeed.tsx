import {
    engineActivity,
    NNUE_SPEED_BENCHMARK_MS_PER_POSITION,
    NNUE_SPEED_BENCHMARK_POSITIONS,
    nnueSpeedStore,
    runNnueSpeedBenchmark,
} from "@shogi/app-controller";
import type { NnueMeta, NnueSpeedRow } from "@shogi/app-core";
import { detectParallelism, formatNodesPerSecond, nnueSpeedRows } from "@shogi/app-core";
import { formatNumber, t } from "@shogi/i18n";
import type { ReactElement } from "react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Button } from "../button";
import { NativeSelect } from "../native-select";
import { ENGINE_THREADS_STORAGE_KEY } from "../shogi-match/constants";
import type { NnueSpeedSupport } from "./types";

/**
 * 対局・解析のスレッド設定（先後で多いほう。解析エンジンと同じ決め方）を、エンジンの上限に丸めた数。
 * 0（自動）は推奨値にする。
 */

function readCurrentThreads(maxThreads: number | undefined): number {
    const resolve = (value: unknown) =>
        typeof value === "number" && Number.isFinite(value) && value > 0
            ? Math.trunc(value)
            : detectParallelism().recommendedWorkers;
    let stored: unknown = null;
    try {
        const raw = localStorage.getItem(ENGINE_THREADS_STORAGE_KEY);
        stored = raw ? JSON.parse(raw) : null;
    } catch {
        stored = null;
    }
    const threads =
        stored && typeof stored === "object"
            ? Math.max(
                  resolve((stored as { sente?: unknown }).sente),
                  resolve((stored as { gote?: unknown }).gote),
              )
            : resolve(stored);
    return Math.max(1, maxThreads !== undefined ? Math.min(threads, maxThreads) : threads);
}

/**
 * 計測の残り秒数。`index` 番目の局面を読み始めてから `elapsedMs` たったとき。いまの局面を読み終える
 * までは、次の局面からの分より少なくしない（局面が替わる知らせが少し遅れても、先に 0 にしない）。
 */
export function benchmarkRemainingSeconds(index: number, elapsedMs: number): number {
    const left = NNUE_SPEED_BENCHMARK_POSITIONS.length - index;
    const ms = NNUE_SPEED_BENCHMARK_MS_PER_POSITION;
    return Math.max(
        ((left - 1) * ms) / 1000,
        Math.ceil((left * ms - Math.max(0, elapsedMs)) / 1000),
    );
}

type BenchmarkState =
    | { phase: "idle" }
    /** `index` が null のあいだは、評価関数を用意している（端末に無ければダウンロードしている） */
    | { phase: "running"; contentHash: string; threads: number; index: number | null }
    /** `message` は測れなかったときの一言と、その理由 */
    | {
          phase: "done";
          contentHash: string;
          message: { label: string; detail: string | null } | null;
      };

interface BenchmarkTarget {
    contentHash: string;
    threads: number;
    /** 測る評価関数を用意する。用意できなければ undefined（理由は呼び出し側が出す） */
    prepare: () => Promise<NnueMeta | undefined>;
}

/** 「速さを測る」の進み具合。1 度に 1 つの AI・1 つのスレッド数だけ測る。 */
export function useNnueSpeedBenchmark(support: NnueSpeedSupport | undefined) {
    const [state, setState] = useState<BenchmarkState>({ phase: "idle" });
    const controllerRef = useRef<AbortController | null>(null);
    const abortReasonRef = useRef<string | null>(null);
    const activity = useSyncExternalStore(engineActivity.subscribe, engineActivity.getSnapshot);
    const [threadCap] = useState(
        () => support?.maxThreads ?? detectParallelism().detectedConcurrency,
    );
    // 上限を超えて保存してある数は上限にする（選択欄に無い数を測らないように）。
    const [currentThreads] = useState(() =>
        Math.min(readCurrentThreads(support?.maxThreads), threadCap),
    );

    const abort = (reason: string) => {
        if (!controllerRef.current) return;
        abortReasonRef.current = reason;
        controllerRef.current.abort();
    };

    // 画面を閉じたら測るのをやめる（計測のエンジンを残さない）。
    useEffect(() => () => controllerRef.current?.abort(), []);

    const start = async ({ contentHash, threads, prepare }: BenchmarkTarget) => {
        const createClient = support?.createBenchmarkClient;
        if (!support || !createClient || controllerRef.current) return;
        const controller = new AbortController();
        controllerRef.current = controller;
        abortReasonRef.current = null;
        setState({ phase: "running", contentHash, threads, index: null });
        // 裏に回ったブラウザは探索を遅らせるので、測った値が低く出る。止めて捨てる。
        const onVisibilityChange = () => {
            if (document.visibilityState === "hidden") {
                abort(t("nnue.speed.navigationAbortMessage"));
            }
        };
        document.addEventListener("visibilitychange", onVisibilityChange);
        let unsubscribeActivity = () => {};
        try {
            const meta = await prepare();
            if (!meta) {
                setState({ phase: "done", contentHash, message: null });
                return;
            }
            if (controller.signal.aborted) throw new Error("aborted");
            // 測っている途中で対局・解析が始まったら、互いに遅くなるので止める。待機しているだけの
            // エンジン（開く前からあったもの）は探索しないので数えない。増えるのは計測のエンジンの 1 つだけ。
            const liveBefore = engineActivity.getSnapshot().live;
            unsubscribeActivity = engineActivity.subscribe(() => {
                const { live, searching } = engineActivity.getSnapshot();
                if (live > liveBefore + 1 || searching > 1) {
                    abort(t("nnue.speed.engineBusyAbortMessage"));
                }
            });
            // エンジンの起動・NNUE の読み込みの間は「準備中」のままにし、最初の局面を読み始めて
            // （`onProgress(0)`）から残り時間を数える。
            const result = await runNnueSpeedBenchmark({
                createClient,
                nnueId: meta.id,
                layerStacks: meta.layerStacks,
                fvScale: meta.fvScale,
                threads,
                signal: controller.signal,
                onProgress: (index) => setState({ phase: "running", contentHash, threads, index }),
            });
            nnueSpeedStore.setBenchmark(
                {
                    contentHash: meta.contentHashSha256,
                    threads: result.threads,
                    engineVersion: support.environment.engineVersion,
                    threaded: result.threaded ?? support.environment.threaded,
                },
                result.nps,
                Date.now(),
            );
            setState({ phase: "done", contentHash, message: null });
        } catch {
            setState({
                phase: "done",
                contentHash,
                message: controller.signal.aborted
                    ? { label: t("nnue.speed.abortedLabel"), detail: abortReasonRef.current }
                    : {
                          label: t("nnue.speed.failureLabel"),
                          detail: t("nnue.speed.failureMessage"),
                      },
            });
        } finally {
            document.removeEventListener("visibilitychange", onVisibilityChange);
            unsubscribeActivity();
            controllerRef.current = null;
        }
    };

    return {
        threadCap,
        currentThreads,
        state,
        isRunning: state.phase === "running",
        /** 探索中のエンジンがあるあいだは測らない */
        isEngineBusy: activity.searching > 0,
        start,
    };
}

type Benchmark = ReturnType<typeof useNnueSpeedBenchmark>;

/** この AI の記録 (計測と対局での実測) をスレッド数の順に。マルチスレッド版の値が無ければ 1 スレッド版の値 (版は混ぜない) */
function useSpeedRows(contentHash: string, support: NnueSpeedSupport): NnueSpeedRow[] {
    const data = useSyncExternalStore(nnueSpeedStore.subscribe, nnueSpeedStore.getSnapshot);
    const rowsOf = (threaded: boolean) =>
        nnueSpeedRows(data, {
            contentHash,
            engineVersion: support.environment.engineVersion,
            threaded,
        });
    const preferred = rowsOf(support.environment.threaded);
    return preferred.length > 0 ? preferred : rowsOf(!support.environment.threaded);
}

/**
 * 行の要約に出す 1 つの速さ。対局で使うスレッド数の値を先に、無ければ記録のある最多のスレッド数の値。
 * 計測の値を対局での実測より先にする (実測は局面や持ち時間で揺れる)。
 */
export function summarySpeed(
    rows: readonly NnueSpeedRow[],
    currentThreads: number,
): { nps: number; threads: number } | null {
    const speedOf = (row: NnueSpeedRow) => row.benchmarkNps ?? row.observedNps;
    const current = rows.find((row) => row.threads === currentThreads);
    const row = current && speedOf(current) !== null ? current : rows.at(-1);
    const nps = row ? speedOf(row) : null;
    return row && nps !== null ? { nps, threads: row.threads } : null;
}

/**
 * AI の行の要約に置く、この端末での速さの 1 文。測れない環境で記録も無いときは出さない。
 */
export function NnueSpeedSummary({
    contentHash,
    support,
    currentThreads,
}: {
    contentHash: string;
    support: NnueSpeedSupport;
    currentThreads: number;
}): ReactElement | null {
    const speed = summarySpeed(useSpeedRows(contentHash, support), currentThreads);
    if (!speed && support.createBenchmarkClient === undefined) return null;
    return (
        <span>
            {speed
                ? t("nnue.speed.summaryLabel", {
                      nps: formatNodesPerSecond(speed.nps, formatNumber),
                      threads: speed.threads,
                  })
                : t("nnue.speed.notMeasuredLabel")}
        </span>
    );
}

/**
 * 「詳しい情報」に置く、この端末での速さを測る欄と記録の表。スレッド数を選んで測る欄（測り直しも同じ操作）を
 * 上に置き、その下に記録のあるスレッド数だけ、計測と対局での実測を並べる（値の無い行・列は出さない）。
 * 端末に無い AI も、測るときにダウンロードする（`downloadNote` で通信量を知らせる）。
 * 測れない環境（`createBenchmarkClient` が無い）では、記録があるときだけ表を出す。
 */
export function NnueSpeedTable({
    name,
    contentHash,
    prepare,
    downloadNote,
    support,
    benchmark,
    disabledReason,
}: {
    /** 表の領域名に使う AI の名前 */
    name: string;
    contentHash: string;
    prepare: BenchmarkTarget["prepare"];
    downloadNote?: string;
    support: NnueSpeedSupport;
    benchmark: Benchmark;
    /** 測れない理由（対局中・ほかの処理中など） */
    disabledReason?: string;
}): ReactElement | null {
    const rows = useSpeedRows(contentHash, support);
    const { state, threadCap } = benchmark;
    const [selectedThreads, setSelectedThreads] = useState(benchmark.currentThreads);
    const running = state.phase === "running" && state.contentHash === contentHash ? state : null;
    const tableRows: NnueSpeedRow[] =
        running && !rows.some((row) => row.threads === running.threads)
            ? [
                  ...rows,
                  {
                      threads: running.threads,
                      benchmarkNps: null,
                      observedNps: null,
                      observedCount: 0,
                  },
              ].sort((a, b) => a.threads - b.threads)
            : rows;
    const showBenchmark = running !== null || rows.some((row) => row.benchmarkNps !== null);
    const showObserved = rows.some((row) => row.observedNps !== null);
    const totalSeconds =
        (NNUE_SPEED_BENCHMARK_POSITIONS.length * NNUE_SPEED_BENCHMARK_MS_PER_POSITION) / 1000;
    const message =
        state.phase === "done" && state.contentHash === contentHash ? state.message : null;
    // 測る途中でダウンロードが済むと注記は要らなくなるが、出ていた注記の行は見えなくするだけで残し、
    // カードの高さを変えない。props の変化に合わせた state の更新なので render の中で行う（React の推奨する形）。
    const [keptNote, setKeptNote] = useState(downloadNote);
    if (downloadNote && downloadNote !== keptNote) setKeptNote(downloadNote);
    const [noteDuringRun, setNoteDuringRun] = useState(false);
    if (!running && noteDuringRun) setNoteDuringRun(false);
    const noteVisible = Boolean(downloadNote) || (running !== null && noteDuringRun);
    const blockedReason =
        disabledReason ??
        (benchmark.isRunning
            ? t("nnue.speed.benchmarkBusyHint")
            : benchmark.isEngineBusy
              ? t("nnue.speed.engineBusyHint")
              : undefined);
    // 局面ごとに決まった時間だけ読むので、残りの局面の数と、いまの局面を読み始めてからの時間で
    // 残り時間が分かる。局面が替わるのを待たず 1 秒ごとに数え直す（止まって見えないように）。
    const runningIndex = running?.index ?? null;
    // いまの局面を読み始めた時刻と、いまの時刻（局面が替わったとき、その後は 1 秒ごとに取り直す）。
    const [clock, setClock] = useState({ indexStartedAt: 0, now: 0 });
    useEffect(() => {
        if (runningIndex === null) return;
        const startedAt = Date.now();
        setClock({ indexStartedAt: startedAt, now: startedAt });
        const timer = setInterval(
            () => setClock({ indexStartedAt: startedAt, now: Date.now() }),
            1_000,
        );
        return () => clearInterval(timer);
    }, [runningIndex]);
    const progressLabel = !running
        ? null
        : runningIndex === null
          ? t("nnue.speed.preparingLabel")
          : t("nnue.speed.remainingTimeLabel", {
                seconds: benchmarkRemainingSeconds(runningIndex, clock.now - clock.indexStartedAt),
            });

    const canMeasure = support.createBenchmarkClient !== undefined;
    if (!canMeasure && rows.length === 0) return null;

    return (
        <div className="flex flex-col items-start gap-2 text-xs text-wafuu-sumi-light">
            {canMeasure && (
                <div className="flex w-full min-w-0 items-center gap-2">
                    <NativeSelect
                        wrapperClassName="shrink-0"
                        aria-label={t("nnue.speed.threadSelectLabel")}
                        value={selectedThreads}
                        onChange={(event) => setSelectedThreads(Number(event.target.value))}
                        disabled={running !== null}
                        // 表と同じ文字の大きさにする（指で操作する端末では、拡大を防ぐ共通の指定で 16px になる）
                        className="h-8 py-0 pl-2 pr-8 text-xs"
                    >
                        {Array.from(
                            { length: Math.max(1, threadCap) },
                            (_, index) => index + 1,
                        ).map((threads) => (
                            <option key={threads} value={threads}>
                                {t("nnue.speed.threadOptionLabel", { count: threads })}
                            </option>
                        ))}
                    </NativeSelect>
                    <Button
                        size="sm"
                        variant="outline"
                        className="h-8 shrink-0 px-3 text-xs [@media(pointer:coarse)]:text-base"
                        disabled={running !== null || blockedReason !== undefined}
                        title={
                            blockedReason ?? t("nnue.speed.startHint", { seconds: totalSeconds })
                        }
                        onClick={() => {
                            // 押したときに注記が出ていれば、測り終えるまで出したままにする
                            setNoteDuringRun(Boolean(downloadNote));
                            void benchmark.start({
                                contentHash,
                                threads: selectedThreads,
                                prepare,
                            });
                        }}
                    >
                        {progressLabel ?? t("nnue.speed.startButton")}
                    </Button>
                    {/* 出たり消えたりしてもカードの高さが変わらないよう、操作の行に一言だけ置く */}
                    {message && (
                        <span
                            aria-live="polite"
                            title={message.detail ?? undefined}
                            className="min-w-0 truncate"
                        >
                            {message.label}
                        </span>
                    )}
                </div>
            )}
            {/* 狭い幅や大きな文字では、表だけを横に送る（行の幅を表の幅まで広げない）。キーボードでも送れるよう、
                領域にフォーカスできるようにする。 */}
            {tableRows.length > 0 && (
                <section
                    // biome-ignore lint/a11y/noNoninteractiveTabindex: 横に送る領域は、フォーカスできないとキーボードで送れない
                    tabIndex={0}
                    aria-label={t("nnue.speed.tableLabel", { name })}
                    className="max-w-full overflow-x-auto rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                    <table className="w-fit border-collapse whitespace-nowrap text-left tabular-nums">
                        <thead>
                            <tr className="border-b border-border">
                                <th className="py-1 pr-4 font-normal">
                                    {t("nnue.speed.threadCountHeading")}
                                </th>
                                {showBenchmark && <th className="py-1 pr-4 font-normal">NPS</th>}
                                {showObserved && (
                                    <th className="py-1 font-normal">
                                        {t("nnue.speed.observedSpeedHeading")}
                                    </th>
                                )}
                            </tr>
                        </thead>
                        <tbody>
                            {tableRows.map((row) => (
                                <tr key={row.threads} className="text-wafuu-sumi">
                                    <td className="py-1 pr-4">{row.threads}</td>
                                    {showBenchmark && (
                                        <td className="py-1 pr-4">
                                            {running?.threads === row.threads
                                                ? t("nnue.speed.measuringLabel")
                                                : row.benchmarkNps === null
                                                  ? "—"
                                                  : t("nnue.speed.estimatedNpsLabel", {
                                                        nps: formatNodesPerSecond(
                                                            row.benchmarkNps,
                                                            formatNumber,
                                                        ),
                                                    })}
                                        </td>
                                    )}
                                    {showObserved && (
                                        <td className="py-1">
                                            {row.observedNps === null
                                                ? "—"
                                                : t("nnue.speed.observedNpsLabel", {
                                                      nps: formatNodesPerSecond(
                                                          row.observedNps,
                                                          formatNumber,
                                                      ),
                                                      count: row.observedCount,
                                                  })}
                                        </td>
                                    )}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </section>
            )}
            {canMeasure && keptNote && (
                <p className={noteVisible ? undefined : "invisible"} aria-hidden={!noteVisible}>
                    {keptNote}
                </p>
            )}
        </div>
    );
}
