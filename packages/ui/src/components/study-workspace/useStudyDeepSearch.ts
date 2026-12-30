/**
 * 研究ノートの「この局面を深く解析」を、止めても続きから読める探索で行う。
 *
 * 再開できる解析（Web の wasm エンジンの協調停止）が使えるときは、止めるまで 1 回の探索で読み続け、止めても
 * 読みの状態（置換表・深さ）を残し、「続けて読む」でその続きから読む。止めるたびに、そこまでの結果を渡す。
 * 途中の結果は `onProgress` で数秒ごとに渡す。
 * 使えないとき（Desktop のネイティブエンジン、外部 USI エンジン、共有メモリの無いブラウザ）は
 * `start` が false を返すので、呼び出し側が、止めるまで読み続ける 1 回の探索に切り替える。
 */

import type { InteractiveAnalysisState } from "@shogi/app-controller";
import { createAnalysisController, prepareEngine } from "@shogi/app-controller";
import {
    createStudyAnalysisCollector,
    type Player,
    type StudyAnalysisCollector,
    type StudyAnalysisResult,
    type StudyLayerRef,
} from "@shogi/app-core";
import type {
    EngineClient,
    EngineInfoEvent,
    LayerStacksOptions,
    LoadPositionOptions,
} from "@shogi/engine-client";
import { t } from "@shogi/i18n";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { BookRun, StartBookRun } from "../bookRun";
import {
    createStudyLiveThrottle,
    createStudyReadingTracker,
    type StudyReadingStatus,
} from "./studyReadingProgress";

/** エンジンの準備に使う条件。変わったらエンジンを作り直す（読みの続きは無くなる）。 */
interface StudyDeepSetup {
    nnueId: string | null;
    layerStacks?: LayerStacksOptions;
    fvScale?: number;
    /** NNUE を使わないときに、駒得の評価に切り替える。 */
    materialFallback: boolean;
    multiPv: number;
    threads: number;
    /** 置換表の大きさ（MB）。省略するとエンジンの既定のまま。 */
    hashMb?: number;
}

interface StudyDeepRequest {
    /** 解析する局面（保存用の `nodeId`）。 */
    nodeId: string;
    sfen: string;
    moves: string[];
    sideToMove: Player;
    loadOptions?: LoadPositionOptions;
    layer: StudyLayerRef;
    setup: StudyDeepSetup;
}

interface StudyDeepState {
    phase: "idle" | "preparing" | "running" | "paused";
    /** 読んでいる・止めている局面。 */
    nodeId: string | null;
    /** いまの読みの深さ（読んでいる間だけ更新する）。 */
    depth: number | null;
    /** 止めた読みを、同じ局面の続きから読める。 */
    canContinue: boolean;
    /** いまの読みを始めた時刻（`Date.now()`。読んでいる間だけ）。画面の時計の起点に使う。 */
    startedAt: number | null;
    /** 読んでいる途中の候補（`PREVIEW_INTERVAL_MS` ごとに更新する。最初の info ではすぐ出す）。 */
    preview: StudyAnalysisResult | null;
    /** 読みの進み具合（`PREVIEW_INTERVAL_MS` ごとに更新する）。読み始める前は null。 */
    status: StudyReadingStatus | null;
    /** いまの読みの結果に付ける ID（止めたあとに、保存した結果と見分けるのに使う）。 */
    runId: string | null;
}

/**
 * 途中の候補を画面へ写す間隔。読みの情報は 1 秒に何度も届くので、そのたびに写すと候補が
 * 目まぐるしく入れ替わって読めない。
 */
export const PREVIEW_INTERVAL_MS = 500;

/** 途中の結果を `onProgress` へ渡す間隔。読み始めの浅い結果で保存と同期を増やさない。 */
export const PROGRESS_INTERVAL_MS = 3_000;

