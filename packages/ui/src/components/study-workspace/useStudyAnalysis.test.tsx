import {
    applyStudyOps,
    buildStudyLayerSpec,
    createStudyDocumentFromMoves,
    type NnueMeta,
    STUDY_DEEP_TIME_MS,
    STUDY_MAX_PASSES_PER_SIDE,
    type StudyBookReading,
    type StudyDocument,
    type StudyOp,
    studyLayerId,
    toStudyLayersV2,
} from "@shogi/app-core";
import type {
    AnalysisBudget,
    AnalysisFinished,
    EngineClient,
    EngineEventHandler,
    EngineInfoEvent,
    EngineInitOptions,
    SearchLimits,
} from "@shogi/engine-client";
import { toEngineCommandError } from "@shogi/engine-client";
import { createTranslator, loadCatalog, setActiveTranslator, t } from "@shogi/i18n";
import { installSourceTranslatorForTests } from "@shogi/i18n/testing";
import { act, fireEvent, render, renderHook, waitFor } from "@testing-library/react";
import { type ReactNode, useRef, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UsageTrackingProvider } from "../../providers/UsageContext";
import * as nnueDownload from "../shogi-match/hooks/useMatchNnueDownload";
import type { EngineOption, Message } from "../shogi-match/types";
import { cp, createTestStudy, putScoreOp, TEST_LAYER_SPEC } from "./study-test-support";
import { STUDY_BOOK_ENABLED } from "./studyBookRecording";
import { hiddenStudyPassBranches, visibleStudyTree } from "./studyPassVisibility";
import { buildStudyViewTree } from "./studyView";
import {
    hasStudyLiveStarted,
    isStudyLayerOfSelectedAi,
    type StudyApplyOpsOptions,
    type StudyLiveSearch,
    studyLayerAiName,
    useStudyAnalysis,
} from "./useStudyAnalysis";
import type { StudyFetchLegalMoves } from "./useStudyMoveEditing";

/** 探索のたびに評価値つきの info を 1 回流してから bestmove を返すエンジン。 */
function createEngineOption(
    searchMs = 5,
    onCancel?: () => Promise<void>,
): {
    option: EngineOption;
    searches: () => number;
    clients: () => number;
    /** エンジンの初期化で渡されたスレッド数（作った順）。 */
    initThreads: () => Array<number | undefined>;
} {
    let searches = 0;
    let clients = 0;
    const initThreads: Array<number | undefined> = [];
    const createClient = (): EngineClient => {
        clients++;
        const listeners = new Set<EngineEventHandler>();
        return {
            init: vi.fn(async (options?: { threads?: number }) => {
                initThreads.push(options?.threads);
            }),
            loadPosition: vi.fn().mockResolvedValue(undefined),
            setOption: vi.fn().mockResolvedValue(undefined),
            stop: vi.fn().mockResolvedValue(undefined),
            dispose: vi.fn().mockResolvedValue(undefined),
            subscribe(handler) {
                listeners.add(handler);
                return () => listeners.delete(handler);
            },
            async search() {
                searches++;
                const timer = setTimeout(() => {
                    for (const listener of listeners) {
                        listener({
                            type: "info",
                            depth: 12,
                            scoreCp: 80,
                            multipv: 1,
                            pv: ["7g7f"],
                        });
                    }
                    for (const listener of listeners) listener({ type: "bestmove", move: "7g7f" });
                }, searchMs);
                return {
                    async cancel() {
                        clearTimeout(timer);
                        return onCancel?.();
                    },
                };
            },
        };
    };
    return {
        option: { id: "wasm", label: "内蔵エンジン", createClient, kind: "internal" },
        searches: () => searches,
        clients: () => clients,
        initThreads: () => initThreads,
    };
}

/** はじめの `count` 回の探索は、評価値を 1 つも流さずに `move` を返すエンジン。 */
function withoutScore(option: EngineOption, move: string, count: number): EngineOption {
    let left = count;
    return {
        ...option,
        createClient: () => {
            const client = option.createClient();
            return {
                ...client,
                subscribe: (handler) => {
                    let silent = false;
                    return client.subscribe((event) => {
                        if (event.type === "info") {
                            silent = left > 0;
                            if (silent) {
                                left--;
                                handler({ type: "info", depth: 1, nodes: 10 });
                                return;
                            }
                        }
                        handler(event.type === "bestmove" && silent ? { ...event, move } : event);
                    });
                },
            };
        },
    };
}

/** 続きから読めず、`emit` で流した info だけを返し、止められるまで bestmove を返さないエンジン。 */
function createManualEngineOption(): {
    option: EngineOption;
    emit: (info: Omit<EngineInfoEvent, "type">) => void;
    /** 探索ごとに渡された条件。 */
    limits: () => Array<SearchLimits | undefined>;
    searches: () => number;
} {
    const listeners = new Set<EngineEventHandler>();
    const limits: Array<SearchLimits | undefined> = [];
    const createClient = (): EngineClient => ({
        init: vi.fn().mockResolvedValue(undefined),
        getBookEngineInfo: async () => ({
            sha256: "a".repeat(64),
            defaults: {
                Threads: "1",
                MultiPV: "1",
                USI_Hash: "64",
                DrawValueBlack: "0",
                DrawValueWhite: "0",
            },
        }),
        loadPosition: vi.fn().mockResolvedValue(undefined),
        setOption: vi.fn().mockResolvedValue(undefined),
        stop: vi.fn().mockResolvedValue(undefined),
        dispose: vi.fn().mockResolvedValue(undefined),
        subscribe(handler) {
            listeners.add(handler);
            return () => listeners.delete(handler);
        },
        async search(params) {
            limits.push(params.limits);
            return { async cancel() {} };
        },
    });
    return {
        option: { id: "wasm", label: "内蔵エンジン", createClient, kind: "internal" },
        emit: (info) => {
            for (const listener of listeners) listener({ type: "info", ...info });
        },
        limits: () => limits,
        searches: () => limits.length,
    };
}

/**
 * 止めても続きから読める探索（`analysis`）を持つエンジン。読み始める・続けるたびに 5 ずつ深く読んだ
 * info を 1 回流す。読みは止められるまで続く（`stopAfter` で、読んだ時間を決めて止めたことにできる）。
 */
function createResumableEngineOption(
    /** 渡すと、読みを止めるのをこの Promise が解決するまで遅らせる。 */
    holdPause?: Promise<void>,
): {
    option: EngineOption;
    starts: () => number;
    resumes: () => number;
    searches: () => number;
    /** 読み始める・続けるときに渡された上限。 */
    budgets: () => AnalysisBudget[];
    /** いまの読みを、この区切りで `elapsedMs` 読んでから止めたことにする。 */
    stopAfter: (elapsedMs: number) => void;
    /** いまの読みの info を流す（同じ深さで最善手が入れ替わる、など）。 */
    emitInfo: (info: Omit<EngineInfoEvent, "type">) => void;
    /** いまの読みを、エンジンが落ちたことにして終える。 */
    crashRun: (message: string) => void;
    /** 作ったエンジンの数。 */
    clients: () => number;
    /** 初期化時の設定（作った順）。 */
    initOptions: () => EngineInitOptions[];
    /** 読み始めたエンジンを初期化したときのスレッド数（読み始めた順）。 */
    startThreads: () => Array<number | undefined>;
    /** エンジンに渡した設定（名前と値）。 */
    optionCalls: () => Array<[string, unknown]>;
} {
    const initOptions: EngineInitOptions[] = [];
    const startThreads: Array<number | undefined> = [];
    const optionCalls: Array<[string, unknown]> = [];
    let starts = 0;
    let resumes = 0;
    let searches = 0;
    let clients = 0;
    const budgets: AnalysisBudget[] = [];
    let crash: ((cause: Error) => void) | null = null;
    let depth = 0;
    let totalTimeMs = 0;
    let emit: ((info: EngineInfoEvent) => void) | null = null;
    let end: ((reason: AnalysisFinished["reason"], elapsedMs: number) => AnalysisFinished) | null =
        null;
    const run = (sessionId: string, onInfo: (info: EngineInfoEvent) => void) => {
        depth += 5;
        emit = onInfo;
        onInfo({ type: "info", depth, scoreCp: 100 + depth, multipv: 1, pv: ["8c8d"] });
        let resolve: (finished: AnalysisFinished) => void = () => {};
        const finished = new Promise<AnalysisFinished>((done, fail) => {
            resolve = done;
            crash = fail;
        });
        let result: AnalysisFinished | null = null;
        end = (reason, elapsedMs) => {
            if (result) return result;
            totalTimeMs += elapsedMs;
            result = {
                sessionId,
                runId: 1,
                reason,
                resumable: true,
                completedDepth: depth,
                nodes: 1000,
                timeMs: elapsedMs,
                totalNodes: depth * 1000,
                totalTimeMs,
                workerDepths: [],
            };
            resolve(result);
            return result;
        };
        return {
            sessionId,
            runId: 1,
            finished,
            pause: async () => {
                await holdPause;
                return (end as NonNullable<typeof end>)("paused", 10_000);
            },
        };
    };
    const createClient = (): EngineClient => {
        clients++;
        let threads: number | undefined;
        return {
            getBookEngineInfo: async () => ({
                sha256: "1".repeat(64),
                defaults: {
                    Threads: "1",
                    USI_Hash: "64",
                    DrawValueBlack: "-2",
                    DrawValueWhite: "-2",
                },
            }),
            init: vi.fn(async (options?: EngineInitOptions) => {
                threads = options?.threads;
                initOptions.push(options ?? {});
            }),
            loadPosition: vi.fn().mockResolvedValue(undefined),
            setOption: vi.fn(async (name: string, value: unknown) => {
                optionCalls.push([name, value]);
            }),
            stop: vi.fn().mockResolvedValue(undefined),
            dispose: vi.fn().mockResolvedValue(undefined),
            subscribe: () => () => {},
            async search() {
                searches++;
                return { async cancel() {} };
            },
            analysis: {
                available: () => true,
                async start(sessionId, budget, onInfo) {
                    starts++;
                    startThreads.push(threads);
                    budgets.push(budget);
                    depth = 0;
                    totalTimeMs = 0;
                    return run(sessionId, onInfo);
                },
                async resume(sessionId, budget, onInfo) {
                    resumes++;
                    budgets.push(budget);
                    return run(sessionId, onInfo);
                },
                release: vi.fn().mockResolvedValue(undefined),
            },
        };
    };
    return {
        option: { id: "wasm", label: "内蔵エンジン", createClient, kind: "internal" },
        starts: () => starts,
        resumes: () => resumes,
        searches: () => searches,
        budgets: () => budgets,
        stopAfter: (elapsedMs) => {
            end?.("paused", elapsedMs);
        },
        emitInfo: (info) => emit?.({ type: "info", ...info }),
        crashRun: (message) => crash?.(new Error(message)),
        clients: () => clients,
        initOptions: () => initOptions,
        startThreads: () => startThreads,
        optionCalls: () => optionCalls,
    };
}

/** ページの代わりに、操作を文書へ適用しながらフックを動かす。 */
function useHarness(
    initialDoc: StudyDocument,
    engineOptions: EngineOption[],
    options: {
        passEnabled?: boolean;
        saveBookReading?: (reading: StudyBookReading, runId: string) => Promise<void>;
        manifestUrl?: string;
        onConvertLayers?: (ai: string | null) => Promise<StudyDocument | null>;
        rejectAnalysis?: boolean;
        /** この局面の解析結果だけ保存できなかったことにする。 */
        rejectAnalysisOf?: string;
        /** 渡すと、`rejectAnalysisOf` の保存の失敗をこの Promise が解決するまで遅らせる。 */
        rejectAfter?: Promise<void>;
        onOps?: (ops: StudyOp[], applyOptions?: StudyApplyOpsOptions) => void;
        locked?: boolean;
        fetchLegalMoves?: StudyFetchLegalMoves;
        onMessage?: (message: { text: string } | null) => void;
    } = {},
) {
    const [doc, setDoc] = useState(initialDoc);
    const [ops, setOps] = useState<StudyOp[]>([]);
    const [flushCount, setFlushCount] = useState(0);
    const messageRef = useRef<Message | null>(null);
    const { tree } = buildStudyViewTree(doc, null);
    const { controller } = useStudyAnalysis({
        doc,
        tree: visibleStudyTree(
            tree,
            hiddenStudyPassBranches(doc.tree, options.passEnabled ?? true).ancestors,
        ),
        engineOptions,
        manifestUrl: options.manifestUrl ?? "",
        engine: { kind: "wasm", name: "rshogi", version: "0.8.1", appVersion: "1.2.3" },
        onApplyOps: (next, applyOptions) => {
            options.onOps?.(next, applyOptions);
            // 解析結果が保存できなかった（上限を超えた）場合の模擬。
            if (options.rejectAnalysis && next.some((op) => op.type === "putAnalysis")) {
                return Promise.resolve(false);
            }
            if (
                next.some(
                    (op) => op.type === "putAnalysis" && op.nodeId === options.rejectAnalysisOf,
                )
            ) {
                return (options.rejectAfter ?? Promise.resolve()).then(() => false);
            }
            setOps((previous) => [...previous, ...next]);
            setDoc((previous) => applyStudyOps(previous, next));
            return undefined;
        },
        onConvertLayers: options.onConvertLayers,
        onFlush: () => setFlushCount((count) => count + 1),
        setMessage: (next) => {
            messageRef.current = typeof next === "function" ? next(messageRef.current) : next;
            options.onMessage?.(messageRef.current);
        },
        locked: options.locked,
        fetchLegalMoves: options.fetchLegalMoves,
        saveBookReading: options.saveBookReading,
    });
    return { controller, doc, ops, flushCount, setDoc, messageRef };
}

