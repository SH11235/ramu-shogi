/**
 * 読みの進み具合（読んでいる段・時間・局面数）。
 *
 * エンジンは段（深さ）を読み終えたときにしか候補を送らないことがあり、深い段では数分のあいだ値が
 * 変わらない。時間は画面の時計で進め、エンジンから値が届いたら合わせる。
 */

import type { StudyAnalysisResult, StudyCandidate } from "@shogi/app-core";
import type { EngineInfoEvent } from "@shogi/engine-client";
import { formatNumber, getLocale, t } from "@shogi/i18n";
import { useEffect, useState } from "react";

/** エンジンが送ってきた読みの時間と、それを受け取った時刻（`Date.now()`）。 */
export interface StudyEngineTime {
    ms: number;
    at: number;
}

/** 候補とは別に届く、読みの進み具合。 */
export interface StudyReadingStatus {
    /** いまの区切りより前に読んだ時間（止めていた時間は含まない）。 */
    elapsedBeforeMs: number;
    /** いまの区切りでエンジンが送ってきた時間（`elapsedBeforeMs` を足した値）。届く前は null。 */
    engineTime: StudyEngineTime | null;
    /** 読んだ局面の数（いまの区切りより前の分を足した値）。届く前は null。 */
    nodes: number | null;
    /** 毎秒の局面数。 */
    nps: number | null;
    /** エンジンが「いま読んでいる段」として送ってきた深さ（currmove や一定間隔の値に付く）。 */
    depth: number | null;
}

type StudyReadingInfo = Pick<
    EngineInfoEvent,
    "depth" | "timeMs" | "nodes" | "nps" | "scoreCp" | "scoreMate" | "pv" | "currMove"
>;

const finiteCount = (value: number | undefined): number | null =>
    value !== undefined && Number.isFinite(value) && value >= 0 ? Math.trunc(value) : null;

/** 1 回の区切りの info から、進み具合を集める。区切り（続けて読む）ごとに作り直す。 */
export function createStudyReadingTracker(): {
    push: (info: StudyReadingInfo, now: number) => void;
    status: (elapsedBeforeMs: number, nodesBefore?: number) => StudyReadingStatus;
} {
    let timeMs: number | null = null;
    let timeAt: number | null = null;
    let nodes: number | null = null;
    let nps: number | null = null;
    let depth: number | null = null;
    return {
        push(info, now) {
            const time = finiteCount(info.timeMs);
            // 届いた時間が前より短いことがある（補助スレッドの分を含まない値など）ので、戻さない。
            if (time !== null && (timeMs === null || time >= timeMs)) {
                timeMs = time;
                timeAt = now;
            }
            const infoNodes = finiteCount(info.nodes);
            if (infoNodes !== null) nodes = Math.max(nodes ?? 0, infoNodes);
            nps = finiteCount(info.nps) ?? nps;
            const infoDepth = finiteCount(info.depth);
            if (info.currMove !== undefined) {
                depth = infoDepth ?? depth;
            } else if (
                infoDepth !== null &&
                info.scoreCp === undefined &&
                info.scoreMate === undefined &&
                (info.pv === undefined || info.pv.length === 0)
            ) {
                // 候補の無い深さ付きの値は、いま読んでいる段の知らせ。
                depth = infoDepth;
            }
        },
        status(elapsedBeforeMs, nodesBefore = 0) {
            return {
                elapsedBeforeMs,
                engineTime:
                    timeMs === null || timeAt === null
                        ? null
                        : { ms: elapsedBeforeMs + timeMs, at: timeAt },
                nodes: nodes === null ? null : nodesBefore + nodes,
                nps,
                depth,
            };
        },
    };
}

/**
 * 読みの途中経過を、間隔を空けて画面へ写す。間隔より短く届いた分は捨てずに、間隔が空いたときに写す
 * （次の値が数分届かなくても、届いた本や局面数を写し損ねないように）。
 */
export function createStudyLiveThrottle(
    write: () => void,
    intervalMs: number,
): { request: (now: number) => void; cancel: () => void } {
    let writtenAt = Number.NEGATIVE_INFINITY;
    let timer: ReturnType<typeof setTimeout> | null = null;
    // 探索や途中保存は止めず、隠れている間の表示だけを復帰時の 1 回にまとめる。
    let waitingForVisibility = false;
    const cancel = () => {
        if (timer !== null) clearTimeout(timer);
        timer = null;
        if (waitingForVisibility) {
            document.removeEventListener("visibilitychange", resume);
            waitingForVisibility = false;
        }
    };
    const flush = (now: number) => {
        if (typeof document !== "undefined" && document.hidden) {
            if (!waitingForVisibility) {
                waitingForVisibility = true;
                document.addEventListener("visibilitychange", resume);
            }
            return;
        }
        cancel();
        writtenAt = now;
        write();
    };
    function resume() {
        if (!document.hidden) flush(Date.now());
    }
    return {
        request(now) {
            if (waitingForVisibility) return;
            if (now - writtenAt >= intervalMs) {
                flush(now);
                return;
            }
            timer ??= setTimeout(
                () => {
                    timer = null;
                    flush(Date.now());
                },
                writtenAt + intervalMs - now,
            );
        },
        cancel,
    };
}