interface Options {
    startBookRun?: StartBookRun;
    createClient: (() => EngineClient) | null;
    /** エンジンを見分ける値。変わったら、持っている読みを手放す。 */
    clientKey: string | undefined;
    /** この時間（ミリ秒）より長く読んでから止めた結果を「済んだ」として渡す。 */
    completedAfterMs: number;
    onResult: (request: StudyDeepRequest, result: StudyAnalysisResult) => void;
    /** 読んでいる途中の結果。最善手・評価値・深さが前に渡したときから変わったときだけ渡す。 */
    onProgress: (request: StudyDeepRequest, result: StudyAnalysisResult) => void;
    onError: (message: string) => void;
}

const IDLE: StudyDeepState = {
    phase: "idle",
    nodeId: null,
    depth: null,
    canContinue: false,
    startedAt: null,
    preview: null,
    status: null,
    runId: null,
};

interface Session {
    book?: BookRun | null;
    bookCheckpointed?: boolean;
    /** 解析の部品に渡す ID。同じ局面でも、新しく始めるたびに別の ID にする。 */
    key: string;
    request: StudyDeepRequest;
    collector: StudyAnalysisCollector;
    /** いまの区切りの進み具合。区切りごとに作り直す。 */
    tracker: ReturnType<typeof createStudyReadingTracker>;
    /** 途中の候補・進み具合を `PREVIEW_INTERVAL_MS` ごとに画面へ写す。 */
    throttle: ReturnType<typeof createStudyLiveThrottle>;
    /** 最後に届いた深さ。 */
    lastDepth: number | null;
    /** 途中の結果を最後に `onProgress` へ渡すか確かめた時刻。 */
    progressAt: number;
    /** 最後に `onProgress` へ渡した結果の最善手・評価値・深さ（変わったときだけ渡すため）。 */
    progressKey: string | null;
    /**
     * 前の区切りまでに読んだ局面数の通算と、いまの区切りの info の局面数。info の局面数は続きを読む
     * たびに 0 から数え直すので、途中の結果の局面数は足して出す（同じ深さでは局面数の多い結果が残るので、
     * 続きの読みの途中の結果が前の区切りの結果に負けないように）。
     */
    nodesBefore: number;
    segmentNodes: number;
    /** エンジンが知らせた、前の区切りまでの局面数・時間の通算（補正する前の値）。 */
    engineSessionId?: string;
    engineNodesBefore: number;
    engineTimeBefore: number;
    /** 読んだ時間も、局面数と同じく区切りをまたいで通算する。 */
    timeBefore: number;
    segmentTimeMs: number;
    /** 止めるよう頼まれた（止め終わるのを待っている）。 */
    stopping: boolean;
}

/** 途中の結果を渡し直すかを見分ける値（読み切ったか・深さと、候補ごとの深さ・手・評価値）。 */
export const progressKeyOf = (result: StudyAnalysisResult): string =>
    JSON.stringify([
        result.completion,
        result.depth,
        result.candidates.map((candidate) => [
            candidate.depth,
            candidate.pv[0] ?? null,
            candidate.score,
        ]),
    ]);

