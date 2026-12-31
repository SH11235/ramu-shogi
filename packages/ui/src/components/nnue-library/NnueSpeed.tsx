import {
    engineActivity,
    NNUE_SPEED_BENCHMARK_MS_PER_POSITION,
    NNUE_SPEED_BENCHMARK_POSITIONS,
    nnueSpeedStore,
    runNnueSpeedBenchmark,
} from "@shogi/app-controller";
import type { NnueMeta } from "@shogi/app-core";
import { detectParallelism, formatNodesPerSecond, nnueSpeedRows } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { formatNumber, t } from "@shogi/i18n";
import type { ReactElement } from "react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Button } from "../button";
import { ChevronIcon } from "../chevron-icon";
import { NativeSelect } from "../native-select";
import { Popover, PopoverContent, PopoverTrigger } from "../popover";
import { ENGINE_THREADS_STORAGE_KEY } from "../shogi-match/constants";
import { StableText } from "../stable-text";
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
          threads: number;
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
                setState({ phase: "done", contentHash, threads, message: null });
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
            setState({ phase: "done", contentHash, threads, message: null });
        } catch {
            setState({
                phase: "done",
                contentHash,
                threads,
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

/**
 * AI の行に出す、この端末での NPS。スレッド数を選んで測る欄と、そのスレッド数の値を 1 行に並べる。値を押すと、
 * スレッド数ごとの計測と対局での実測の表を重ねて出す（行の高さは、記録が増えても変わらない）。
 * 端末に無い AI も、測るときにダウンロードする（`downloadNote` で通信量を知らせる）。
 * 計測中も、前回測った値は完了までそのまま見せる。
 */
export function NnueSpeedTable({
    name,
    contentHash,
    prepare,
    downloadNote,
    support,
    benchmark,
    disabledReason,
    blockedReasonId,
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
    /** 測れない理由を画面に出している要素 */
    blockedReasonId?: string;
}): ReactElement | null {
    const data = useSyncExternalStore(nnueSpeedStore.subscribe, nnueSpeedStore.getSnapshot);
    const rowsOf = (threaded: boolean) =>
        nnueSpeedRows(data, {
            contentHash,
            engineVersion: support.environment.engineVersion,
            threaded,
        });
    // マルチスレッド版が起動できず 1 スレッド版で動いた値しか無ければ、それを見せる（版は混ぜない）
    const preferred = rowsOf(support.environment.threaded);
    const rows = preferred.length > 0 ? preferred : rowsOf(!support.environment.threaded);
    const { state, threadCap } = benchmark;
    const [selectedThreads, setSelectedThreads] = useState(benchmark.currentThreads);
    const running = state.phase === "running" && state.contentHash === contentHash ? state : null;
    const totalSeconds =
        (NNUE_SPEED_BENCHMARK_POSITIONS.length * NNUE_SPEED_BENCHMARK_MS_PER_POSITION) / 1000;
    const message =
        state.phase === "done" &&
        state.contentHash === contentHash &&
        state.threads === selectedThreads
            ? state.message
            : null;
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

    const canMeasure = support.createBenchmarkClient !== undefined;
    if (!canMeasure && rows.length === 0) return null;

    // 選んだスレッド数の記録。1 スレッド版でしか動かなかったときと、測る欄が無いときは、ある記録を出す。
    const shownRow =
        rows.find((row) => row.threads === selectedThreads) ??
        (!canMeasure || preferred.length === 0 ? rows[0] : undefined);
    const shownNps = shownRow?.benchmarkNps ?? shownRow?.observedNps ?? null;
    const shownThreads =
        shownRow && (!canMeasure || shownRow.threads !== selectedThreads)
            ? `${t("nnue.speed.threadOptionLabel", { count: shownRow.threads })} `
            : "";
    const valueText =
        message?.label ??
        (shownNps === null
            ? t("nnue.speed.unmeasuredLabel")
            : `${shownThreads}${t("nnue.speed.estimatedNpsLabel", {
                  nps: formatNodesPerSecond(shownNps, formatNumber),
              })} NPS`);
    const tableLabel = t("nnue.speed.tableLabel", { name });

    return (
        <div className="flex flex-col items-start gap-1 text-xs text-wafuu-sumi-light">
            <div className="flex w-full min-w-0 items-center gap-2">
                {canMeasure && (
                    <>
                        <NativeSelect
                            wrapperClassName="shrink-0"
                            aria-label={t("nnue.speed.threadSelectLabel")}
                            value={selectedThreads}
                            onChange={(event) => setSelectedThreads(Number(event.target.value))}
                            disabled={running !== null}
                            className="h-9 py-0 pl-2 pr-8 text-sm [@media(pointer:coarse)]:h-10"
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
                            data-row-action="measure"
                            className="shrink-0 px-2 tabular-nums [@media(pointer:coarse)]:h-10"
                            disabled={running !== null || blockedReason !== undefined}
                            aria-describedby={blockedReasonId}
                            title={
                                blockedReason ??
                                t("nnue.speed.startHint", { seconds: totalSeconds })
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
                            <StableText
                                className="place-items-center"
                                shown={
                                    !running
                                        ? "start"
                                        : runningIndex === null
                                          ? "preparing"
                                          : "remaining"
                                }
                                options={{
                                    start: t("nnue.speed.startButton"),
                                    preparing: t("nnue.speed.preparingLabel"),
                                    remaining: t("nnue.speed.remainingTimeLabel", {
                                        seconds:
                                            runningIndex === null
                                                ? totalSeconds
                                                : benchmarkRemainingSeconds(
                                                      runningIndex,
                                                      clock.now - clock.indexStartedAt,
                                                  ),
                                    }),
                                }}
                            />
                        </Button>
                    </>
                )}
                {rows.length === 0 ? (
                    <span
                        aria-live="polite"
                        title={message?.detail ?? undefined}
                        className="min-w-0 truncate"
                    >
                        {valueText}
                    </span>
                ) : (
                    <Popover>
                        <PopoverTrigger asChild>
                            <Button
                                size="sm"
                                variant="ghost"
                                aria-label={`${valueText} ${tableLabel}`}
                                title={message?.detail ?? undefined}
                                className="-ml-1 min-w-0 shrink justify-start gap-0.5 px-1 text-xs font-normal tabular-nums [@media(pointer:coarse)]:h-10"
                            >
                                {/* 値の桁が変わっても、右の印を動かさない。 */}
                                <span
                                    aria-live="polite"
                                    className={cn(
                                        // 幅が足りず印を出せない画面では、押せることを下線で示す。
                                        "min-w-0 truncate max-[350px]:underline max-[350px]:decoration-dotted max-[350px]:underline-offset-2",
                                        !message && !shownThreads && "w-20 text-left",
                                    )}
                                >
                                    {valueText}
                                </span>
                                <ChevronIcon className="h-3 w-3 shrink-0 max-[350px]:hidden" />
                            </Button>
                        </PopoverTrigger>
                        <PopoverContent
                            align="end"
                            collisionPadding={8}
                            className="max-h-[var(--radix-popover-content-available-height)] w-auto max-w-[calc(100vw-16px)] overflow-y-auto"
                        >
                            {/* 狭い幅や大きな文字では、表だけを横に送る。キーボードでも送れるようにする。 */}
                            <section
                                // biome-ignore lint/a11y/noNoninteractiveTabindex: 横に送る領域は、フォーカスできないとキーボードで送れない
                                tabIndex={0}
                                aria-label={tableLabel}
                                className="max-w-full overflow-x-auto rounded-sm text-xs text-wafuu-sumi-light focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                                <SpeedRecords rows={rows} />
                            </section>
                        </PopoverContent>
                    </Popover>
                )}
            </div>
            {canMeasure && keptNote && (
                <p className={noteVisible ? undefined : "invisible"} aria-hidden={!noteVisible}>
                    {keptNote}
                </p>
            )}
        </div>
    );
}

function SpeedRecords({ rows }: { rows: ReturnType<typeof nnueSpeedRows> }): ReactElement {
    return (
        <table className="w-fit border-collapse whitespace-nowrap text-left tabular-nums">
            <thead>
                <tr className="border-b border-border">
                    <th className="py-1 pr-4 font-normal">{t("nnue.speed.threadCountHeading")}</th>
                    <th className="py-1 pr-4 font-normal">NPS</th>
                    <th className="py-1 font-normal">{t("nnue.speed.observedSpeedHeading")}</th>
                </tr>
            </thead>
            <tbody>
                {rows.map((row) => (
                    <tr key={row.threads} className="text-wafuu-sumi">
                        <td className="py-1 pr-4">{row.threads}</td>
                        <td className="py-1 pr-4">
                            {row.benchmarkNps === null
                                ? "—"
                                : t("nnue.speed.estimatedNpsLabel", {
                                      nps: formatNodesPerSecond(row.benchmarkNps, formatNumber),
                                  })}
                        </td>
                        <td className="py-1">
                            {row.observedNps === null
                                ? "—"
                                : t("nnue.speed.observedNpsLabel", {
                                      nps: formatNodesPerSecond(row.observedNps, formatNumber),
                                      count: row.observedCount,
                                  })}
                        </td>
                    </tr>
                ))}
            </tbody>
        </table>
    );
}