/** 読みの時間（42 秒・1 分 23 秒・1 時間 02 分）。 */
export function formatStudyElapsed(ms: number): string {
    const seconds = Math.max(0, Math.floor(ms / 1000));
    if (seconds < 60) return t("study.readingProgress.secondsLabel", { count: seconds });
    if (seconds < 3600) {
        return t("study.readingProgress.minutesSecondsLabel", {
            minutes: Math.floor(seconds / 60),
            seconds: String(seconds % 60).padStart(2, "0"),
        });
    }
    return t("study.readingProgress.hoursMinutesLabel", {
        hours: Math.floor(seconds / 3600),
        minutes: String(Math.floor(seconds / 60) % 60).padStart(2, "0"),
    });
}

/** 読んだ局面の数（1 万以上は「万」「億」、英語は「K」「M」で丸める）。 */
export function formatStudyNodes(nodes: number): string {
    if (nodes >= 10_000 && getLocale() === "en")
        return t("study.readingProgress.compactPositionsLabel", {
            count: formatNumber(nodes, { notation: "compact", maximumFractionDigits: 1 }),
        });
    if (nodes >= 100_000_000)
        return t("study.readingProgress.hundredMillionPositionsLabel", {
            count: (nodes / 100_000_000).toFixed(1),
        });
    if (nodes >= 10_000)
        return t("study.readingProgress.tenThousandPositionsLabel", {
            count: Math.round(nodes / 10_000),
        });
    return t("study.readingProgress.positionsLabel", { count: nodes });
}

/** 毎秒の局面数（「毎秒 510 万局面」）。 */
export function formatStudyNps(nps: number): string {
    return t("study.readingProgress.positionsPerSecondLabel", {
        positions: formatStudyNodes(Math.round(nps)),
    });
}

/** 前の段の値のまま残っている候補（次の段の本が揃う前に、その本がまだ届いていない）。 */
export function isStudyCandidateStale(
    result: Pick<StudyAnalysisResult, "depth">,
    candidate: Pick<StudyCandidate, "depth">,
): boolean {
    return candidate.depth < result.depth;
}

/** 読みの途中経過のうち、進み具合に使うもの。 */
export interface StudyReadingSnapshot {
    nodeId: string;
    depth: number | null;
    startedAt: number | null;
    preview: StudyAnalysisResult | null;
    status?: StudyReadingStatus | null;
    /** 結果を保存する設定（読んでいる本の数を見るのに使う）。 */
    layer?: { runtime: { multiPv: number } } | null;
}

/**
 * いま読んでいる段。エンジンが読んでいる段を送ってきていればそれを、無ければ候補から「読み終えた段 + 1」
 * （次の段の本がまだ揃っていなければ、その段）を使う。どちらもあれば深いほう。
 */
export function studyReadingDepth(
    live: StudyReadingSnapshot,
    /** 局面の合法手の数。本の数がこれより少なくても段は揃う。分からなければ null。 */
    rootMoveCount: number | null = null,
): number | null {
    const reported = live.status?.depth ?? null;
    const { preview } = live;
    if (preview === null) return reported ?? (live.depth === null ? null : live.depth + 1);
    const lines = Math.min(
        live.layer?.runtime.multiPv ?? 1,
        rootMoveCount ?? Number.POSITIVE_INFINITY,
    );
    const settled =
        preview.candidates.length >= lines &&
        preview.candidates.every((candidate) => !isStudyCandidateStale(preview, candidate));
    const fromLines = preview.depth + (settled ? 1 : 0);
    return reported === null ? fromLines : Math.max(reported, fromLines);
}

/** 読んだ局面の数。候補の値と進み具合の値の多いほう（届いた値が前より少なくても戻さない）。 */
export function studyReadingNodes(live: StudyReadingSnapshot): number | null {
    const fromLines = live.preview?.nodes ?? null;
    const reported = live.status?.nodes ?? null;
    if (fromLines === null) return reported;
    return reported === null ? fromLines : Math.max(fromLines, reported);
}

/** 毎秒の局面数。エンジンが送ってこなければ、局面数と時間から求める。 */
export function studyReadingNps(live: StudyReadingSnapshot): number | null {
    const reported = live.status?.nps ?? null;
    if (reported !== null) return reported;
    const nodes = live.preview?.nodes ?? null;
    const timeMs = live.preview?.timeMs ?? null;
    return nodes !== null && timeMs !== null && timeMs >= 1000 ? (nodes * 1000) / timeMs : null;
}