export function useStudyDeepSearch(options: Options): {
    state: StudyDeepState;
    start: (request: StudyDeepRequest) => Promise<boolean>;
    /** 続きから読み始められたら true。 */
    resume: () => Promise<boolean>;
    stop: () => Promise<void>;
    release: () => Promise<void>;
    isReading: (request: StudyDeepRequest) => boolean;
} {
    const [state, setState] = useState<StudyDeepState>(IDLE);
    const controllerRef = useRef<{
        controller: ReturnType<typeof createAnalysisController>;
        setupKey: string;
    } | null>(null);
    const sessionRef = useRef<Session | null>(null);
    const serialRef = useRef(0);
    /** 再開できる解析が使えないと分かった（以後は呼び出し側の 1 回の探索にする）。 */
    const unsupportedRef = useRef(false);

    const onControllerState = useEffectEvent((controllerState: InteractiveAnalysisState) => {
        const session = sessionRef.current;
        if (controllerState.phase === "error") {
            if (session && !session.bookCheckpointed)
                session.book?.finish("aborted", undefined, {
                    nodes: session.nodesBefore + session.segmentNodes,
                    timeMs: session.timeBefore + session.segmentTimeMs,
                });
            session?.throttle.cancel();
            sessionRef.current = null;
            setState(IDLE);
            options.onError(controllerState.error ?? t("study.analysis.deepSearchError"));
            return;
        }
        // 別の読み（前に止めた読みなど）の知らせは写さない。
        if (!session || controllerState.retained?.nodeId !== session.key) return;
        const nodeId = session.request.nodeId;
        if (controllerState.phase === "running") {
            setState((prev) =>
                prev.phase === "running" && prev.nodeId === nodeId
                    ? prev
                    : {
                          ...prev,
                          phase: "running",
                          nodeId,
                          canContinue: false,
                          startedAt: Date.now(),
                          status: session.tracker.status(session.timeBefore, session.nodesBefore),
                      },
            );
        } else if (controllerState.phase === "paused" || controllerState.phase === "idle") {
            setState((prev) => ({
                ...prev,
                phase: "paused",
                nodeId,
                canContinue: controllerState.canResume,
                startedAt: null,
            }));
        }
    });

    /**
     * いままでの途中の結果（局面数・時間は、止めて続けた分もまたいで通算する）。通算で
     * `completedAfterMs` より長く読んでいれば「済んだ」とする（止めずにタブを閉じても、保存した途中の
     * 結果が「済んだ」になるように）。
     */
    const resultOf = (session: Session): StudyAnalysisResult | null => {
        const readMs = session.timeBefore + session.segmentTimeMs;
        const collected = session.collector.finish(
            readMs >= options.completedAfterMs ? "completed" : "aborted",
        );
        return (
            collected && {
                ...collected,
                nodes: session.nodesBefore + session.segmentNodes,
                timeMs: session.timeBefore + session.segmentTimeMs,
            }
        );
    };

    /** いまの途中の候補と進み具合を画面へ写す。 */
    const writeLive = (session: Session): void => {
        if (sessionRef.current !== session) return;
        const preview = resultOf(session);
        const status = session.tracker.status(session.timeBefore, session.nodesBefore);
        const depth = session.lastDepth;
        setState((prev) =>
            prev.nodeId !== session.request.nodeId
                ? prev
                : {
                      ...prev,
                      depth: depth ?? prev.depth,
                      preview: preview ?? prev.preview,
                      status,
                  },
        );
    };

    const beginReading = (
        request: StudyDeepRequest,
        key: string,
        phase: "preparing" | "running" = "preparing",
    ): Session => {
        sessionRef.current?.throttle.cancel();
        const runId = crypto.randomUUID();
        const session: Session = {
            key,
            request,
            collector: createStudyAnalysisCollector({
                runId,
                sideToMove: request.sideToMove,
                execution: { threads: request.setup.threads, parallelWorkers: 1 },
            }),
            tracker: createStudyReadingTracker(),
            // 最初の値は待たずに写す（読み始めの帯が空のままにならないように）。
            throttle: createStudyLiveThrottle(() => writeLive(session), PREVIEW_INTERVAL_MS),
            lastDepth: null,
            progressAt: Date.now(),
            progressKey: null,
            nodesBefore: 0,
            engineNodesBefore: 0,
            engineTimeBefore: 0,
            segmentNodes: 0,
            timeBefore: 0,
            segmentTimeMs: 0,
            stopping: false,
        };
        sessionRef.current = session;
        setState({
            ...IDLE,
            phase,
            nodeId: request.nodeId,
            runId,
            startedAt: phase === "running" ? Date.now() : null,
        });
        return session;
    };

    const sessionFor = (key: string, engineSessionId: string): Session | null => {
        let session = sessionRef.current;
        if (!session || session.key !== key) return null;
        // 評価関数の変更後は同じ局面を最初から読む。以前の深い結果に新しい浅い探索の局面数を足さない。
        if (session.engineSessionId !== undefined && session.engineSessionId !== engineSessionId) {
            session = beginReading(session.request, key, "running");
        }
        session.engineSessionId = engineSessionId;
        return session;
    };

    const startBook = useEffectEvent(
        (client: EngineClient, key: string, engineSessionId: string) => {
            const session = sessionFor(key, engineSessionId);
            if (!session || session.book !== undefined) return;
            const { layer, nodeId, sideToMove } = session.request;
            session.book = options.startBookRun?.(client, layer, nodeId, sideToMove, null) ?? null;
        },
    );

    const onControllerInfo = useEffectEvent(
        (key: string, engineSessionId: string, info: EngineInfoEvent) => {
            const session = sessionFor(key, engineSessionId);
            if (!session) return;
            session.book?.push(info);
            session.collector.push(info);
            const now = Date.now();
            session.tracker.push(info, now);
            if (info.nodes !== undefined && Number.isFinite(info.nodes)) {
                session.segmentNodes = Math.max(session.segmentNodes, Math.trunc(info.nodes));
            }
            if (info.timeMs !== undefined && Number.isFinite(info.timeMs)) {
                session.segmentTimeMs = Math.max(session.segmentTimeMs, Math.trunc(info.timeMs));
            }
            if (info.depth !== undefined) session.lastDepth = info.depth;
            session.throttle.request(now);
            if (now - session.progressAt >= PROGRESS_INTERVAL_MS) {
                session.progressAt = now;
                const result = resultOf(session);
                const key = result && progressKeyOf(result);
                if (result && key !== session.progressKey) {
                    session.progressKey = key;
                    options.onProgress(session.request, result);
                }
            }
        },
    );

    const onControllerFinished = useEffectEvent(
        (
            key: string,
            finished: {
                bestmove?: string | null;
                sessionId: string;
                reason: string;
                totalNodes: number;
                totalTimeMs: number;
            },
        ) => {
            const session = sessionFor(key, finished.sessionId);
            if (!session) return;
            // 通算で `completedAfterMs` より長く読んでから止めた結果は「済んだ」、それより前に止めた結果は
            // 「途中まで」として保存する。深さの上限・終局で読み終えたときも「済んだ」。
            const completion =
                finished.reason === "paused" && finished.totalTimeMs < options.completedAfterMs
                    ? "aborted"
                    : "completed";
            const result = session.collector.finish(completion);
            // 写し待ちの値は捨て、区切りの終わりの値を写す。この区切りの値は通算に移すので、進み具合は
            // 作り直す（残すと、次の写しで区切りの分を二重に足す）。
            session.throttle.cancel();
            writeLive(session);
            // 区切りの終わりの局面数は、途中に届いた値（補助スレッドの分を含む）より少ないことがある。
            // 少ないまま保存すると、先に保存した途中の結果に負けるので、多いほうを取る。
            // 区切りごとに多いほうを取って足す（エンジンの通算は区切りごとの補正を含まない）。
            const totalNodes =
                session.nodesBefore +
                Math.max(finished.totalNodes - session.engineNodesBefore, session.segmentNodes);
            const totalTimeMs =
                session.timeBefore +
                Math.max(finished.totalTimeMs - session.engineTimeBefore, session.segmentTimeMs);
            session.engineNodesBefore = finished.totalNodes;
            session.book?.finish(
                finished.reason === "paused" ? "aborted" : "completed",
                finished.bestmove ?? undefined,
                { nodes: totalNodes, timeMs: totalTimeMs },
            );
            session.bookCheckpointed = true;
            session.engineTimeBefore = finished.totalTimeMs;
            session.nodesBefore = totalNodes;
            session.segmentNodes = 0;
            session.timeBefore = totalTimeMs;
            session.segmentTimeMs = 0;
            session.tracker = createStudyReadingTracker();
            if (!result) return;
            options.onResult(session.request, {
                ...result,
                nodes: totalNodes,
                timeMs: totalTimeMs,
            });
        },
    );

    const release = async (): Promise<void> => {
        const current = controllerRef.current;
        // 読んでいる途中なら止めて、そこまでの結果を渡してから手放す。
        await current?.controller.pause();
        if (controllerRef.current !== current) return;
        controllerRef.current = null;
        sessionRef.current?.throttle.cancel();
        sessionRef.current = null;
        setState(IDLE);
        await current?.controller.dispose();
    };

    // エンジンを切り替えたら、前のエンジンの読みは手放す（再開できるかも、改めて確かめる）。
    // biome-ignore lint/correctness/useExhaustiveDependencies: clientKey がエンジンの変化を表す
    useEffect(() => {
        unsupportedRef.current = false;
        return () => {
            void release();
        };
    }, [options.clientKey]);

    const controllerFor = (setup: StudyDeepSetup) => {
        const setupKey = JSON.stringify(setup);
        const current = controllerRef.current;
        if (current && current.setupKey === setupKey) return current.controller;
        void current?.controller.dispose();
        const createClient = options.createClient;
        if (!createClient) return null;
        const controller = createAnalysisController({
            createClient,
            onBeforeStart: (client, target, sessionId) =>
                startBook(client, target.nodeId, sessionId),
            prepare: async (client) => {
                await prepareEngine(client, {
                    // Web では既定サイズの置換表を作ってから再確保するのを避ける。
                    init:
                        setup.hashMb !== undefined
                            ? {
                                  threads: setup.threads,
                                  ttSizeMb: setup.hashMb,
                                  multiPv: setup.multiPv,
                              }
                            : { threads: setup.threads },
                    nnue: setup.nnueId
                        ? {
                              nnueId: setup.nnueId,
                              layerStacks: setup.layerStacks,
                              fvScale: setup.fvScale,
                          }
                        : null,
                    materialFallback: setup.materialFallback,
                    multiPv: setup.hashMb === undefined ? setup.multiPv : undefined,
                });
            },
            onState: (controllerState) => {
                if (controllerRef.current?.controller === controller) {
                    onControllerState(controllerState);
                }
            },
            onInfo: (target, sessionId, info) => {
                if (controllerRef.current?.controller === controller) {
                    onControllerInfo(target.nodeId, sessionId, info);
                }
            },
            onFinished: (target, result) => {
                if (controllerRef.current?.controller === controller) {
                    onControllerFinished(target.nodeId, result);
                }
            },
        });
        controllerRef.current = { controller, setupKey };
        return controller;
    };

    // 区切らずに、止めるまで読み続ける（区切ると探索を実行し直すたびに、途中経過を出し始める局面数を
    // 数え直すことになり、深い段の途中経過が届かない）。
    const budget = () => ({ type: "unlimited" }) as const;

    const start = async (request: StudyDeepRequest): Promise<boolean> => {
        if (unsupportedRef.current) return false;
        const controller = controllerFor(request.setup);
        if (!controller) return false;
        const key = `${request.nodeId}#${++serialRef.current}`;
        beginReading(request, key);
        await controller.select({
            nodeId: key,
            sfen: request.sfen,
            moves: request.moves,
            loadOptions: request.loadOptions,
        });
        if (sessionRef.current?.key !== key) return true;
        await controller.start(budget());
        if (controller.getState().phase === "unsupported") {
            unsupportedRef.current = true;
            await release();
            return false;
        }
        return true;
    };

    const resume = async (): Promise<boolean> => {
        const controller = controllerRef.current?.controller;
        // 続きから読めるかは、画面の状態ではなく解析の部品の状態で確かめる。
        if (!controller || !sessionRef.current || !controller.getState().canResume) return false;
        sessionRef.current.bookCheckpointed = false;
        sessionRef.current.stopping = false;
        // 前の区切りの時間・局面数の知らせを、続きの区切りの値と混ぜない。
        sessionRef.current.tracker = createStudyReadingTracker();
        setState((prev) => ({ ...prev, phase: "preparing", canContinue: false }));
        await controller.start(budget());
        return true;
    };

    const stop = async (): Promise<void> => {
        const controller = controllerRef.current?.controller;
        if (!controller) return;
        if (sessionRef.current) sessionRef.current.stopping = true;
        // 準備中に止めたら、準備が終わっても始めない。
        setState((prev) => (prev.phase === "preparing" ? { ...prev, phase: "paused" } : prev));
        await controller.pause();
    };

    /** `request` の読みを続けている（読んでいる最中で、止めるよう頼まれていない）か。 */
    const isReading = (request: StudyDeepRequest): boolean =>
        sessionRef.current?.request === request &&
        !sessionRef.current.stopping &&
        controllerRef.current?.controller.getState().phase === "running";

    return { state, start, resume, stop, release, isReading };
}