function useDownloadHarness(doc: StudyDocument, options: EngineOption[]) {
    const [message, setMessage] = useState<Message | null>(null);
    const { controller, download } = useStudyAnalysis({
        doc,
        tree: buildStudyViewTree(doc, null).tree,
        engineOptions: options,
        manifestUrl: "",
        engine: { kind: "wasm", name: "rshogi", version: "0.8.1", appVersion: "1.2.3" },
        onApplyOps: () => undefined,
        onFlush: () => {},
        setMessage,
    });
    return { controller, download, message };
}

function EngineSwitchWorkspace({
    doc,
    options,
    onMessage,
}: {
    doc: StudyDocument;
    options: EngineOption[];
    onMessage: (message: { text: string } | null) => void;
}) {
    const { controller } = useHarness(doc, options, { onMessage });
    return (
        <>
            <button type="button" onClick={() => void controller.startDeep(doc.tree.rootId)}>
                読む
            </button>
            <button
                type="button"
                onClick={() =>
                    void controller.startFull({ draft: { ...controller.form, engineId: "ext" } })
                }
            >
                解析する
            </button>
        </>
    );
}

describe("useStudyAnalysis", () => {
    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });
    beforeEach(() => {
        localStorage.clear();
        // NNUE を使わない AI（駒得）で解析する（ダウンロードの確認を挟まない）。
        localStorage.setItem(
            "shogi:analysisNnueSelection",
            JSON.stringify({ presetKey: null, nnueId: null }),
        );
        localStorage.setItem(
            "shogi-analysis-settings",
            JSON.stringify({
                parallelWorkers: 2,
                batchAnalysisTimeMs: 500,
                batchAnalysisDepth: 15,
                multiPv: 1,
            }),
        );
    });

    it("旧形式の表示名は nnueName が数値ならラベルから読む", () => {
        const { layers } = createTestStudy([]).doc;
        const display = JSON.parse('{"label":"駒得・1 秒","nnueName":42}');
        const layer = { ...layers[0], display };
        expect(studyLayerAiName(layer)).toBe("駒得");
        expect(toStudyLayersV2([layer])[0].display.label).toBe("駒得");
    });

    describe("駒得の内蔵 AI の名前は表示言語で出す", () => {
        const materialSpec = (kind: "wasm" | "external") =>
            buildStudyLayerSpec({
                engine: { kind, name: "rshogi", version: "0.8.1" },
                appVersion: "0.0.0",
                nnue: null,
                limits: { timeMs: 1000, depth: null },
                multiPv: 1,
            });
        const layerOf = (spec: ReturnType<typeof materialSpec>, label: string) => ({
            spec,
            display: { label },
        });

        afterEach(() => installSourceTranslatorForTests());

        it.each([
            ["ja", "簡易AI"],
            ["en", "Simple AI"],
            ["zh-CN", "简易AI"],
            ["zh-TW", "簡易 AI"],
        ] as const)("%s: 保存名を変えず、解析と対局の表示名をそろえる", async (locale, name) => {
            setActiveTranslator(createTranslator(locale, await loadCatalog(locale)));
            const legacy = layerOf(materialSpec("wasm"), "簡易AI（駒得）・1 秒");
            expect(studyLayerAiName(legacy)).toBe(name);
            expect(
                studyLayerAiName(toStudyLayersV2([{ ...legacy, id: "x", results: {} }])[0]),
            ).toBe(name);
            expect(t("match.setup.lightweightAiOption")).toBe(name);
            expect(t("match.batchAnalysis.lightweightAiOption")).toBe(name);
            expect(legacy.display.label).toBe("簡易AI（駒得）・1 秒");
        });

        it("外部エンジンと NNUE の AI は保存した名前のまま", async () => {
            setActiveTranslator(createTranslator("en", await loadCatalog("en")));
            expect(studyLayerAiName(layerOf(materialSpec("external"), "MyEngine"))).toBe(
                "MyEngine",
            );
            expect(studyLayerAiName({ spec: TEST_LAYER_SPEC, display: { label: "RAMU" } })).toBe(
                "RAMU",
            );
        });
    });

    it("変換後に層が増減しても最新の層数で解析開始を判定する", async () => {
        const { doc } = createTestStudy([]);
        const full = {
            ...doc,
            layers: Array.from({ length: 8 }, (_, i) => {
                const legacy = {
                    ...TEST_LAYER_SPEC,
                    evaluation: { ...TEST_LAYER_SPEC.evaluation, fvScale: i + 1 },
                };
                return {
                    display: doc.layers[0].display,
                    results: {},
                    spec: legacy,
                    id: studyLayerId(legacy),
                };
            }),
        };
        const converted = { ...full, layers: toStudyLayersV2(full.layers.slice(1)) };
        const onConvertLayers = vi.fn(async () => converted);
        const engine = createEngineOption();
        const onMessage = vi.fn();
        const { result } = renderHook(() =>
            useHarness({ ...full, layers: toStudyLayersV2(full.layers) }, [engine.option], {
                onConvertLayers,
                onMessage,
            }),
        );
        await act(() => result.current.controller.startDeep(doc.tree.rootId));
        expect(onMessage).toHaveBeenCalledWith(
            expect.objectContaining({ text: expect.stringContaining("8 種類まで") }),
        );
        await act(() => result.current.setDoc(full));
        await act(() => result.current.controller.startDeep(doc.tree.rootId));
        expect(engine.searches()).toBeGreaterThan(0);
    });

    it("開いたときの変換が失敗したら次の解析開始で再試行する", async () => {
        const { doc } = createTestStudy([]);
        const onConvertLayers = vi
            .fn()
            .mockRejectedValueOnce(new Error("offline"))
            .mockResolvedValue(doc);
        const engine = createEngineOption();
        const { result } = renderHook(() => useHarness(doc, [engine.option], { onConvertLayers }));
        await act(() => result.current.controller.startDeep(doc.tree.rootId));
        expect(onConvertLayers).toHaveBeenCalledTimes(2);
        expect(engine.searches()).toBeGreaterThan(0);
    });

    it("内蔵エンジンのパス上限を超えた枝は件数にもジョブにも含めない", async () => {
        const { doc, ids } = createTestStudy();
        const legalPasses = 2 * STUDY_MAX_PASSES_PER_SIDE;
        const branched = applyStudyOps(doc, [
            {
                type: "addMoves",
                parentId: ids[0],
                moves: [...Array(legalPasses + 1).fill("pass"), "3c3d"],
            },
        ]);
        const engine = createEngineOption();
        const { result } = renderHook(() => useHarness(branched, [engine.option]));
        const expected = ids.length + legalPasses;
        expect(result.current.controller.fullTargetCount).toBe(expected);
        await act(async () => {
            await result.current.controller.startFull();
        });
        await waitFor(() => expect(result.current.flushCount).toBe(1));
        expect(engine.searches()).toBe(expected);
        expect(result.current.controller.fullTargetCount).toBe(0);
    });

    it("評価関数を解決できなければ確認画面の設定を保存しない", async () => {
        const { doc } = createTestStudy();
        const engine = createEngineOption();
        const options = [engine.option, { ...engine.option, id: "other" }];
        const { result } = renderHook(() => useHarness(doc, options));
        const { form } = result.current.controller;
        await act(async () => {
            await result.current.controller.startFull({
                draft: {
                    engineId: "other",
                    nnueSelection: { presetKey: null, nnueId: "missing" },
                    nnueChosen: true,
                    settings: { ...form.settings, batchAnalysisTimeMs: 3000 },
                },
            });
        });
        expect(engine.searches()).toBe(0);
        expect(result.current.controller.form).toMatchObject({
            settings: form.settings,
            nnueSelection: form.nnueSelection,
            engineId: form.engineId,
        });
    });

    it("全体の解析の準備中に保存した候補手数を確定後も残す", async () => {
        const { doc } = createTestStudy();
        const engine = createEngineOption();
        const { result } = renderHook(() => useHarness(doc, [engine.option]));
        const { form } = result.current.controller;
        let started: Promise<void>;
        act(() => {
            started = result.current.controller.startFull({
                draft: {
                    ...form,
                    settings: { ...form.settings, batchAnalysisTimeMs: 3000 },
                },
            });
        });
        expect(result.current.controller.isPreparingFull).toBe(true);
        act(() =>
            result.current.controller.form.onSettingsChange({ ...form.settings, deepMultiPv: 5 }),
        );
        await act(async () => {
            await started;
        });
        expect(result.current.controller.form.settings).toMatchObject({
            deepMultiPv: 5,
            batchAnalysisTimeMs: 3000,
        });
        await waitFor(() => expect(result.current.flushCount).toBe(1));
    });

    it.each([
        ["選び直さずに始めたら、自動で決めた選択の印を残す", false, true],
        ["選び直して始めたら、利用者の選択として保存する", true, undefined],
    ])("全体の解析の AI は、%s", async (_, nnueChosen, auto) => {
        localStorage.setItem(
            "shogi:analysisNnueSelection",
            JSON.stringify({ presetKey: null, nnueId: null, auto: true }),
        );
        const { doc } = createTestStudy();
        const engine = createEngineOption();
        const { result } = renderHook(() => useHarness(doc, [engine.option]));
        const { form } = result.current.controller;
        await act(async () => {
            await result.current.controller.startFull({ draft: { ...form, nnueChosen } });
        });
        await waitFor(() => expect(result.current.doc.layers).toHaveLength(1));
        const stored = JSON.parse(localStorage.getItem("shogi:analysisNnueSelection") ?? "null");
        expect(stored.auto).toBe(auto);
    });

    it("準備後に対象局面が残っていなければ確認画面の設定を保存しない", async () => {
        const { doc } = createTestStudy();
        const engine = createEngineOption();
        const { result } = renderHook(() => useHarness(doc, [engine.option]));
        const { form } = result.current.controller;
        const draft = { ...form, settings: { ...form.settings, batchAnalysisTimeMs: 3000 } };
        await act(async () => {
            await result.current.controller.startFull({ draft });
        });
        await waitFor(() => expect(result.current.flushCount).toBe(1));
        expect(result.current.controller.form.settings.batchAnalysisTimeMs).toBe(3000);
        expect(Object.values(result.current.doc.layers[0].results)[0].request?.timeMs).toBe(3000);
        await act(async () => {
            await result.current.controller.startFull({
                draft: { ...draft, settings: form.settings },
            });
        });
        expect(result.current.controller.form.settings.batchAnalysisTimeMs).toBe(3000);
        expect(result.current.flushCount).toBe(1);
    });

    it.each([false, true])(
        "パス表示 %s で全体解析の件数と保存先が一致する",
        async (passEnabled) => {
            const { doc, ids } = createTestStudy();
            const branched = applyStudyOps(doc, [
                { type: "addMoves", parentId: ids[0], moves: ["pass", "3c3d"] },
            ]);
            const engine = createEngineOption();
            const { result } = renderHook(() =>
                useHarness(branched, [engine.option], { passEnabled }),
            );
            const targets = passEnabled ? Object.keys(branched.tree.nodes) : ids;
            expect(result.current.controller.fullTargetCount).toBe(targets.length);
            await act(async () => {
                await result.current.controller.startFull();
            });
            await waitFor(() => expect(result.current.controller.fullTargetCount).toBe(0));
            expect(
                new Set(
                    result.current.ops
                        .filter((op) => op.type === "putAnalysis")
                        .map((op) => op.nodeId),
                ),
            ).toEqual(new Set(targets));
        },
    );

    it("エンジンが失敗したときは、内部の言葉を出さずに読み込み直しを促す", async () => {
        const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
        const { doc } = createTestStudy();
        const engine = createEngineOption();
        const failing: EngineOption = {
            ...engine.option,
            createClient: () => ({
                ...engine.option.createClient(),
                init: vi.fn().mockRejectedValue(new Error("worker replaced")),
            }),
        };
        const onMessage = vi.fn();
        const { result } = renderHook(() => useHarness(doc, [failing], { onMessage }));

        await act(async () => {
            await result.current.controller.startFull();
        });
        await waitFor(() =>
            expect(onMessage).toHaveBeenCalledWith({
                text: "解析に失敗した局面があります。ページを読み込み直してから、もう一度お試しください。",
                type: "error",
            }),
        );
        consoleError.mockRestore();
    });

    it("「解析の設定」の要点は、評価関数の名前と、研究ノートのスレッド数", () => {
        const { doc } = createTestStudy();
        const { result } = renderHook(() => useHarness(doc, [createEngineOption().option]));
        expect(result.current.controller.settingsSummary.aiName).toBe("簡易AI");
        // 対局画面の全体の解析のスレッド数ではなく、研究ノートのスレッド数を出す。
        act(() =>
            result.current.controller.form.onSettingsChange({
                ...result.current.controller.form.settings,
                studyThreads: 3,
                batchAnalysisThreads: 1,
            }),
        );
        expect(result.current.controller.settingsSummary.threads).toBe(3);
    });

    it("全体を解析すると、レイヤーを作り、全局面（開始局面を含む）の結果が操作として流れる", async () => {
        const { doc, ids } = createTestStudy();
        const engine = createEngineOption();
        const { result } = renderHook(() => useHarness(doc, [engine.option]));

        await act(async () => {
            await result.current.controller.startFull();
        });
        await waitFor(() => expect(result.current.flushCount).toBe(1));

        const layer = result.current.doc.layers[0];
        expect(layer.display.label).toBe("簡易AI（駒得）");
        expect(layer.results[ids[0]].request).toEqual({
            kind: "wasm",
            build: "0.8.1",
            timeMs: 500,
            mode: "full",
        });
        expect(layer.spec.engine).toEqual({ kind: "builtin" });
        expect(Object.keys(layer.results).sort()).toEqual([...ids].sort());
        // 解析した局面の手番で、評価値が先手視点に直っている（1 手目のあとは後手番）。
        expect(layer.results[ids[0]].candidates[0].score).toEqual({ kind: "cp", value: 80 });
        expect(layer.results[ids[1]].candidates[0].score).toEqual({ kind: "cp", value: -80 });
        expect(result.current.ops.filter((op) => op.type === "putAnalysis")).toHaveLength(5);
        expect(result.current.controller.mode).toBeNull();
        expect(engine.searches()).toBe(5);

        // もう一度押しても、解析済みの局面は解析し直さない。
        await act(async () => {
            await result.current.controller.startFull();
        });
        expect(engine.searches()).toBe(5);
    });

    it("玉の無い側がある局面（詰将棋）は、全体も 1 局面も解析を始めずに理由を知らせる", async () => {
        const doc = createStudyDocumentFromMoves({
            id: "22222222-2222-4222-8222-222222222222",
            title: "詰将棋",
            origin: { kind: "paste", ref: null },
            startSfen: "4k4/9/4P4/9/9/9/9/9/9 b G 1",
            moves: ["G*5b"],
        });
        const engine = createEngineOption();
        const onMessage = vi.fn();
        const { result } = renderHook(() => useHarness(doc, [engine.option], { onMessage }));
        await act(async () => {
            await result.current.controller.startFull();
        });
        await act(async () => {
            await result.current.controller.startDeep(doc.tree.rootId);
        });
        expect(engine.searches()).toBe(0);
        expect(onMessage).toHaveBeenCalledWith({
            text: "玉の無い局面は解析できません。",
            type: "warning",
        });
    });

    it("全体の解析は、設定したスレッド数を局面に分け、並べられない分は 1 局面のスレッドに回す", async () => {
        vi.stubGlobal("navigator", { ...navigator, hardwareConcurrency: 12 });
        localStorage.setItem(
            "shogi-analysis-settings",
            JSON.stringify({ batchAnalysisTimeMs: 500, studyThreads: 12 }),
        );
        const { doc } = createTestStudy();
        const engine = createEngineOption();
        const { result } = renderHook(() => useHarness(doc, [engine.option]));

        await act(async () => {
            await result.current.controller.startFull();
        });
        await waitFor(() => expect(result.current.flushCount).toBe(1));
        // 12 スレッドを、Web で並べられる 4 局面に 3 スレッドずつ分ける。
        expect(engine.initThreads()).toEqual([3, 3, 3, 3]);
        const layer = result.current.doc.layers[0];
        expect(Object.values(layer.results)[0].execution).toEqual({
            threads: 3,
            hashMb: null,
            parallelWorkers: 4,
        });
    });

    it("続きから読めないエンジンでも、深く解析は 1 つのエンジンに 設定したスレッド数を当てる", async () => {
        vi.stubGlobal("navigator", { ...navigator, hardwareConcurrency: 6 });
        localStorage.setItem(
            "shogi-analysis-settings",
            JSON.stringify({ batchAnalysisTimeMs: 500, studyThreads: 0 }),
        );
        const { doc, ids } = createTestStudy();
        const engine = createEngineOption();
        const { result } = renderHook(() => useHarness(doc, [engine.option]));

        await act(async () => {
            await result.current.controller.startDeep(ids[2]);
        });
        await waitFor(() => expect(result.current.flushCount).toBe(1));
        // 1 つ目は続きから読めるかを確かめるためのエンジン、2 つ目が 1 回だけの読みのエンジン。
        // 自動は端末の半分（6 の半分で 3）。
        expect(engine.initThreads()).toEqual([3, 3]);
        expect(engine.searches()).toBe(1);
    });

    it("続きから読めない読みを新しい設定で始める前に、古い設定の結果を保存する", async () => {
        const { doc, ids } = createTestStudy();
        const engine = createManualEngineOption();
        const { result } = renderHook(() => useHarness(doc, [engine.option]));
        await act(() => result.current.controller.startDeep(ids[2]));
        await waitFor(() => expect(engine.searches()).toBe(1));
        act(() => engine.emit({ depth: 9, scoreCp: 80, pv: ["7g7f"] }));
        const { form } = result.current.controller;
        const deepMultiPv = form.settings.deepMultiPv === 1 ? 2 : 1;
        act(() => form.onSettingsChange({ ...form.settings, deepMultiPv }));
        await act(() => result.current.controller.startDeep(ids[2]));
        await waitFor(() => expect(engine.searches()).toBe(2));
        expect(result.current.doc.layers[0].spec.version).toBe(2);
        expect(result.current.doc.layers[0].results[ids[2]]).toMatchObject({
            depth: 9,
            completion: "aborted",
        });
        expect(result.current.controller.live?.layer?.runtime?.multiPv).toBe(deepMultiPv);
    });

    it("続きから読めないエンジンでは、深さだけの info でも読み始めたことにし、深さの無い info では深さを残す", async () => {
        const { doc, ids } = createTestStudy();
        const listeners = new Set<EngineEventHandler>();
        const emit = (event: Omit<EngineInfoEvent, "type">): void => {
            for (const listener of listeners) listener({ type: "info", ...event });
        };
        const option: EngineOption = {
            id: "wasm",
            label: "内蔵エンジン",
            kind: "internal",
            createClient: (): EngineClient => ({
                init: vi.fn().mockResolvedValue(undefined),
                loadPosition: vi.fn().mockResolvedValue(undefined),
                setOption: vi.fn().mockResolvedValue(undefined),
                stop: vi.fn().mockResolvedValue(undefined),
                dispose: vi.fn().mockResolvedValue(undefined),
                subscribe(handler) {
                    listeners.add(handler);
                    return () => listeners.delete(handler);
                },
                search: vi.fn().mockResolvedValue({ cancel: async () => {} }),
            }),
        };
        const { result } = renderHook(() => useHarness(doc, [option]));
        await act(async () => {
            await result.current.controller.startDeep(ids[2]);
        });
        await waitFor(() => expect(result.current.controller.live?.nodeId).toBe(ids[2]));
        const live = () => result.current.controller.live as StudyLiveSearch;
        expect(hasStudyLiveStarted(live())).toBe(false);
        // ログの行（info string）では読み始めたことにしない。
        act(() => emit({}));
        expect(hasStudyLiveStarted(live())).toBe(false);
        // 評価値を添えない、深さだけの行でも読み始めたことにする。
        act(() => emit({ depth: 3 }));
        await waitFor(() => expect(live().depth).toBe(3));
        expect(hasStudyLiveStarted(live())).toBe(true);
        act(() => emit({ depth: 12, scoreCp: 80, multipv: 1, pv: ["7g7f"] }));
        await waitFor(() => expect(result.current.controller.live?.depth).toBe(12));
        act(() => emit({ scoreCp: 90, multipv: 1, pv: ["7g7f"] }));
        expect(result.current.controller.live?.depth).toBe(12);
    });

    it("続きから読めないエンジンでは、止めるまで読み続け、途中の候補を出して数秒ごとに残す", async () => {
        const { doc, ids } = createTestStudy();
        const engine = createManualEngineOption();
        const saves: Array<StudyApplyOpsOptions | undefined> = [];
        let now = 1_000_000;
        const clock = vi.spyOn(Date, "now").mockImplementation(() => now);
        try {
            const { result } = renderHook(() =>
                useHarness(doc, [engine.option], {
                    onOps: (ops, applyOptions) => {
                        if (ops.some((op) => op.type === "putAnalysis")) saves.push(applyOptions);
                    },
                }),
            );
            await act(async () => {
                await result.current.controller.startDeep(ids[2]);
            });
            await waitFor(() => expect(engine.limits()).toHaveLength(1));
            const limits = engine.limits()[0];
            expect(limits?.maxDepth).toBe(64);
            expect(limits?.movetimeMs).toBeGreaterThanOrEqual(60 * 60 * 1000);
            const live = () => result.current.controller.live as StudyLiveSearch;
            const saved = () => result.current.doc.layers[0]?.results[ids[2]];

            // 最初の候補は待たずに出す。保存は 3 秒たつまで待つ。
            act(() => engine.emit({ depth: 5, scoreCp: 40, multipv: 1, pv: ["7g7f"] }));
            await waitFor(() => expect(live().preview?.candidates[0].pv).toEqual(["7g7f"]));
            expect(saved()).toBeUndefined();

            now += 3_000;
            act(() => engine.emit({ depth: 8, scoreCp: 60, multipv: 1, pv: ["2g2f"] }));
            await waitFor(() => expect(saved()?.depth).toBe(8));
            expect(saved()?.completion).toBe("aborted");
            expect(saves).toEqual([{ syncDelayMs: 30_000 }]);
            // 区切りの時間を過ぎても読み終えない。止めた結果は、区切りまで読んだので「済んだ」になる。
            now += STUDY_DEEP_TIME_MS;
            act(() =>
                engine.emit({ depth: 14, scoreCp: 90, multipv: 1, pv: ["2g2f"], timeMs: 33_000 }),
            );
            await waitFor(() => expect(saved()?.depth).toBe(14));
            // 止める前の途中の結果も、エンジンが知らせた時間が区切りを過ぎていれば「済んだ」になる。
            expect(saved()?.completion).toBe("completed");
            expect(result.current.controller.mode).toBe("deep");
            await act(async () => {
                await result.current.controller.cancel();
            });
            expect(saved()?.completion).toBe("completed");
            expect(result.current.controller.mode).toBeNull();
            expect(engine.searches()).toBe(1);
        } finally {
            clock.mockRestore();
        }
    });

    it("続きから読めないエンジンで、区切りの時間より前に止めた読みは「途中まで」として残る", async () => {
        const { doc, ids } = createTestStudy();
        const engine = createManualEngineOption();
        let now = 1_000_000;
        const clock = vi.spyOn(Date, "now").mockImplementation(() => now);
        try {
            const { result } = renderHook(() => useHarness(doc, [engine.option]));
            await act(async () => {
                await result.current.controller.startDeep(ids[2]);
            });
            await waitFor(() => expect(engine.limits()).toHaveLength(1));
            now += 5_000;
            act(() =>
                engine.emit({ depth: 9, scoreCp: 50, multipv: 1, pv: ["7g7f"], timeMs: 5_000 }),
            );
            await act(async () => {
                await result.current.controller.cancel();
            });
            await waitFor(() =>
                expect(result.current.doc.layers[0]?.results[ids[2]]?.depth).toBe(9),
            );
            expect(result.current.doc.layers[0].results[ids[2]].completion).toBe("aborted");
        } finally {
            clock.mockRestore();
        }
    });

    it("続きから読めないエンジンで、最後の info より後に区切りの時間を過ぎてから止めた読みは「済んだ」になる", async () => {
        const { doc, ids } = createTestStudy();
        const engine = createManualEngineOption();
        let now = 1_000_000;
        const clock = vi.spyOn(Date, "now").mockImplementation(() => now);
        try {
            const { result } = renderHook(() => useHarness(doc, [engine.option]));
            await act(async () => {
                await result.current.controller.startDeep(ids[2]);
            });
            await waitFor(() => expect(engine.limits()).toHaveLength(1));
            // エンジンの用意にかかった時間は、読んだ時間に数えない。
            now += 40_000;
            act(() =>
                engine.emit({ depth: 9, scoreCp: 50, multipv: 1, pv: ["7g7f"], timeMs: 1_000 }),
            );
            now += 20_000;
            act(() =>
                engine.emit({ depth: 20, scoreCp: 60, multipv: 1, pv: ["7g7f"], timeMs: 20_000 }),
            );
            // 次の深さを読んでいる途中で、届き始めてから 30 秒を過ぎた。
            now += 15_000;
            await act(async () => {
                await result.current.controller.cancel();
            });
            await waitFor(() =>
                expect(result.current.doc.layers[0]?.results[ids[2]]?.depth).toBe(20),
            );
            expect(result.current.doc.layers[0].results[ids[2]].completion).toBe("completed");
        } finally {
            clock.mockRestore();
        }
    });

    it("この局面を深く解析すると、時間の長い別の設定の結果としてその局面だけに入る", async () => {
        const { doc, ids } = createTestStudy();
        const engine = createEngineOption();
        const { result } = renderHook(() => useHarness(doc, [engine.option]));

        await act(async () => {
            await result.current.controller.startDeep(ids[2]);
        });
        await waitFor(() => expect(result.current.flushCount).toBe(1));

        const layer = result.current.doc.layers[0];
        expect(layer.results[ids[2]].request).toMatchObject({ mode: "read", timeMs: null });
        expect(layer.spec.version).toBe(2);
        expect(layer.display.label).toBe("簡易AI（駒得）");
        expect(Object.keys(layer.results)).toEqual([ids[2]]);
        expect(engine.searches()).toBe(1);
    });

    it.each([
        { name: "全体の解析と別に決めた数", stored: { multiPv: 4, deepMultiPv: 1 }, expected: 1 },
        { name: "分ける前の設定では max(候補手の数, 3)", stored: { multiPv: 4 }, expected: 4 },
        { name: "分ける前の設定で候補手の数が 1", stored: { multiPv: 1 }, expected: 3 },
    ])("この局面の読みの候補手の数は、$name", async ({ stored, expected }) => {
        localStorage.setItem(
            "shogi-analysis-settings",
            JSON.stringify({
                parallelWorkers: 2,
                batchAnalysisTimeMs: 500,
                batchAnalysisDepth: 15,
                ...stored,
            }),
        );
        const { doc, ids } = createTestStudy();
        const engine = createEngineOption();
        const { result } = renderHook(() => useHarness(doc, [engine.option]));
        expect(result.current.controller.form.settings.deepMultiPv).toBe(expected);

        await act(async () => {
            await result.current.controller.startDeep(ids[2]);
        });
        await waitFor(() => expect(result.current.flushCount).toBe(1));
        expect(result.current.doc.layers[0].spec.version).toBe(2);
    });

    it("エンジンの準備に失敗した深い読みは、結果を書いたと知らせない", async () => {
        const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
        const { doc, ids } = createTestStudy();
        const engine = createEngineOption();
        const failing: EngineOption = {
            ...engine.option,
            createClient: () => ({
                ...engine.option.createClient(),
                init: vi.fn().mockRejectedValue(new Error("worker replaced")),
            }),
        };
        const onMessage = vi.fn();
        const { result } = renderHook(() => useHarness(doc, [failing], { onMessage }));

        await act(async () => {
            await result.current.controller.startDeep(ids[2]);
        });
        await waitFor(() =>
            expect(onMessage).toHaveBeenCalledWith(expect.objectContaining({ type: "error" })),
        );
        await waitFor(() => expect(result.current.controller.mode).toBeNull());
        consoleError.mockRestore();
    });

    it.each(["web", "desktop"])(
        "%s で深く解析を止めても同じ局面の続きから読め、止めるたびに結果を残す",
        async (platform) => {
            const { doc, ids } = createTestStudy();
            const engine = createResumableEngineOption();
            const option =
                platform === "desktop"
                    ? {
                          ...engine.option,
                          maxParallel: 1,
                          createDeepAnalysisClient: engine.option.createClient,
                          createClient: () => {
                              throw new Error("Unexpected shared engine");
                          },
                      }
                    : engine.option;
            const { result } = renderHook(() => useHarness(doc, [option]));

            await act(async () => {
                await result.current.controller.startDeep(ids[2]);
            });
            await waitFor(() => expect(result.current.controller.mode).toBe("deep"));
            expect(result.current.controller.live).toMatchObject({
                nodeId: ids[2],
                depth: 5,
            });
            expect(result.current.controller.live?.startedAt).toEqual(expect.any(Number));

            // 上限（30 秒）の前に止めると、そこまでの結果を「途中まで」として残し、続きから読める。
            await act(async () => {
                await result.current.controller.cancel();
            });
            await waitFor(() =>
                expect(result.current.controller.continuableDeepNodeId).toBe(ids[2]),
            );
            const paused = result.current.doc.layers[0].results[ids[2]];
            expect(paused.completion).toBe("aborted");
            expect(paused.depth).toBe(5);
            expect(result.current.controller.mode).toBeNull();

            await act(async () => {
                await result.current.controller.continueDeep();
            });
            await waitFor(() => expect(result.current.controller.mode).toBe("deep"));
            expect(engine.resumes()).toBe(1);
            // 続きを通算 30 秒より長く読んでから止めると、深くなった結果が「済んだ」として置き換わる（読んだ時間は
            // 通算）。区切らずに止めるまで読む。
            await act(async () => {
                engine.stopAfter(30_000);
            });
            await waitFor(() =>
                expect(result.current.doc.layers[0].results[ids[2]].completion).toBe("completed"),
            );
            const reached = result.current.doc.layers[0].results[ids[2]];
            expect(reached.depth).toBe(10);
            expect(reached.timeMs).toBe(40_000);
            expect(reached.candidates[0].score).toEqual({ kind: "cp", value: 110 });
            expect(result.current.controller.continuableDeepNodeId).toBe(ids[2]);
            expect(engine.starts()).toBe(1);
            expect(engine.searches()).toBe(0);
            expect(engine.budgets()).toEqual([{ type: "unlimited" }, { type: "unlimited" }]);
        },
    );

    it.each(["web", "desktop"])(
        "%s: 続きから読めるエンジンでは、深く解析を止めても同じ局面の続きから読め、止めるたびに結果を残す",
        async (platform) => {
            const { doc, ids } = createTestStudy();
            const engine = createResumableEngineOption();
            localStorage.setItem(STUDY_BOOK_ENABLED, "true");
            const records = new Map<string, StudyBookReading>();
            const createClient = engine.option.createClient;
            const startsAtFingerprint: number[] = [];
            engine.option.createClient = () => {
                const client = createClient();
                const getBookEngineInfo = client.getBookEngineInfo;
                if (!getBookEngineInfo) throw new Error("試験用の識別情報がありません");
                return {
                    ...client,
                    getBookEngineInfo() {
                        startsAtFingerprint.push(engine.starts());
                        return getBookEngineInfo();
                    },
                };
            };
            const saveBookReading = async (reading: StudyBookReading, runId: string) => {
                records.set(runId, reading);
            };
            const { result } = renderHook(() =>
                useHarness(
                    doc,
                    [
                        platform === "desktop"
                            ? {
                                  ...engine.option,
                                  maxParallel: 1,
                                  createDeepAnalysisClient: engine.option.createClient,
                              }
                            : engine.option,
                    ],
                    { saveBookReading },
                ),
            );

            await act(async () => {
                await result.current.controller.startDeep(ids[2]);
            });
            await waitFor(() => expect(result.current.controller.mode).toBe("deep"));
            expect(result.current.controller.live).toMatchObject({
                nodeId: ids[2],
                depth: 5,
            });
            expect(result.current.controller.live?.startedAt).toEqual(expect.any(Number));

            // 上限（30 秒）の前に止めると、そこまでの結果を「途中まで」として残し、続きから読める。
            await act(async () => {
                await result.current.controller.cancel();
            });
            await waitFor(() =>
                expect(result.current.controller.continuableDeepNodeId).toBe(ids[2]),
            );
            const paused = result.current.doc.layers[0].results[ids[2]];
            expect(paused.completion).toBe("aborted");
            expect(paused.depth).toBe(5);
            expect(result.current.controller.mode).toBeNull();

            await act(async () => {
                await result.current.controller.continueDeep();
            });
            await waitFor(() => expect(result.current.controller.mode).toBe("deep"));
            expect(engine.resumes()).toBe(1);
            // 続きを通算 30 秒より長く読んでから止めると、深くなった結果が「済んだ」として置き換わる（読んだ時間は
            // 通算）。区切らずに止めるまで読む。
            await act(async () => {
                engine.stopAfter(30_000);
            });
            await waitFor(() =>
                expect(result.current.doc.layers[0].results[ids[2]].completion).toBe("completed"),
            );
            const reached = result.current.doc.layers[0].results[ids[2]];
            expect(reached.depth).toBe(10);
            expect(reached.timeMs).toBe(40_000);
            expect(startsAtFingerprint).toEqual([0]);
            await waitFor(() =>
                expect([...records.values()]).toMatchObject([
                    {
                        node: ids[2],
                        condition: { time_limit_ms: null },
                        result: { nodes: 10000, time_ms: 40000, completion: "aborted" },
                    },
                ]),
            );
            expect(reached.candidates[0].score).toEqual({ kind: "cp", value: 110 });
            expect(result.current.controller.continuableDeepNodeId).toBe(ids[2]);
            expect(engine.starts()).toBe(1);
            expect(engine.searches()).toBe(0);
            expect(engine.budgets()).toEqual([{ type: "unlimited" }, { type: "unlimited" }]);
        },
    );

    it("評価関数の切替で保持状態が失効した後の浅い再探索は、前の深い結果を上書きしない", async () => {
        const { doc, ids } = createTestStudy();
        const engine = createResumableEngineOption();
        let expired = false;
        const createDeepAnalysisClient = () => {
            const client = engine.option.createClient();
            if (!client.analysis) throw new Error("missing analysis");
            const resume = client.analysis.resume.bind(client.analysis);
            client.analysis.resume = async (...args) => {
                if (expired) throw new DOMException("model changed", "InvalidStateError");
                return resume(...args);
            };
            return client;
        };
        const option = { ...engine.option, maxParallel: 1, createDeepAnalysisClient };
        const { result } = renderHook(() => useHarness(doc, [option]));
        await act(async () => result.current.controller.startDeep(ids[2]));
        await act(async () => result.current.controller.cancel());
        await act(async () => result.current.controller.continueDeep());
        await act(async () => result.current.controller.cancel());
        const retained = result.current.doc.layers[0].results[ids[2]];
        expect(retained.depth).toBe(10);
        expired = true;
        await act(async () => result.current.controller.continueDeep());
        await act(async () => result.current.controller.cancel());
        expect(engine.starts()).toBe(2);
        expect(result.current.doc.layers[0].results[ids[2]]).toEqual(retained);
    });

    it("別の評価関数を選んだら止めた読みを再開しない", async () => {
        const { doc, ids } = createTestStudy();
        const engine = createResumableEngineOption();
        const { result } = renderHook(() =>
            useHarness(doc, [engine.option], { manifestUrl: "/presets.json" }),
        );
        await act(async () => {
            await result.current.controller.startDeep(ids[2]);
        });
        await waitFor(() => expect(result.current.controller.mode).toBe("deep"));
        await act(async () => {
            await result.current.controller.cancel();
        });
        expect(result.current.controller.continuableDeepNodeId).toBe(ids[2]);
        act(() =>
            result.current.controller.form.onNnueSelectionChange({
                presetKey: "other",
                nnueId: null,
            }),
        );
        expect(result.current.controller.form.nnueSelection.presetKey).toBe("other");
        expect(result.current.controller.continuableDeepNodeId).toBeNull();
        await act(async () => {
            await result.current.controller.continueDeep();
        });
        expect(engine.resumes()).toBe(0);
    });

    it("止めた読みの候補手の数を変えると続きを読めない", async () => {
        const { doc, ids } = createTestStudy();
        const engine = createResumableEngineOption();
        const { result } = renderHook(() => useHarness(doc, [engine.option]));
        await act(() => result.current.controller.startDeep(ids[2]));
        await act(() => result.current.controller.cancel());
        expect(result.current.controller.continuableDeepNodeId).toBe(ids[2]);
        const { form } = result.current.controller;
        act(() =>
            form.onSettingsChange({
                ...form.settings,
                deepMultiPv: form.settings.deepMultiPv === 1 ? 2 : 1,
            }),
        );
        expect(result.current.controller.continuableDeepNodeId).toBeNull();
        await act(() => result.current.controller.continueDeep());
        expect(engine.resumes()).toBe(0);
    });

    it("止めた読みは、スレッド数を変えたら続きから読まない（読み始めたときのスレッド数のままなので）", async () => {
        vi.stubGlobal("navigator", { ...navigator, hardwareConcurrency: 8 });
        const { doc, ids } = createTestStudy();
        const engine = createResumableEngineOption();
        const { result } = renderHook(() => useHarness(doc, [engine.option]));

        await act(async () => {
            await result.current.controller.startDeep(ids[2]);
        });
        await waitFor(() => expect(result.current.controller.mode).toBe("deep"));
        await act(async () => {
            await result.current.controller.cancel();
        });
        await waitFor(() => expect(result.current.controller.continuableDeepNodeId).toBe(ids[2]));

        act(() => {
            const { form } = result.current.controller;
            form.onSettingsChange({ ...form.settings, studyThreads: 1 });
        });
        expect(result.current.controller.continuableDeepNodeId).toBeNull();
        await act(async () => {
            await result.current.controller.continueDeep();
        });
        expect(engine.resumes()).toBe(0);

        // 読み直すと、新しいスレッド数のエンジンで始める。
        await act(async () => {
            await result.current.controller.startDeep(ids[2]);
        });
        await waitFor(() => expect(result.current.controller.mode).toBe("deep"));
        expect(engine.starts()).toBe(2);
        expect(engine.resumes()).toBe(0);
        // 自動（8 の半分で 4）で読み始め、1 に変えてからの読みは 1 スレッドのエンジンで読む。
        expect(engine.startThreads()).toEqual([4, 1]);
    });

    it("この局面の読みのエンジンには、端末に合わせた置換表の大きさを渡す", async () => {
        const { doc, ids } = createTestStudy();
        const engine = createResumableEngineOption();
        const { result } = renderHook(() =>
            useHarness(doc, [{ ...engine.option, deepReadHashMb: 256 }]),
        );
        await act(async () => {
            await result.current.controller.startDeep(ids[2]);
        });
        await waitFor(() => expect(result.current.controller.mode).toBe("deep"));
        expect(engine.initOptions()).toEqual([
            expect.objectContaining({
                ttSizeMb: 256,
                multiPv: result.current.controller.form.settings.deepMultiPv,
            }),
        ]);
        expect(engine.optionCalls()).not.toContainEqual(["USI_Hash", 256]);
    });

    it("深く解析の途中でエンジンが落ちても、もう一度始めると新しいエンジンで読み直す", async () => {
        const { doc, ids } = createTestStudy();
        const engine = createResumableEngineOption();
        const messages: Array<{ text: string } | null> = [];
        const { result } = renderHook(() =>
            useHarness(doc, [engine.option], { onMessage: (message) => messages.push(message) }),
        );
        const errors = vi.spyOn(console, "error").mockImplementation(() => {});
        try {
            await act(async () => {
                await result.current.controller.startDeep(ids[2]);
            });
            await waitFor(() => expect(result.current.controller.mode).toBe("deep"));
            await act(async () => {
                engine.crashRun("RuntimeError: memory access out of bounds");
            });
            await waitFor(() => expect(result.current.controller.mode).toBeNull());
            expect(errors).toHaveBeenCalledTimes(1);

            await act(async () => {
                await result.current.controller.startDeep(ids[2]);
            });
            await waitFor(() => expect(result.current.controller.mode).toBe("deep"));
            expect(engine.starts()).toBe(2);
            expect(engine.clients()).toBe(2);
            // 前の失敗を、新しい失敗として知らせ直さない。
            expect(errors).toHaveBeenCalledTimes(1);
        } finally {
            errors.mockRestore();
        }
    });

    it("読んでいる途中も、最善手・評価値・深さが変わるたびに結果を残し、サーバーへはまとめて送る", async () => {
        const { doc, ids } = createTestStudy();
        const engine = createResumableEngineOption();
        const saves: Array<StudyApplyOpsOptions | undefined> = [];
        let now = 1_000_000;
        const clock = vi.spyOn(Date, "now").mockImplementation(() => now);
        try {
            const { result } = renderHook(() =>
                useHarness(doc, [engine.option], {
                    onOps: (ops, applyOptions) => {
                        if (ops.some((op) => op.type === "putAnalysis")) saves.push(applyOptions);
                    },
                }),
            );
            await act(async () => {
                await result.current.controller.startDeep(ids[2]);
            });
            await waitFor(() => expect(result.current.controller.mode).toBe("deep"));
            const saved = () => result.current.doc.layers[0]?.results[ids[2]];

            // 同じ深さのまま最善手が入れ替わっても、残す。
            now += 3_000;
            act(() => {
                engine.emitInfo({ depth: 5, scoreCp: 300, multipv: 1, pv: ["2g2f"] });
            });
            await waitFor(() => expect(saved()?.candidates[0].pv).toEqual(["2g2f"]));
            expect(saved()?.completion).toBe("aborted");
            expect(saves).toEqual([{ syncDelayMs: 30_000 }]);
            const flushes = result.current.flushCount;

            // 何も変わらなければ残さない。
            now += 3_000;
            act(() => {
                engine.emitInfo({ depth: 5, scoreCp: 300, multipv: 1, pv: ["2g2f"] });
            });
            expect(saves).toHaveLength(1);
            expect(result.current.flushCount).toBe(flushes);

            // 同じ深さでもう一度入れ替われば、また残す。
            now += 3_000;
            act(() => {
                engine.emitInfo({ depth: 5, scoreCp: 50, multipv: 1, pv: ["7g7f"], nodes: 400 });
            });
            await waitFor(() => expect(saved()?.candidates[0].pv).toEqual(["7g7f"]));
            expect(saves).toHaveLength(2);

            // 止めて続きを読むと、info の局面数は 0 から数え直しても、途中の結果は前の区切りまでの
            // 局面数に足した数で残る（同じ深さで前の区切りの結果に負けない）。
            await act(async () => {
                await result.current.controller.cancel();
            });
            await waitFor(() =>
                expect(result.current.controller.continuableDeepNodeId).toBe(ids[2]),
            );
            const before = saved()?.nodes ?? 0;
            await act(async () => {
                await result.current.controller.continueDeep();
            });
            await waitFor(() => expect(result.current.controller.mode).toBe("deep"));
            const timeBefore = saved()?.timeMs ?? 0;
            now += 3_000;
            act(() => {
                engine.emitInfo({
                    depth: 10,
                    scoreCp: 80,
                    multipv: 1,
                    pv: ["2g2f"],
                    nodes: 10,
                    timeMs: 500,
                });
            });
            await waitFor(() => expect(saved()?.depth).toBe(10));
            expect(saved()?.nodes).toBe(before + 10);
            // 読んだ時間も前の区切りまでの通算に足す。
            expect(saved()?.timeMs).toBe(timeBefore + 500);

            // 2 本目だけが替わっても残す。
            now += 3_000;
            act(() => {
                // 同じ深さの結果は局面数の多いほうが残るので、届くたびに増える局面数を添える。
                engine.emitInfo({ depth: 10, scoreCp: 20, multipv: 2, pv: ["7g7f"], nodes: 20 });
            });
            await waitFor(() => expect(saved()?.candidates[1]?.pv[0]).toBe("7g7f"));
            expect(saved()?.completion).toBe("aborted");

            // 通算で 30 秒より長く読んだ途中の結果は「済んだ」として残す。
            now += 3_000;
            act(() => {
                engine.emitInfo({
                    depth: 10,
                    scoreCp: 80,
                    multipv: 1,
                    pv: ["2g2f"],
                    timeMs: 25_000,
                });
            });
            await waitFor(() => expect(saved()?.completion).toBe("completed"));
        } finally {
            clock.mockRestore();
        }
    });

    it("読み始めの途中の候補はすぐ画面に出し、保存は 3 秒たつまで待つ", async () => {
        const { doc, ids } = createTestStudy();
        const engine = createResumableEngineOption();
        const saves: Array<StudyApplyOpsOptions | undefined> = [];
        let now = 1_000_000;
        const clock = vi.spyOn(Date, "now").mockImplementation(() => now);
        try {
            const { result } = renderHook(() =>
                useHarness(doc, [engine.option], {
                    onOps: (ops, applyOptions) => {
                        if (ops.some((op) => op.type === "putAnalysis")) saves.push(applyOptions);
                    },
                }),
            );
            await act(async () => {
                await result.current.controller.startDeep(ids[2]);
            });
            await waitFor(() => expect(result.current.controller.mode).toBe("deep"));
            const preview = () => result.current.controller.live?.preview;
            // 読み始めの最初の info（深さ 5）は待たずに写す。
            await waitFor(() => expect(preview()?.candidates[0].pv).toEqual(["8c8d"]));
            expect(preview()?.depth).toBe(5);

            // 間隔より短いうちの info は写さない。
            now += 200;
            act(() => {
                engine.emitInfo({ depth: 6, scoreCp: 40, multipv: 1, pv: ["2g2f"] });
            });
            expect(preview()?.depth).toBe(5);

            now += 400;
            act(() => {
                engine.emitInfo({ depth: 7, scoreCp: 60, multipv: 1, pv: ["2g2f"] });
            });
            await waitFor(() => expect(preview()?.depth).toBe(7));
            expect(saves).toHaveLength(0);
            expect(result.current.doc.layers[0]?.results[ids[2]]).toBeUndefined();

            now += 2_200;
            act(() => {
                engine.emitInfo({ depth: 8, scoreCp: 80, multipv: 1, pv: ["2g2f"] });
            });
            await waitFor(() => expect(preview()?.depth).toBe(8));
            expect(saves).toHaveLength(0);

            // 保存は 3 秒ごとに、画面の間隔とは別に行う（画面はまだ写さない）。
            now += 200;
            act(() => {
                engine.emitInfo({ depth: 9, scoreCp: 90, multipv: 1, pv: ["2g2f"] });
            });
            await waitFor(() =>
                expect(result.current.doc.layers[0]?.results[ids[2]]?.depth).toBe(9),
            );
            expect(preview()?.depth).toBe(8);
            expect(saves).toEqual([{ syncDelayMs: 30_000 }]);
        } finally {
            clock.mockRestore();
        }
    });

    it("移る前の局面の結果を保存できなくても、移った先の局面の読みは止めない", async () => {
        const { doc, ids } = createTestStudy();
        const engine = createResumableEngineOption();
        let now = 1_000_000;
        const clock = vi.spyOn(Date, "now").mockImplementation(() => now);
        try {
            const { result } = renderHook(() =>
                useHarness(doc, [engine.option], { rejectAnalysisOf: ids[2] }),
            );
            await act(async () => {
                await result.current.controller.startDeep(ids[2]);
            });
            await waitFor(() => expect(result.current.controller.mode).toBe("deep"));
            // 前の局面の途中の結果の保存が失敗する前に、別の局面へ移る。
            now += 3_000;
            await act(async () => {
                engine.emitInfo({ depth: 5, scoreCp: 300, multipv: 1, pv: ["2g2f"] });
                await result.current.controller.startDeep(ids[3]);
            });
            await waitFor(() => expect(result.current.controller.live?.nodeId).toBe(ids[3]));
            expect(result.current.controller.mode).toBe("deep");
        } finally {
            clock.mockRestore();
        }
    });

    it("長く読んでから止めた局面の結果を保存できなくても、次に始めた局面の読みは止めない", async () => {
        const { doc, ids } = createTestStudy();
        const engine = createResumableEngineOption();
        let now = 1_000_000;
        const clock = vi.spyOn(Date, "now").mockImplementation(() => now);
        try {
            let release: () => void = () => {};
            const rejectAfter = new Promise<void>((resolve) => {
                release = resolve;
            });
            const { result } = renderHook(() =>
                useHarness(doc, [engine.option], { rejectAnalysisOf: ids[2], rejectAfter }),
            );
            await act(async () => {
                await result.current.controller.startDeep(ids[2]);
            });
            await waitFor(() => expect(result.current.controller.mode).toBe("deep"));
            now += 3_000;
            act(() => {
                engine.emitInfo({ depth: 5, scoreCp: 300, multipv: 1, pv: ["2g2f"] });
                engine.stopAfter(30_000);
            });
            await waitFor(() => expect(result.current.controller.mode).toBeNull());
            // 次の局面を始めてから、前の局面の保存が失敗する。
            await act(async () => {
                const starting = result.current.controller.startDeep(ids[3]);
                release();
                await starting;
            });
            await waitFor(() => expect(result.current.controller.live?.nodeId).toBe(ids[3]));
            expect(result.current.controller.mode).toBe("deep");
        } finally {
            clock.mockRestore();
        }
    });

    it("深く読んでいる途中に全体を解析すると、読みを止め終えてから全体の解析を始める", async () => {
        const { doc, ids } = createTestStudy();
        const engine = createResumableEngineOption();
        const { result } = renderHook(() => useHarness(doc, [engine.option]));
        await act(async () => {
            await result.current.controller.startDeep(ids[2]);
        });
        await waitFor(() => expect(result.current.controller.mode).toBe("deep"));
        await act(async () => {
            await result.current.controller.startFull();
        });
        await waitFor(() => expect(result.current.controller.mode).toBe("full"));
    });

    it("読みを止め終わるまでに別の中止があれば、全体の解析は始めない", async () => {
        const { doc, ids } = createTestStudy();
        const engine = createResumableEngineOption();
        const { result } = renderHook(() => useHarness(doc, [engine.option]));
        await act(async () => {
            await result.current.controller.startDeep(ids[2]);
        });
        await waitFor(() => expect(result.current.controller.mode).toBe("deep"));
        await act(async () => {
            const controller = result.current.controller;
            const starting = controller.startFull();
            void controller.cancel();
            await starting;
        });
        expect(result.current.controller.mode).toBeNull();
    });

    it("読みを止め終えるまでに画面で別の操作をしていたら、全体の解析は始めない", async () => {
        const { doc, ids } = createTestStudy();
        const engine = createResumableEngineOption();
        const { result } = renderHook(() => useHarness(doc, [engine.option]));
        await act(async () => {
            await result.current.controller.startDeep(ids[2]);
        });
        await waitFor(() => expect(result.current.controller.mode).toBe("deep"));
        await act(async () => {
            await result.current.controller.startFull({ isWanted: () => false });
        });
        expect(result.current.controller.mode).not.toBe("full");
    });

    describe("AI のダウンロードの確認", () => {
        /** 確認を開いたまま待つ `useMatchNnueDownload`。 */
        const holdConfirmation = () => {
            let answer = (_approved: boolean): void => {};
            const spy = vi.spyOn(nnueDownload, "useMatchNnueDownload").mockImplementation(() => ({
                ensureMatchNnue: () =>
                    new Promise<boolean>((resolve) => {
                        answer = resolve;
                    }),
                download: vi.fn(async () => {}),
                cancel: () => answer(false),
                proceedWith: vi.fn(),
                stop: vi.fn(),
                presets: [],
                requested: [],
                ready: false,
                busy: false,
                progress: null,
                completedBytes: 0,
                error: null,
            }));
            return { spy, fail: () => answer(false) };
        };
        afterEach(() => {
            vi.restoreAllMocks();
        });

        it("利用者が断ったら 1 回だけ知らせ、エラーは出さない", async () => {
            const { spy } = holdConfirmation();
            const { doc } = createTestStudy();
            const engine = createEngineOption();
            const { result } = renderHook(() => useDownloadHarness(doc, [engine.option]));
            expect(spy.mock.calls[0][0].silentOnDecline).toBe(true);
            const onDeclined = vi.fn();
            let started: Promise<void> = Promise.resolve();
            act(() => {
                started = result.current.controller.startDeep(doc.tree.rootId, { onDeclined });
            });
            await act(async () => {});
            await act(async () => {
                result.current.download.cancel();
                await started;
            });
            expect(onDeclined).toHaveBeenCalledTimes(1);
            expect(result.current.message).toBeNull();
            expect(engine.searches()).toBe(0);
        });

        it.each(["準備に失敗した", "読みを止めた"])(
            "%s だけなら、断ったことにしない",
            async (reason) => {
                const { fail } = holdConfirmation();
                const { doc } = createTestStudy();
                const { result } = renderHook(() =>
                    useDownloadHarness(doc, [createEngineOption().option]),
                );
                const onDeclined = vi.fn();
                let started: Promise<void> = Promise.resolve();
                act(() => {
                    started = result.current.controller.startDeep(doc.tree.rootId, { onDeclined });
                });
                await act(async () => {});
                await act(async () => {
                    if (reason === "読みを止めた") await result.current.controller.cancel();
                    fail();
                    await started;
                });
                expect(onDeclined).not.toHaveBeenCalled();
            },
        );
    });

    it("準備を待つ間に画面で別の操作をしていたら、全体の解析は始めない", async () => {
        const { doc } = createTestStudy();
        const engine = createEngineOption();
        const { result } = renderHook(() => useHarness(doc, [engine.option]));
        let wanted = true;
        await act(async () => {
            const starting = result.current.controller.startFull({ isWanted: () => wanted });
            // 始めると決めたあと、準備を終える前に別の操作をした。
            wanted = false;
            await starting;
        });
        expect(engine.searches()).toBe(0);
        expect(result.current.controller.isPreparing).toBe(false);
    });

    it("読みを止め終えるまでに解析エンジンが変わったら、全体の解析は始めない", async () => {
        const { doc, ids } = createTestStudy();
        let release: () => void = () => {};
        const holdPause = new Promise<void>((resolve) => {
            release = resolve;
        });
        const engine = createResumableEngineOption(holdPause);
        const other = createEngineOption();
        const { result, rerender } = renderHook(
            ({ engines }: { engines: EngineOption[] }) => useHarness(doc, engines),
            { initialProps: { engines: [engine.option] } },
        );
        await act(async () => {
            await result.current.controller.startDeep(ids[2]);
        });
        await waitFor(() => expect(result.current.controller.mode).toBe("deep"));
        let starting: Promise<void> = Promise.resolve();
        act(() => {
            starting = result.current.controller.startFull();
        });
        rerender({ engines: [{ ...other.option, id: "other" }] });
        await act(async () => {
            release();
            await starting;
        });
        expect(result.current.controller.mode).not.toBe("full");
        expect(other.searches()).toBe(0);
    });

    it("全体の解析の準備中に解析エンジンが変わったら、始めずに終わる", async () => {
        const { doc } = createTestStudy();
        const engine = createEngineOption();
        const other = createEngineOption();
        const { result, rerender } = renderHook(
            ({ engines }: { engines: EngineOption[] }) => useHarness(doc, engines),
            { initialProps: { engines: [engine.option] } },
        );
        let starting: Promise<void> = Promise.resolve();
        act(() => {
            starting = result.current.controller.startFull();
        });
        rerender({ engines: [{ ...other.option, id: "other" }] });
        await act(async () => {
            await starting;
        });
        expect(engine.searches() + other.searches()).toBe(0);
        expect(result.current.controller.isPreparing).toBe(false);
    });

    it("別の局面を深く解析している途中に深く解析すると、前の読みを結果に残して切り替える", async () => {
        const { doc, ids } = createTestStudy();
        const engine = createResumableEngineOption();
        const { result } = renderHook(() => useHarness(doc, [engine.option]));

        await act(async () => {
            await result.current.controller.startDeep(ids[2]);
        });
        await waitFor(() => expect(result.current.controller.live?.nodeId).toBe(ids[2]));

        await act(async () => {
            await result.current.controller.startDeep(ids[3]);
        });
        await waitFor(() => expect(result.current.controller.live?.nodeId).toBe(ids[3]));
        expect(result.current.controller.mode).toBe("deep");
        expect(result.current.doc.layers[0].results[ids[2]].completion).toBe("aborted");
    });

    it("切り替えで前の読みを止め終わる前に中止したら、切り替え先の解析は始めない", async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
        const { doc, ids } = createTestStudy();
        const engine = createResumableEngineOption();
        const { result } = renderHook(() => useHarness(doc, [engine.option]));

        await act(async () => {
            await result.current.controller.startDeep(ids[2]);
        });
        await waitFor(() => expect(result.current.controller.live?.nodeId).toBe(ids[2]));

        await act(async () => {
            const switching = result.current.controller.startDeep(ids[3]);
            await result.current.controller.cancel();
            await switching;
        });
        await vi.advanceTimersByTimeAsync(50);
        expect(result.current.controller.mode).toBeNull();
        expect(result.current.controller.live).toBeNull();
    });

    it("続けて別の局面に切り替えると、最後に押した局面だけを解析し、その状態を消さない", async () => {
        vi.useFakeTimers();
        const { doc, ids } = createTestStudy();
        let notifyStopping!: () => void;
        const stopping = new Promise<void>((resolve) => {
            notifyStopping = resolve;
        });
        let finishStop!: () => void;
        const stopped = new Promise<void>((resolve) => {
            finishStop = resolve;
        });
        const engine = createEngineOption(60_000, () => {
            notifyStopping();
            return stopped;
        });
        const { result } = renderHook(() => useHarness(doc, [engine.option]));

        await act(async () => {
            await result.current.controller.startDeep(ids[1]);
        });
        expect(result.current.controller.live?.nodeId).toBe(ids[1]);

        await act(async () => {
            const toSecond = result.current.controller.startDeep(ids[2]);
            await stopping;
            const toThird = result.current.controller.startDeep(ids[3]);
            finishStop();
            await Promise.all([toSecond, toThird]);
        });
        expect(result.current.controller.mode).toBe("deep");
        expect(result.current.controller.live?.nodeId).toBe(ids[3]);
    });

    it("AI の準備中に画面を離れたら、解析を始めない（エンジンも作らない）", async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
        const { doc } = createTestStudy();
        const engine = createEngineOption();
        const onOps = vi.fn();
        const { result, unmount } = renderHook(() => useHarness(doc, [engine.option], { onOps }));

        // 準備（AI の確認）を待っている間に離れる。
        const started = result.current.controller.startFull();
        unmount();
        await started;
        await vi.advanceTimersByTimeAsync(50);

        expect(engine.clients()).toBe(0);
        expect(engine.searches()).toBe(0);
        expect(onOps).not.toHaveBeenCalled();
    });

    it("全体の解析は、最後まで読み終えた回だけ読み終えた回数に数える", async () => {
        const { doc } = createTestStudy();
        const engine = createEngineOption(50);
        const { result } = renderHook(() => useHarness(doc, [engine.option]));
        await act(async () => {
            await result.current.controller.startFull();
        });
        await waitFor(() => expect(result.current.controller.mode).toBe("full"));
        await act(async () => {
            await result.current.controller.cancel();
        });
        expect(result.current.controller.completedRuns).toBe(0);
        expect(result.current.controller.fullOutcome?.kind).toBe("interrupted");
        await act(async () => {
            await result.current.controller.startFull();
        });
        await waitFor(() => expect(result.current.controller.completedRuns).toBe(1));
        expect(result.current.controller.fullOutcome?.kind).toBe("completed");
        await act(async () => {
            await result.current.controller.startDeep(doc.tree.rootId);
        });
        expect(result.current.controller.fullOutcome?.kind).toBe("completed");
        await act(async () => {
            await result.current.controller.cancel();
        });
    });

    it("止めた全体の解析の続きは、利用状況の「解析を始めた」に数えない", async () => {
        const track = vi.fn();
        const wrapper = ({ children }: { children: ReactNode }) => (
            <UsageTrackingProvider track={track}>{children}</UsageTrackingProvider>
        );
        const { doc } = createTestStudy();
        const engine = createEngineOption(1000);
        const { result } = renderHook(() => useHarness(doc, [engine.option]), { wrapper });
        const searched: number[] = [];
        for (const options of [undefined, { resumed: true }]) {
            await act(async () => {
                await result.current.controller.startFull(options);
            });
            await waitFor(() => expect(engine.searches()).toBeGreaterThan(searched.at(-1) ?? 0));
            searched.push(engine.searches());
            await act(async () => {
                await result.current.controller.cancel();
            });
        }
        expect(track.mock.calls).toEqual([["analysis_start", { kind: "batch" }]]);
    });

    it("全体解析の最終保存に失敗したら読了と保存失敗を区別する", async () => {
        const { doc } = createTestStudy();
        const engine = createEngineOption();
        const { result } = renderHook(() =>
            useHarness(doc, [engine.option], { rejectAnalysis: true }),
        );
        await act(async () => {
            await result.current.controller.startFull();
        });
        await waitFor(() =>
            expect(result.current.controller.fullOutcome).toMatchObject({
                kind: "completed",
                saveFailed: true,
            }),
        );
    });

    it("読めなかった局面があった全体の解析は、最後まで進んでも読み終えた回数に数えない", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        const { doc } = createTestStudy();
        const engine = createEngineOption();
        // 最初の 1 局面の探索だけ失敗し、残りは読める。
        let failed = false;
        const failing: EngineOption = {
            ...engine.option,
            createClient: () => {
                const client = engine.option.createClient();
                return {
                    ...client,
                    search: (...args: Parameters<EngineClient["search"]>) => {
                        if (failed) return client.search(...args);
                        failed = true;
                        return Promise.reject(new Error("search failed"));
                    },
                };
            },
        };
        const { result } = renderHook(() => useHarness(doc, [failing]));
        await act(async () => {
            await result.current.controller.startFull();
        });
        await waitFor(() => expect(result.current.flushCount).toBe(1));
        expect(engine.searches()).toBe(4);
        expect(result.current.controller.completedRuns).toBe(0);
        expect(result.current.controller.fullOutcome).toMatchObject({
            kind: "failed",
            detail: expect.stringContaining("解析に失敗した局面"),
        });
    });

    it.each([
        ["内蔵エンジンが別の評価関数で使用中のため、評価関数を替えられません"],
        ["The built-in engine is busy with another evaluation function"],
    ])(
        "評価関数を使用中のコードで探索を断られたら、文言 (%s) によらず使用中の案内を出す",
        async (message) => {
            vi.spyOn(console, "error").mockImplementation(() => {});
            const { doc } = createTestStudy();
            const engine = createEngineOption();
            const busy: EngineOption = {
                ...engine.option,
                createClient: () => ({
                    ...engine.option.createClient(),
                    search: () =>
                        Promise.reject(toEngineCommandError({ code: "evaluatorInUse", message })),
                }),
            };
            const onMessage = vi.fn();
            const { result } = renderHook(() => useHarness(doc, [busy], { onMessage }));
            await act(async () => {
                await result.current.controller.startFull();
            });
            await waitFor(() =>
                expect(onMessage).toHaveBeenCalledWith({
                    text: t("study.analysis.builtInEngineBusyError"),
                    type: "error",
                }),
            );
        },
    );

    it("コードの無い失敗は、文言に使用中と書かれていても、使用中の案内にしない", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        const { doc } = createTestStudy();
        const engine = createEngineOption();
        const failing: EngineOption = {
            ...engine.option,
            createClient: () => ({
                ...engine.option.createClient(),
                search: () =>
                    Promise.reject(
                        new Error(
                            "内蔵エンジンが別の評価関数で使用中のため、評価関数を替えられません",
                        ),
                    ),
            }),
        };
        const onMessage = vi.fn();
        const { result } = renderHook(() => useHarness(doc, [failing], { onMessage }));
        await act(async () => {
            await result.current.controller.startFull();
        });
        await waitFor(() =>
            expect(onMessage).toHaveBeenCalledWith({
                text: t("study.analysis.somePositionsFailedError"),
                type: "error",
            }),
        );
        expect(onMessage).not.toHaveBeenCalledWith({
            text: t("study.analysis.builtInEngineBusyError"),
            type: "error",
        });
    });

    it("解析する局面が無いときは、知らせを出さずに準備を終える", async () => {
        const { doc } = createTestStudy();
        const engine = createEngineOption();
        const onMessage = vi.fn();
        const { result } = renderHook(() => useHarness(doc, [engine.option], { onMessage }));
        await act(async () => {
            await result.current.controller.startFull();
        });
        await waitFor(() => expect(result.current.flushCount).toBe(1));
        await act(async () => {
            await result.current.controller.startFull();
        });
        expect(result.current.controller.isPreparing).toBe(false);
        expect(result.current.controller.mode).toBeNull();
        expect(onMessage).toHaveBeenLastCalledWith(null);
    });

    it.each(["startFull", "startDeep"] as const)(
        "%s は、解析の知らせだけを消し、ほかの操作の知らせを残す",
        async (start) => {
            const { doc, ids } = createTestStudy();
            const failing = createEngineOption();
            const option: EngineOption = {
                ...failing.option,
                createClient: () => ({
                    ...failing.option.createClient(),
                    init: vi.fn().mockRejectedValue(new Error("起動できない")),
                }),
            };
            const { result } = renderHook(() => useHarness(doc, [option]));
            const { messageRef } = result.current;
            const begin = () =>
                start === "startFull"
                    ? result.current.controller.startFull()
                    : result.current.controller.startDeep(ids[0]);
            const added: Message = { text: "読み筋を変化として追加しました", type: "success" };
            messageRef.current = added;
            const first = begin();
            expect(messageRef.current).toBe(added);
            await act(async () => first);
            await waitFor(() => expect(messageRef.current?.type).toBe("error"));
            await waitFor(() => expect(result.current.controller.mode).toBeNull());

            const second = begin();
            expect(messageRef.current).toBeNull();
            await act(async () => second);
        },
    );

    it("準備を待つ間に止めた深く解析は、始まったことにしない", async () => {
        const { doc, ids } = createTestStudy();
        const engine = createResumableEngineOption();
        let releaseInit: () => void = () => {};
        const initHeld = new Promise<void>((resolve) => {
            releaseInit = resolve;
        });
        const slow: EngineOption = {
            ...engine.option,
            createClient: () => ({
                ...engine.option.createClient(),
                init: vi.fn(() => initHeld),
            }),
        };
        const { result } = renderHook(() => useHarness(doc, [slow]));
        let starting: Promise<void> = Promise.resolve();
        act(() => {
            starting = result.current.controller.startDeep(ids[2]);
        });
        await waitFor(() => expect(result.current.controller.mode).toBe("deep"));
        let stopping: Promise<void> = Promise.resolve();
        act(() => {
            stopping = result.current.controller.cancel();
        });
        await act(async () => {
            releaseInit();
            await starting;
            await stopping;
        });
    });

    it("AI の準備中に中止したら、解析を始めない", async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
        const { doc } = createTestStudy();
        const engine = createEngineOption();
        const { result } = renderHook(() => useHarness(doc, [engine.option]));

        await act(async () => {
            const started = result.current.controller.startFull();
            await result.current.controller.cancel();
            await started;
        });
        await vi.advanceTimersByTimeAsync(50);

        expect(engine.searches()).toBe(0);
        expect(result.current.doc.layers).toEqual([]);
        expect(result.current.controller.isPreparing).toBe(false);
        // 中止のあとは、あらためて始められる。
        await act(async () => {
            await result.current.controller.startFull();
        });
        await waitFor(() => expect(result.current.doc.layers).toHaveLength(1));
    });

    it("解析結果を保存できなかったら、黙って続けずに解析を止める", async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
        // 1 局面ずつ読む（並べると、止まる前に次の局面を読み始めてしまう）。
        localStorage.setItem("shogi-analysis-settings", JSON.stringify({ studyThreads: 1 }));
        const { doc } = createTestStudy();
        // 1 局面 1 秒。結果の反映（400 ms ごと）で保存できないと分かった時点で止まる。
        const engine = createEngineOption(1000);
        const { result } = renderHook(() =>
            useHarness(doc, [engine.option], { rejectAnalysis: true }),
        );

        await act(async () => {
            await result.current.controller.startFull();
        });
        expect(engine.searches()).toBeGreaterThan(0);
        await act(() => vi.advanceTimersByTimeAsync(2000));
        expect(result.current.controller.mode).toBeNull();

        expect(result.current.controller.fullOutcome).toMatchObject({
            kind: "interrupted",
            saveFailed: true,
        });
        // 5 局面のうち、止まるまでに探索を始めたのは一部だけ。
        expect(engine.searches()).toBeLessThan(5);
        expect(result.current.ops.filter((op) => op.type === "putAnalysis")).toHaveLength(0);
    });

    it("表示名と探索の条件が同じでも、別の評価関数で作った結果は、いまの設定の結果とみなさない", () => {
        localStorage.setItem(
            "shogi-analysis-settings",
            JSON.stringify({ batchAnalysisTimeMs: 1000, batchAnalysisDepth: 15 }),
        );
        const base = createTestStudy();
        // 簡易AI（駒得）と同じ表示名だが、評価関数のファイルを使って作った結果。
        const doc = applyStudyOps(base.doc, [
            {
                type: "ensureLayer",
                spec: TEST_LAYER_SPEC,
                display: { label: "簡易AI（駒得）・1 秒" },
            },
            ...base.ids.map((id) => putScoreOp(id, cp(10))),
        ]);
        const engine = createEngineOption();
        const { result } = renderHook(() => useHarness(doc, [engine.option]));
        expect(result.current.controller.fullTargetCount).toBe(5);
    });

    it.each([false, true])(
        "不足した局面の件数とジョブが一致する（旧層の変換済み %s）",
        async (converted) => {
            localStorage.setItem(
                "shogi-analysis-settings",
                JSON.stringify({ batchAnalysisTimeMs: 3000 }),
            );
            const base = createTestStudy();
            const specOf = (timeMs: number, depth: number) =>
                buildStudyLayerSpec({
                    engine: { kind: "native", name: "rshogi", version: "0.8.0" },
                    appVersion: "0.0.0",
                    nnue: null,
                    limits: { timeMs, depth },
                    multiPv: depth === 64 ? 3 : 1,
                });
            const short = specOf(1000, 15);
            const long = specOf(3000, 15);
            const read = specOf(30000, 64);
            const aborted = putScoreOp(base.ids[3], cp(20), { layerId: studyLayerId(read) });
            if (aborted.type !== "putAnalysis") throw new Error("解析結果が必要です");
            const legacy = applyStudyOps(base.doc, [
                ...[short, long, read].map((spec) => ({
                    type: "ensureLayer" as const,
                    spec,
                    display: { label: "簡易AI" },
                })),
                putScoreOp(base.ids[0], cp(10), { layerId: studyLayerId(short), depth: 9 }),
                putScoreOp(base.ids[1], cp(10), { layerId: studyLayerId(long) }),
                putScoreOp(base.ids[2], cp(10), { layerId: studyLayerId(read) }),
                putScoreOp(base.ids[1], cp(20), { layerId: studyLayerId(short), depth: 22 }),
                { ...aborted, result: { ...aborted.result, completion: "aborted" } },
            ]);
            const doc = converted ? { ...legacy, layers: toStudyLayersV2(legacy.layers) } : legacy;
            const engine = createEngineOption();
            const { result } = renderHook(() => useHarness(doc, [engine.option]));
            expect(result.current.controller.fullTargetCount).toBe(3);
            await act(async () => {
                await result.current.controller.startFull();
            });
            await waitFor(() => expect(result.current.flushCount).toBe(1));
            expect(engine.searches()).toBe(3);
            expect(result.current.controller.fullTargetCount).toBe(0);
            const layer = result.current.doc.layers.find((item) => item.spec.version === 2);
            expect(layer?.results[base.ids[4]].request?.timeMs).toBe(3000);
            expect(Object.keys(layer?.results ?? {}).sort()).toEqual(
                (converted ? [...base.ids] : [base.ids[0], base.ids[3], base.ids[4]]).sort(),
            );
        },
    );

    it("評価値が届かなかった局面は失敗として数えて知らせ、もう一度始めるとその局面だけを読む", async () => {
        const { doc } = createTestStudy();
        const engine = createEngineOption();
        const onMessage = vi.fn();
        const { result } = renderHook(() =>
            useHarness(doc, [withoutScore(engine.option, "7g7f", 2)], { onMessage }),
        );
        await act(async () => {
            await result.current.controller.startFull();
        });
        await waitFor(() => expect(result.current.flushCount).toBe(1));
        expect(result.current.controller.completedRuns).toBe(0);
        expect(result.current.controller.fullTargetCount).toBe(2);
        const detail = t("study.analysis.unscoredPositionsError", { count: 2 });
        expect(result.current.controller.fullOutcome).toMatchObject({ kind: "failed", detail });
        expect(onMessage).toHaveBeenLastCalledWith({ text: detail, type: "error" });

        const searches = engine.searches();
        await act(async () => {
            await result.current.controller.startFull();
        });
        await waitFor(() => expect(result.current.controller.completedRuns).toBe(1));
        expect(engine.searches()).toBe(searches + 2);
        expect(result.current.controller.fullTargetCount).toBe(0);
        expect(result.current.controller.fullOutcome?.kind).toBe("completed");
    });

    it.each([
        { name: "詰んだ局面の投了は読めた", isMated: true, move: "resign", kind: "completed" },
        { name: "入玉の宣言は読めた", isMated: false, move: "win", kind: "completed" },
        {
            name: "合法手のある局面の投了は読めなかった",
            isMated: false,
            move: "resign",
            kind: "failed",
        },
    ])("評価値が届かなくても、$name と数える", async ({ isMated, move, kind }) => {
        const mated = "4k4/4G4/4P4/9/9/9/9/9/4K4 w - 1";
        const doc = createStudyDocumentFromMoves({
            id: "33333333-3333-4333-8333-333333333333",
            title: "投了",
            origin: { kind: "paste", ref: null },
            startSfen: isMated ? mated : "startpos",
            moves: [],
        });
        const engine = createEngineOption();
        const { result } = renderHook(() =>
            useHarness(doc, [withoutScore(engine.option, move, 1)], {
                fetchLegalMoves: async (sfen) => (sfen === mated ? [] : ["7g7f"]),
            }),
        );
        await act(async () => {
            await result.current.controller.startFull();
        });
        await waitFor(() => expect(result.current.flushCount).toBe(1));
        expect(result.current.controller.fullOutcome?.kind).toBe(kind);
        expect(result.current.controller.completedRuns).toBe(kind === "completed" ? 1 : 0);
    });

    it("合法手を調べられないときの投了は、読めなかった局面に数える", async () => {
        const { doc } = createTestStudy();
        const engine = createEngineOption();
        const { result } = renderHook(() =>
            useHarness(doc, [withoutScore(engine.option, "resign", 1)], {
                fetchLegalMoves: () => Promise.reject(new Error("未準備")),
            }),
        );
        await act(async () => {
            await result.current.controller.startFull();
        });
        await waitFor(() => expect(result.current.flushCount).toBe(1));
        expect(result.current.controller.fullOutcome).toMatchObject({
            kind: "failed",
            detail: t("study.analysis.unscoredPositionsError", { count: 1 }),
        });
    });

    it("続きから読めないエンジンの 1 局面の読みに評価値が届かなければ、読めなかったと知らせる", async () => {
        const { doc } = createTestStudy();
        const engine = createEngineOption();
        const onMessage = vi.fn();
        const { result } = renderHook(() =>
            useHarness(doc, [withoutScore(engine.option, "7g7f", 1)], { onMessage }),
        );
        await act(async () => {
            await result.current.controller.startDeep(doc.tree.rootId);
        });
        await waitFor(() => expect(result.current.flushCount).toBe(1));
        expect(result.current.controller.completedRuns).toBe(0);
        expect(onMessage).toHaveBeenLastCalledWith({
            text: t("study.analysis.positionFailedError"),
            type: "error",
        });
    });

    it.each(["終わった後", "解析の途中"])(
        "全体の解析の%sに局面を足すと「完了」を消す",
        async (timing) => {
            const { doc, ids } = createTestStudy();
            const engine = createEngineOption(30);
            const { result } = renderHook(() => useHarness(doc, [engine.option]));
            const addMove = () =>
                act(() =>
                    result.current.setDoc((previous) =>
                        applyStudyOps(previous, [
                            { type: "addMoves", parentId: ids[0], moves: ["2g2f"] },
                        ]),
                    ),
                );
            await act(async () => {
                await result.current.controller.startFull();
            });
            if (timing === "解析の途中") addMove();
            await waitFor(() => expect(result.current.controller.completedRuns).toBe(1));
            if (timing === "終わった後") {
                expect(result.current.controller.fullOutcome?.kind).toBe("completed");
                addMove();
            }
            expect(result.current.controller.fullOutcome).toBeUndefined();
        },
    );

    it.each([
        {
            name: "解析済みの変化を消して同じ手で作り直しても、「完了」は戻らない",
            before: ["2g2f"],
            edits: ["remove", "add"],
        },
        {
            name: "足した変化を消しても、消えた「完了」は戻らない",
            before: [],
            edits: ["add", "remove"],
        },
    ] as const)("$name", async ({ before, edits }) => {
        const { doc: base, ids } = createTestStudy();
        const add: StudyOp = { type: "addMoves", parentId: ids[0], moves: ["2g2f"] };
        const doc = before.length ? applyStudyOps(base, [add]) : base;
        const added = applyStudyOps(base, [add]);
        const variationId = Object.keys(added.tree.nodes).find((id) => !(id in base.tree.nodes));
        if (!variationId) throw new Error("変化が必要です");
        const engine = createEngineOption();
        const { result } = renderHook(() => useHarness(doc, [engine.option]));
        await act(async () => {
            await result.current.controller.startFull();
        });
        await waitFor(() => expect(result.current.controller.fullOutcome?.kind).toBe("completed"));
        for (const edit of edits) {
            act(() =>
                result.current.setDoc((previous) =>
                    applyStudyOps(previous, [
                        edit === "add" ? add : { type: "deleteSubtree", nodeId: variationId },
                    ]),
                ),
            );
        }
        expect(result.current.controller.fullOutcome).toBeUndefined();
    });

    it("変化を消しただけでは「完了」は消えない", async () => {
        const { doc, ids } = createTestStudy();
        const engine = createEngineOption();
        const { result } = renderHook(() => useHarness(doc, [engine.option]));
        await act(async () => {
            await result.current.controller.startFull();
        });
        await waitFor(() => expect(result.current.controller.fullOutcome?.kind).toBe("completed"));
        act(() =>
            result.current.setDoc((previous) =>
                applyStudyOps(previous, [{ type: "deleteSubtree", nodeId: ids[4] }]),
            ),
        );
        expect(result.current.controller.fullOutcome?.kind).toBe("completed");
    });

    it("コメントを書いても「完了」は消えない", async () => {
        const { doc, ids } = createTestStudy();
        const engine = createEngineOption();
        const { result } = renderHook(() => useHarness(doc, [engine.option]));
        await act(async () => {
            await result.current.controller.startFull();
        });
        await waitFor(() => expect(result.current.controller.completedRuns).toBe(1));
        act(() =>
            result.current.setDoc((previous) =>
                applyStudyOps(previous, [{ type: "setComment", nodeId: ids[1], value: "メモ" }]),
            ),
        );
        expect(result.current.controller.fullOutcome?.kind).toBe("completed");
    });

    it("途中で止めた全体の解析は、途中で足した局面があっても「中断」と出し、次に足すと消す", async () => {
        const { doc, ids } = createTestStudy();
        const engine = createEngineOption(1000);
        const { result } = renderHook(() => useHarness(doc, [engine.option]));
        const addMove = (move: string) =>
            act(() =>
                result.current.setDoc((previous) =>
                    applyStudyOps(previous, [
                        { type: "addMoves", parentId: ids[0], moves: [move] },
                    ]),
                ),
            );
        await act(async () => {
            await result.current.controller.startFull();
        });
        addMove("2g2f");
        await act(async () => {
            await result.current.controller.cancel();
        });
        expect(result.current.controller.fullOutcome?.kind).toBe("interrupted");
        addMove("5g5f");
        expect(result.current.controller.fullOutcome).toBeUndefined();
    });

    it("読み終えた深さの無い保存済みの結果は、解析済みに数えない", async () => {
        const { doc, ids } = createTestStudy();
        const engine = createEngineOption();
        const { result } = renderHook(() => useHarness(doc, [engine.option]));
        await act(async () => {
            await result.current.controller.startFull();
        });
        await waitFor(() => expect(result.current.controller.fullTargetCount).toBe(0));
        const analyzed = result.current.doc;
        const broken = {
            ...analyzed,
            layers: analyzed.layers.map((layer) => {
                const saved = layer.results[ids[2]];
                const [best] = saved.candidates;
                return {
                    ...layer,
                    results: {
                        ...layer.results,
                        [ids[2]]: {
                            ...saved,
                            depth: 0,
                            candidates: [{ ...best, score: cp(32_001), depth: 0 }],
                        },
                    },
                };
            }),
        };
        const reopened = renderHook(() => useHarness(broken, [engine.option]));
        expect(reopened.result.current.controller.fullTargetCount).toBe(1);
    });

    it("再現できない変化の局面は解析件数にもジョブにも含めない", async () => {
        const { doc, ids } = createTestStudy();
        const withIllegalBranch = applyStudyOps(doc, [
            { type: "addMoves", parentId: ids[0], moves: ["1a1b"] },
        ]);
        const engine = createEngineOption();
        const { result } = renderHook(() => useHarness(withIllegalBranch, [engine.option]));
        expect(result.current.controller.fullTargetCount).toBe(5);
        await act(async () => {
            await result.current.controller.startFull();
        });
        await waitFor(() => expect(result.current.flushCount).toBe(1));
        expect(engine.searches()).toBe(5);
        expect(result.current.controller.fullTargetCount).toBe(0);
    });

    it("いまの設定で実際に解析する局面の数を返す（解析済みの局面は数えない）", async () => {
        const { doc } = createTestStudy();
        const engine = createEngineOption();
        const { result } = renderHook(() => useHarness(doc, [engine.option]));
        expect(result.current.controller.fullTargetCount).toBe(5);

        await act(async () => {
            await result.current.controller.startFull();
        });
        await waitFor(() => expect(result.current.flushCount).toBe(1));

        expect(result.current.controller.fullTargetCount).toBe(0);
    });

    it("編集できない間（ログインが切れた）は、どの入口からも解析を始めない", async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
        const { doc, ids } = createTestStudy();
        const engine = createEngineOption();
        const onOps = vi.fn();
        const { result } = renderHook(() =>
            useHarness(doc, [engine.option], { onOps, locked: true }),
        );

        await act(async () => {
            await result.current.controller.startFull();
            await result.current.controller.startDeep(ids[1]);
        });
        await act(async () => {
            await vi.advanceTimersByTimeAsync(50);
        });

        expect(onOps).not.toHaveBeenCalled();
        expect(engine.clients()).toBe(0);
        expect(result.current.controller.mode).toBeNull();
        expect(result.current.controller.isPreparing).toBe(false);
    });

    it("解析の途中で編集できなくなったら、解析を止める", async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
        const { doc } = createTestStudy();
        const engine = createEngineOption(200);
        const { result, rerender } = renderHook(
            ({ locked }: { locked: boolean }) => useHarness(doc, [engine.option], { locked }),
            { initialProps: { locked: false } },
        );
        await act(async () => {
            await result.current.controller.startFull();
        });
        await waitFor(() => expect(result.current.controller.mode).toBe("full"));

        rerender({ locked: true });

        await waitFor(() => expect(result.current.controller.mode).toBeNull());
        const searches = engine.searches();
        await act(async () => {
            await vi.advanceTimersByTimeAsync(300);
        });
        // 残りの局面の探索は始まらない。
        expect(engine.searches()).toBe(searches);
    });

    it("始めてすぐ中止したときは、結果が 1 件も無い設定を文書に作らない", async () => {
        const { doc } = createTestStudy();
        // 探索が終わる前に中止できるよう、探索に時間のかかるエンジンにする。
        const engine = createEngineOption(500);
        const onOps = vi.fn();
        const { result } = renderHook(() => useHarness(doc, [engine.option], { onOps }));

        await act(async () => {
            await result.current.controller.startFull();
        });
        await waitFor(() => expect(result.current.controller.mode).toBe("full"));
        await act(async () => {
            await result.current.controller.cancel();
        });

        expect(result.current.controller.mode).toBeNull();
        expect(onOps).not.toHaveBeenCalled();
        expect(result.current.doc.layers).toEqual([]);
    });

    it("解析していないときに編集できなくなっても、通知を出さない（ダウンロードの確認を待っていないので、閉じるものが無い）", async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
        const { doc } = createTestStudy();
        const engine = createEngineOption();
        const onMessage = vi.fn();
        const { rerender } = renderHook(
            ({ locked }: { locked: boolean }) =>
                useHarness(doc, [engine.option], { locked, onMessage }),
            { initialProps: { locked: false } },
        );

        rerender({ locked: true });
        await act(async () => {
            await vi.advanceTimersByTimeAsync(50);
        });

        expect(onMessage.mock.calls.filter(([message]) => message !== null)).toEqual([]);
    });
    it("外部エンジンを選ぶと、評価関数を用意せずに、そのエンジンの名前の解析結果として解析する", async () => {
        const { doc, ids } = createTestStudy();
        const internal = createEngineOption();
        const externalBase = createEngineOption();
        const external: EngineOption = {
            ...externalBase.option,
            id: "ext-1",
            label: "MyEngine",
            kind: "external",
        };
        const branched = applyStudyOps(doc, [
            { type: "addMoves", parentId: ids[0], moves: ["pass", "3c3d"] },
        ]);
        const { result } = renderHook(() => useHarness(branched, [internal.option, external]));

        // 既定は内蔵エンジン。選べるエンジンとして両方が並ぶ。
        expect(result.current.controller.form.engines).toEqual([
            { id: "wasm", label: "内蔵エンジン", kind: "internal" },
            { id: "ext-1", label: "MyEngine", kind: "external" },
        ]);
        expect(result.current.controller.form.engineId).toBe("wasm");

        act(() => result.current.controller.form.onEngineIdChange("ext-1"));
        expect(result.current.controller.form.engineId).toBe("ext-1");
        expect(result.current.controller.settingsSummary.aiName).toBe("MyEngine");
        expect(result.current.controller.fullTargetCount).toBe(ids.length);

        await act(async () => {
            await result.current.controller.startFull();
        });
        await waitFor(() => expect(result.current.flushCount).toBe(1));

        const layer = result.current.doc.layers[0];
        expect(layer.display.label).toBe("MyEngine");
        // 外部エンジンは、表示名が同じ別のエンジンと混ざらないよう、登録の ID で見分ける。
        expect(layer.spec.engine).toEqual({ kind: "external", id: "ext-1" });
        expect(layer.spec.evaluation.nnueSha256).toBeNull();
        expect(Object.keys(layer.results).sort()).toEqual([...ids].sort());
        // 探索したのは外部エンジンだけ。
        expect(externalBase.searches()).toBe(5);
        expect(internal.searches()).toBe(0);
    });

    it.each([false, true])(
        "確認でエンジンを切り替えて始める（元のエンジンが読んでいる: %s）",
        async (reading) => {
            const { doc, ids } = createTestStudy();
            const internal = createManualEngineOption();
            const external = createEngineOption();
            const options: EngineOption[] = [
                internal.option,
                { ...external.option, id: "ext", label: "外部", kind: "external" },
            ];
            const onMessage = vi.fn();
            const view = render(
                <EngineSwitchWorkspace doc={doc} options={options} onMessage={onMessage} />,
            );
            if (reading) {
                fireEvent.click(view.getByText("読む"));
                await waitFor(() => expect(internal.searches()).toBe(1));
            }
            fireEvent.click(view.getByText("解析する"));
            await waitFor(() => expect(external.searches()).toBe(ids.length));
            expect(onMessage).not.toHaveBeenCalledWith(
                expect.objectContaining({ text: "解析エンジンが変わったため、解析を止めました。" }),
            );
        },
    );

    it("表示名が同じ別の外部エンジンの結果は、別の解析結果として残る", async () => {
        const { doc } = createTestStudy();
        const first = createEngineOption();
        const second = createEngineOption();
        const options: EngineOption[] = [
            { ...first.option, id: "ext-1", label: "MyEngine", kind: "external" },
            { ...second.option, id: "ext-2", label: "MyEngine", kind: "external" },
        ];
        const { result } = renderHook(() => useHarness(doc, options));

        act(() => result.current.controller.form.onEngineIdChange("ext-1"));
        await act(async () => {
            await result.current.controller.startFull();
        });
        await waitFor(() => expect(result.current.flushCount).toBe(1));

        act(() => result.current.controller.form.onEngineIdChange("ext-2"));
        // 2 つ目のエンジンでは、まだ 1 局面も解析していない。
        expect(result.current.controller.fullTargetCount).toBe(5);
        await act(async () => {
            await result.current.controller.startFull();
        });
        await waitFor(() => expect(result.current.flushCount).toBe(2));

        expect(
            result.current.doc.layers.map(
                (layer) =>
                    layer.spec.version === 2 &&
                    layer.spec.engine.kind === "external" &&
                    layer.spec.engine.id,
            ),
        ).toEqual(["ext-1", "ext-2"]);
        expect(first.searches()).toBe(5);
        expect(second.searches()).toBe(5);
    });
});