/** 画面の時計の状態（読み始めた時刻ごと）。 */
export interface StudyClockState {
    nodeId: string;
    startedAt: number | null;
    ms: number;
}

/**
 * 時計を進める。エンジンの時間が画面の時計より進んでいれば飛ばし、遅れていれば戻さずに追いつくまで待つ。
 * 続けて読んだ区切りでは、前の区切りまでの時間から進める（止めていた時間は数えない）。
 */
export function nextStudyClock(
    previous: StudyClockState | null,
    live: StudyReadingSnapshot,
    now: number,
): StudyClockState | null {
    const elapsedBefore = live.status?.elapsedBeforeMs ?? 0;
    const sameRun =
        previous !== null &&
        previous.nodeId === live.nodeId &&
        (previous.startedAt === live.startedAt || elapsedBefore > 0);
    // 区切りの間（続きを読む準備の間）は止めておく。
    if (live.startedAt === null) return previous;
    const anchor = live.status?.engineTime ?? { ms: elapsedBefore, at: live.startedAt };
    const estimate = anchor.ms + Math.max(0, now - anchor.at);
    const ms = sameRun ? Math.max(previous.ms, estimate) : estimate;
    return { nodeId: live.nodeId, startedAt: live.startedAt, ms };
}

const CLOCK_TICK_MS = 1_000;

/**
 * 読みの時計（ミリ秒）。`running` の間は毎秒進め、止めたらその値のまま残す。読み始める前は null。
 */
export function useStudyReadingClock(
    live: StudyReadingSnapshot | null | undefined,
    running: boolean,
): number | null {
    const [clock, setClock] = useState<StudyClockState | null>(null);
    const nodeId = live?.nodeId ?? null;
    const startedAt = live?.startedAt ?? null;
    const elapsedBefore = live?.status?.elapsedBeforeMs ?? 0;
    const engineMs = live?.status?.engineTime?.ms ?? null;
    const engineAt = live?.status?.engineTime?.at ?? null;
    useEffect(() => {
        if (!running || nodeId === null) return;
        const snapshot: StudyReadingSnapshot = {
            nodeId,
            depth: null,
            startedAt,
            preview: null,
            status: {
                elapsedBeforeMs: elapsedBefore,
                engineTime:
                    engineMs === null || engineAt === null ? null : { ms: engineMs, at: engineAt },
                nodes: null,
                nps: null,
                depth: null,
            },
        };
        const update = () => setClock((previous) => nextStudyClock(previous, snapshot, Date.now()));
        if (startedAt === null) {
            update();
            return;
        }
        // 経過時間は絶対時刻から求められるので、非表示中は時計の描画だけ止める。
        let timer: ReturnType<typeof setInterval> | undefined;
        const sync = () => {
            clearInterval(timer);
            if (document.hidden) return;
            update();
            timer = setInterval(update, CLOCK_TICK_MS);
        };
        sync();
        document.addEventListener("visibilitychange", sync);
        return () => {
            clearInterval(timer);
            document.removeEventListener("visibilitychange", sync);
        };
    }, [running, nodeId, startedAt, elapsedBefore, engineMs, engineAt]);
    if (clock === null || clock.nodeId !== nodeId) return null;
    return clock.ms;
}

/** 読み始めてから `at` までの時間（止めた時点の時計に使う）。読み始める前は null。 */
export function studyElapsedAt(live: StudyReadingSnapshot, at: number): number | null {
    return nextStudyClock(null, live, at)?.ms ?? null;
}

/** ある局面の最後の読みと、その読みが終わった時刻（読んでいる間は null）。 */
export interface StudyLastLive<T extends StudyReadingSnapshot> {
    live: T;
    endedAt: number | null;
}

/**
 * いま見ている局面の最後の読みを覚える。読みが終わったら終わった時刻を添えて残し、局面を移ったら忘れる。
 */
export function useStudyLastLive<T extends StudyReadingSnapshot>(
    live: T | undefined,
    nodeId: string,
): StudyLastLive<T> | null {
    const [last, setLast] = useState<StudyLastLive<T> | null>(null);
    useEffect(() => {
        if (live && live.startedAt === null) {
            // 続きを読む準備の間（読み始める前）は、前の区切りの読みを残す（そこで止めても時計を出せるよう）。
            setLast((previous) =>
                previous !== null &&
                previous.live.nodeId === live.nodeId &&
                previous.live.startedAt !== null
                    ? previous.endedAt === null
                        ? { ...previous, endedAt: Date.now() }
                        : previous
                    : { live, endedAt: null },
            );
            return;
        }
        if (live) {
            setLast({ live, endedAt: null });
            return;
        }
        setLast((previous) =>
            previous === null || previous.live.nodeId !== nodeId
                ? null
                : previous.endedAt === null
                  ? { ...previous, endedAt: Date.now() }
                  : previous,
        );
    }, [live, nodeId]);
    return last !== null && last.live.nodeId === nodeId ? last : null;
}