describe("isStudyLayerOfSelectedAi", () => {
    const meta = (overrides: Partial<NnueMeta>): NnueMeta =>
        ({
            id: "nnue-a",
            displayName: "RAMU",
            originalFileName: "ramu.nnue",
            size: 1,
            contentHashSha256: "a".repeat(64),
            source: "preset",
            presetKey: "ramu",
            fvScale: 24,
            createdAt: 1,
            ...overrides,
        }) as NnueMeta;
    const layerOf = (sha256: string, fvScale = 24, presetKey?: string) => ({
        display: { label: "RAMU・1 秒", ...(presetKey ? { presetKey } : {}) },
        spec: buildStudyLayerSpec({
            engine: { kind: "wasm", name: "rshogi", version: "0.8.1" },
            appVersion: "0.0.0",
            nnue: { sha256, fvScale },
            limits: { timeMs: 1000, depth: 15 },
            multiPv: 1,
        }),
    });

    it("プリセットは、同じプリセットのいちばん新しい評価関数で作った結果だけを一致とみなす", () => {
        const list = [
            meta({ id: "old", contentHashSha256: "a".repeat(64), createdAt: 1 }),
            meta({ id: "new", contentHashSha256: "B".repeat(64), createdAt: 2 }),
        ];
        const selection = { presetKey: "ramu", nnueId: null };
        expect(isStudyLayerOfSelectedAi(layerOf("a".repeat(64)), selection, list)).toBe(false);
        expect(isStudyLayerOfSelectedAi(layerOf("b".repeat(64)), selection, list)).toBe(true);

        // 古い版を後から保存していても、対局と同じく新しい版を選ぶ。
        list[0] = { ...list[0], releasedAt: "2025-01-01", createdAt: 3 };
        list[1] = { ...list[1], releasedAt: "2026-01-01" };
        expect(isStudyLayerOfSelectedAi(layerOf("a".repeat(64)), selection, list)).toBe(false);
        expect(isStudyLayerOfSelectedAi(layerOf("b".repeat(64)), selection, list)).toBe(true);
    });

    it("未取得のプリセットを表示名やキーだけで同じ AI と見なさない", () => {
        const selection = { presetKey: "ramu", nnueId: null };
        expect(isStudyLayerOfSelectedAi(layerOf("a".repeat(64), 24, "ramu"), selection, [])).toBe(
            false,
        );
        expect(isStudyLayerOfSelectedAi(layerOf("a".repeat(64), 24, "other"), selection, [])).toBe(
            false,
        );
    });

    it("自分で足した評価関数は、ハッシュと FV_SCALE が同じ結果だけを一致とみなし、情報が無ければ一致としない", () => {
        const list = [meta({ id: "mine", presetKey: undefined, source: "user-uploaded" })];
        const selection = { presetKey: null, nnueId: "mine" };
        expect(isStudyLayerOfSelectedAi(layerOf("a".repeat(64)), selection, list)).toBe(true);
        expect(isStudyLayerOfSelectedAi(layerOf("a".repeat(64), 16), selection, list)).toBe(false);
        expect(isStudyLayerOfSelectedAi(layerOf("c".repeat(64)), selection, list)).toBe(false);
        expect(isStudyLayerOfSelectedAi(layerOf("a".repeat(64)), selection, [])).toBe(false);
    });

    it("進み具合の係数や LayerStacks の振り分けが違う結果は一致とみなさない", () => {
        const layerStacks = { bucketMode: "progresskpabs" as const, progressBuckets: 8 };
        const base = meta({
            id: "ls",
            presetKey: undefined,
            progressCoefficientsSha256: "d".repeat(64),
            layerStacks,
        });
        const selection = { presetKey: null, nnueId: "ls" };
        const layerWith = (evaluation: {
            progressSha256?: string;
            layerStacks?: { bucketMode: "progresskpabs" | "kingrank9"; progressBuckets?: number };
        }) => ({
            display: { label: "RAMU・1 秒" },
            spec: buildStudyLayerSpec({
                engine: { kind: "wasm", name: "rshogi", version: "0.8.1" },
                appVersion: "0.0.0",
                nnue: { sha256: "a".repeat(64), fvScale: 24, ...evaluation },
                limits: { timeMs: 1000, depth: 15 },
                multiPv: 1,
            }),
        });
        const same = { progressSha256: "d".repeat(64), layerStacks };
        expect(isStudyLayerOfSelectedAi(layerWith(same), selection, [base])).toBe(true);
        expect(
            isStudyLayerOfSelectedAi(
                layerWith({ ...same, progressSha256: "e".repeat(64) }),
                selection,
                [base],
            ),
        ).toBe(false);
        expect(
            isStudyLayerOfSelectedAi(
                layerWith({ ...same, layerStacks: { bucketMode: "kingrank9" } }),
                selection,
                [base],
            ),
        ).toBe(false);
        expect(
            isStudyLayerOfSelectedAi(
                layerWith({ ...same, layerStacks: { ...layerStacks, progressBuckets: 16 } }),
                selection,
                [base],
            ),
        ).toBe(false);
    });

    it("評価関数の一覧を読み込んでいる間は、プリセットが端末に無いとはみなさない", () => {
        const selection = { presetKey: "ramu", nnueId: null };
        expect(
            isStudyLayerOfSelectedAi(layerOf("a".repeat(64), 24, "ramu"), selection, [], true),
        ).toBe(false);
    });

    it("簡易 AI は、評価関数を使わずに作った結果だけを一致とみなす", () => {
        const selection = { presetKey: null, nnueId: null };
        expect(isStudyLayerOfSelectedAi(layerOf("a".repeat(64)), selection, [])).toBe(false);
    });
});
