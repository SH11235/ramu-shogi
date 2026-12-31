import {
    createNnueHold,
    EngineOperationError,
    type EngineOperationNotice,
    inspectNnueHeader,
} from "@shogi/app-core";
import type {
    EngineBackendStatus,
    EngineClient,
    EngineErrorCode,
    EngineEvent,
    EngineEventHandler,
    EngineInitOptions,
    EngineStopMode,
    LayerStacksOptions,
    LoadPositionOptions,
    MateClient,
    MateLine,
    MateMode,
    MateOutcome,
    MateParams,
    MateProgress,
    SearchHandle,
    SearchParams,
    ThreadInfo,
} from "@shogi/engine-client";
import { createMockEngineClient } from "@shogi/engine-client";
import initWasmModule from "../pkg/engine_wasm.js";
import { createAnalysisBridge } from "./analysisBridge";
import type { AnalysisCommand, AnalysisMessage } from "./analysisProtocol";
import { createDenseMiniWorker, createDenseWorker } from "./denseWorker";
import type { MateCommand, MateMessage } from "./mateProtocol";

import { loadNnueContentHash, loadNnueHeader } from "./nnue/indexed-db";

type WasmModuleSource = WebAssembly.Module | ArrayBuffer | Uint8Array | string | URL;

interface WasmEngineInitOptions extends EngineInitOptions {
    /**
     * Optional preloaded wasm module or URL. When omitted, the worker is expected to fetch it.
     */
    wasmModule?: WasmModuleSource;
    /**
     * Optional transposition table size (in MB).
     */
    ttSizeMb?: number;
    /**
     * Optional default MultiPV value applied on init.
     */
    multiPv?: number;
    /** 探索の途中経過を出し始めるメインスレッドの局面数。省略すると端末の種類から決める。 */
    updateMinNodes?: number;
}

interface WasmEngineClientOptions {
    /** 簡易 AI の研究画面を行き来するときだけ、破棄済みの Worker を短時間再利用する。 */
    reuseStudyWorker?: boolean;
    stopMode?: EngineStopMode;
    /**
     * Optional Worker factory. Receives the desired worker kind.
     */
    workerFactory?: (kind: WorkerKind) => Worker;
    useMock?: boolean;
    /**
     * Emit warning events to console for developers.
     */
    logWarningsToConsole?: boolean;
    /**
     * Default init() options applied when callers omit init params.
     */
    defaultInitOptions?: WasmEngineInitOptions;
}

type WorkerKind = "single" | "threaded";

type BackendKind = WorkerKind | "mock" | "error";

/**
 * エラーメッセージからエラーコードを推測する
 */
function classifyErrorCode(error: unknown): EngineErrorCode {
    const message =
        error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();

    // ネットワーク関連エラー
    if (
        message.includes("fetch") ||
        message.includes("network") ||
        message.includes("failed to load") ||
        message.includes("networkerror") ||
        message.includes("cors") ||
        message.includes("not found") ||
        message.includes("404")
    ) {
        return "WASM_NETWORK_ERROR";
    }

    // メモリ関連エラー
    if (
        message.includes("memory") ||
        message.includes("out of memory") ||
        message.includes("oom") ||
        message.includes("allocation") ||
        message.includes("sharedarraybuffer")
    ) {
        return "WASM_MEMORY_ERROR";
    }

    // Worker生成エラー
    if (
        message.includes("worker") ||
        message.includes("spawn") ||
        message.includes("create worker")
    ) {
        return "WASM_WORKER_SPAWN_ERROR";
    }

    // タイムアウト
    if (message.includes("timeout") || message.includes("timed out")) {
        return "WASM_INIT_TIMEOUT";
    }

    // デフォルト
    return "WASM_INIT_FAILED";
}

/**
 * Rust の panic は wasm では `unreachable` トラップになり、以降その wasm
 * インスタンスは全操作が失敗する不可逆状態になる。JS 側にはメッセージ経由で
 * `RuntimeError: unreachable` として届くため、これを検知して worker ごと
 * 作り直す判定に使う。単語単体では「到達不能」を語るカスタムメッセージや
 * wasm 無関係の RuntimeError と衝突するため、両方を含む場合のみ panic 扱い。
 */
function isWasmPanic(message: string): boolean {
    const lower = message.toLowerCase();
    return lower.includes("runtimeerror") && lower.includes("unreachable");
}

const MATE_MODES: readonly MateMode[] = ["Speed", "Power"];
/** wasm 側の置換表の上限 (スレッド版の線形メモリは 2 GiB) */
const MAX_MATE_HASH_MB = 1024;
const MAX_MATE_THREADS = 512;

/** 0 以上の安全な整数に切り捨てる (worker に送る前に確かめ、不正な値をエンジンのエラーにしない) */
function nonNegativeInteger(name: string, value: number | undefined): number | undefined {
    if (value === undefined) return undefined;
    if (
        typeof value !== "number" ||
        !Number.isFinite(value) ||
        value < 0 ||
        value > Number.MAX_SAFE_INTEGER
    ) {
        throw new RangeError(`${name} は 0 以上 ${Number.MAX_SAFE_INTEGER} 以下で指定してください`);
    }
    return Math.floor(value);
}

function normalizeMateParams(params: MateParams): MateParams {
    if (params.mode !== undefined && !MATE_MODES.includes(params.mode)) {
        throw new RangeError(`未知の詰み探索のモードです: ${String(params.mode)}`);
    }
    if (params.shortest !== undefined && params.shortest !== "tsume") {
        throw new RangeError(`未知の最短手順の求め方です: ${String(params.shortest)}`);
    }
    const threads = nonNegativeInteger("threads", params.threads);
    const hashMb = nonNegativeInteger("hashMb", params.hashMb);
    return {
        mode: params.mode,
        threads: Math.min(MAX_MATE_THREADS, Math.max(1, threads ?? 1)),
        hashMb: hashMb === undefined ? undefined : Math.min(MAX_MATE_HASH_MB, Math.max(1, hashMb)),
        timeMs: nonNegativeInteger("timeMs", params.timeMs),
        nodes: nonNegativeInteger("nodes", params.nodes),
        shortest: params.shortest,
    };
}

/**
 * NNUE ロード元の種別
 */
type NnueLoadSource =
    | { type: "idb"; id: string } // IndexedDB から
    | { type: "url"; url: string } // URL から fetch
    | { type: "bytes"; bytes: Uint8Array }; // 直接バイト列（transferable）

type WorkerCommand =
    | { type: "bookEngineInfo"; requestId?: string }
    | AnalysisCommand
    | MateCommand
    | {
          type: "init";
          opts?: WasmEngineInitOptions;
          wasmModule?: WasmModuleSource;
          defaultModule?: WebAssembly.Module | true;
          requestId?: string;
      }
    | {
          type: "loadPosition";
          sfen: string;
          moves?: string[];
          passRights?: { sente: number; gote: number };
          requestId?: string;
      }
    | { type: "applyMoves"; moves: string[]; requestId?: string }
    | { type: "search"; params: SearchParams; requestId?: string }
    | { type: "stop"; requestId?: string }
    | { type: "dispose"; requestId?: string }
    | { type: "setOption"; name: string; value: string | number | boolean; requestId?: string }
    | {
          type: "loadNnue";
          source: NnueLoadSource;
          layerStacks?: LayerStacksOptions;
          requestId?: string;
      };

type WorkerCommandPayload =
    | { type: "bookEngineInfo" }
    | { type: "releaseAnalysis" }
    | {
          type: "init";
          opts?: WasmEngineInitOptions;
          wasmModule?: WasmModuleSource;
          defaultModule?: WebAssembly.Module | true;
      }
    | {
          type: "loadPosition";
          sfen: string;
          moves?: string[];
          passRights?: { sente: number; gote: number };
      }
    | { type: "applyMoves"; moves: string[] }
    | { type: "search"; params: SearchParams }
    | { type: "stop" }
    | { type: "dispose" }
    | { type: "setOption"; name: string; value: string | number | boolean }
    | { type: "loadNnue"; source: NnueLoadSource; layerStacks?: LayerStacksOptions };

type WorkerAck = { type: "ack"; requestId: string; error?: string };

type WorkerMessage =
    | { type: "compiledDefault"; module: WebAssembly.Module }
    | { type: "bookEngineInfo"; sha256: string; options: Record<string, string> }
    | { type: "event"; payload: EngineEvent }
    | { type: "events"; payload: EngineEvent[] }
    | WorkerAck
    | { type: "searchFailed" }
    | { type: "nnueLoadProgress"; loaded: number; total: number }
    | { type: "nnueLoaded"; size: number };

// 標準版のコードだけを各 1 個保持する。局面・評価関数・線形メモリは共有しない。
const compiledDefaults = new Map<WorkerKind, WebAssembly.Module>();

// 一度に 1 個だけ。dispose の応答までは貸さず、次の利用者も必ず init から始める。
// Rust 側の局面・置換表は dispose で解放され、同じスレッド数のプールだけ再利用できる。
let idleStudyWorker: { threads: number; take: () => Worker | null; discard: () => void } | null =
    null;

function retireStudyWorker(worker: Worker, threads: number, requestId: string) {
    idleStudyWorker?.discard();
    let ready = false;
    let timer = setTimeout(discard, 500);
    function detach() {
        clearTimeout(timer);
        document.removeEventListener("visibilitychange", discard);
        worker.onmessage = null;
        worker.onerror = null;
        idleStudyWorker = null;
    }
    function discard() {
        detach();
        worker.terminate();
    }
    idleStudyWorker = {
        threads,
        discard,
        take() {
            if (!ready) return null;
            detach();
            return worker;
        },
    };
    document.addEventListener("visibilitychange", discard);
    worker.onerror = discard;
    worker.onmessage = ({ data }) => {
        if (data.type !== "ack" || data.requestId !== requestId || data.error) {
            discard();
            return;
        }
        ready = true;
        clearTimeout(timer);
        timer = setTimeout(discard, 5000);
    };
    try {
        worker.postMessage({ type: "dispose", requestId });
    } catch {
        discard();
    }
}

function defaultWorkerFactory(kind: WorkerKind): Worker {
    // IMPORTANT: Vite requires `new URL(..., import.meta.url)` to be used directly
    // inside `new Worker()` call for proper bundling. Pre-generating the URL
    // as a variable prevents Vite from recognizing it as a Worker entry point.
    //
    // Worker selection is based on crossOriginIsolated availability:
    // - GH Pages (no COOP/COEP headers): crossOriginIsolated=false → kind="single"
    // - Local dev with headers: crossOriginIsolated=true → kind="threaded" (if threads>1)
    if (kind === "threaded") {
        return new Worker(new URL("./engine.worker.threaded.js", import.meta.url), {
            type: "module",
        });
    }
    return new Worker(new URL("./engine.worker.single.js", import.meta.url), { type: "module" });
}

// The exact RAMU model measured on the universal build at Threads=1. Do
// not generalize its performance to other networks or threaded modules.
const measuredRamuSha256 = "fc3a86ab393d054c915db41882ed4b09e8a1c46086ff3e0d8a6ee49ca78190de";
const relaxedWasmUrl = new URL("../pkg/engine_wasm_relaxed_bg.wasm", import.meta.url).toString();
const relaxedThreadedWasmUrl = new URL(
    "../pkg-threaded/engine_wasm_relaxed_bg.wasm",
    import.meta.url,
).toString();

// (func (param v128 v128 v128) (result v128) local.get 0 local.get 1
// local.get 2 i32x4.relaxed_dot_i8x16_i7x16_add)
function supportsRelaxedSimd(): boolean {
    try {
        return WebAssembly.validate(
            new Uint8Array([
                0, 97, 115, 109, 1, 0, 0, 0, 1, 8, 1, 96, 3, 123, 123, 123, 1, 123, 3, 2, 1, 0, 10,
                13, 1, 11, 0, 32, 0, 32, 1, 32, 2, 253, 147, 2, 11,
            ]),
        );
    } catch {
        return false;
    }
}

// Factory identity distinguishes model editions without adding a duplicate
// Vite worker chunk. The generated JS/wasm ABI is checked at build time.
function relaxedWorkerFactory(kind: WorkerKind): Worker {
    return defaultWorkerFactory(kind);
}

function collectTransfers(command: WorkerCommand): Transferable[] {
    if (command.type === "init" && command.wasmModule) {
        if (command.wasmModule instanceof ArrayBuffer) {
            return [command.wasmModule];
        }
        if (command.wasmModule instanceof Uint8Array) {
            return [command.wasmModule.buffer];
        }
    }
    if (command.type === "loadNnue" && command.source.type === "bytes") {
        return [command.source.bytes.buffer];
    }
    return [];
}

function rememberInitOpts(opts?: WasmEngineInitOptions): WasmEngineInitOptions | undefined {
    if (!opts) return undefined;
    const { wasmModule, ...rest } = opts;
    if (!Object.hasOwn(opts, "wasmModule")) {
        return { ...rest };
    }
    if (wasmModule instanceof ArrayBuffer || wasmModule instanceof Uint8Array) {
        return { ...rest, wasmModule: undefined };
    }
    return { ...rest, wasmModule };
}

let wasmModuleReady: Promise<void> | null = null;

/**
 * メインスレッドで `ensureWasmModule` が fetch する wasm アセットの URL。
 * Vite が content-hash 付きの実 URL に書き換える。stale デプロイ検知で「この
 * アセットが 404 か」を直接確認するため app 層へ公開する。
 */
export const defaultWasmModuleUrl: URL = new URL("../pkg/engine_wasm_bg.wasm", import.meta.url);

export const ensureWasmModule = (wasmModule?: WasmModuleSource): Promise<void> => {
    if (!wasmModuleReady) {
        const moduleOrPath = wasmModule ?? defaultWasmModuleUrl;
        wasmModuleReady = initWasmModule({ module_or_path: moduleOrPath }).then(
            () => undefined,
            (error: unknown) => {
                // 取得の失敗は一時的なことがあるので、次に呼ばれたらやり直す
                wasmModuleReady = null;
                throw error;
            },
        );
    }
    return wasmModuleReady;
};

const MSG_COOPERATIVE_STOP_NOT_SUPPORTED =
    "cooperative stop is not yet supported for wasm; falling back to terminate";
const DEFAULT_WORKER_TIMEOUT_MS = 30_000; // Worker リクエストのタイムアウト（30秒）

// Maximum threads for wasm: limited by browser implementation and memory constraints.
// - Higher values may cause memory allocation failures or performance degradation
// - Developer override: allow up to 32
// 30 workers は 2 GiB の線形メモリ上限を超える。実ブラウザ検証の対応上限。
const MAX_WASM_THREADS = 8;

/**
 * 端末のメモリから決めるスレッド数の上限。探索スレッドは 1 本ごとに履歴表を持ち、約 100MB を使う
 * （評価関数と置換表はスレッドで共有する）。AI 対 AI では 2 つのエンジンが同時に動くので、
 * スマホでは 2 本までにする。`deviceMemory`（GB、Chromium だけが返す）が分かればそれも使う。
 */
export function memoryThreadCap(device: {
    deviceMemoryGb?: number;
    coarsePointer: boolean;
}): number {
    const memory = device.deviceMemoryGb;
    if (device.coarsePointer) {
        if (memory === undefined) return 2;
        return memory <= 3 ? 1 : memory < 6 ? 2 : 4;
    }
    if (memory === undefined) return MAX_WASM_THREADS;
    return memory <= 2 ? 1 : memory <= 4 ? 2 : MAX_WASM_THREADS;
}

/**
 * 研究ノートの「この局面の読み」の置換表の大きさ（MB）。止めるまで 1 局面を読み続けるので、全体の解析・対局
 * （既定 64 MB）より大きくする。メモリの少ない端末とスマートフォンは既定のままにする。`deviceMemory` は
 * Chromium だけが返し、8 で頭打ちになる。
 */
export function studyReadingHashMb(device: {
    deviceMemoryGb?: number;
    coarsePointer: boolean;
}): number {
    const memory = device.deviceMemoryGb;
    if (memory === undefined) return device.coarsePointer ? 64 : 256;
    return memory >= 8 ? 256 : 64;
}

/** この端末での、研究ノートの「この局面の読み」の置換表の大きさ（MB）。 */
export function getStudyReadingHashMb(): number {
    return studyReadingHashMb({
        deviceMemoryGb: readDeviceMemoryGb(),
        coarsePointer: isCoarsePointer(),
    });
}

const readDeviceMemoryGb = (): number | undefined => {
    if (typeof navigator === "undefined") return undefined;
    const value = (navigator as Navigator & { deviceMemory?: unknown }).deviceMemory;
    return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined;
};

let coarsePointerAtStart: boolean | null = null;

/**
 * 最初に見た値を使い続ける（途中でマウスをつないで pointer が変わっても、画面の選択肢と
 * 実際のスレッド数がずれないように）。
 */
const isCoarsePointer = (): boolean => {
    coarsePointerAtStart ??=
        typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
    return coarsePointerAtStart;
};

/** 探索の途中経過（局面数・いま調べている手・本ごとの値）を出し始めるメインスレッドの局面数（PC）。 */
const SEARCH_UPDATE_MIN_NODES_PC = 5_000_000;
/** 同じく、スマートフォン。PC より局面数を読む速さが遅いので、早めに出し始める。 */
const SEARCH_UPDATE_MIN_NODES_PHONE = 2_000_000;

/** 探索の途中経過を出し始める局面数を、端末の種類で決める。 */
export function searchUpdateMinNodes(device: { coarsePointer: boolean }): number {
    return device.coarsePointer ? SEARCH_UPDATE_MIN_NODES_PHONE : SEARCH_UPDATE_MIN_NODES_PC;
}

/** この端末で wasm エンジンが使えるスレッド数の上限（スレッドを使えない環境では 1）。 */
export function getWasmMaxThreads(): number {
    if (typeof crossOriginIsolated === "undefined" || !crossOriginIsolated) return 1;
    if (typeof SharedArrayBuffer === "undefined") return 1;
    return threadCapForDevice();
}

/** スレッドが使えるときの上限: 実装の上限・コア数・メモリの小さいほう。 */
const threadCapForDevice = (): number => {
    const hc =
        typeof navigator !== "undefined" && Number.isFinite(navigator.hardwareConcurrency)
            ? Math.max(1, Math.trunc(navigator.hardwareConcurrency))
            : 1;
    const memoryCap = memoryThreadCap({
        deviceMemoryGb: readDeviceMemoryGb(),
        coarsePointer: isCoarsePointer(),
    });
    return Math.min(MAX_WASM_THREADS, hc, memoryCap);
};

/**
 * NNUE ロード進捗イベント
 */
interface NnueLoadProgressEvent {
    type: "progress";
    loaded: number;
    total: number;
}

/**
 * NNUE ロード完了イベント
 */
interface NnueLoadedEvent {
    type: "loaded";
    size: number;
}

/**
 * NNUE ロードイベント
 */
type NnueLoadEvent = NnueLoadProgressEvent | NnueLoadedEvent;

/**
 * NNUE ロードイベントハンドラー
 */
type NnueLoadEventHandler = (event: NnueLoadEvent) => void;

/**
 * Wasm エンジンクライアントの拡張インターフェース
 * NNUE ロード進捗の購読機能を追加
 */
interface WasmEngineClient extends EngineClient {
    /**
     * NNUE ロードイベントを購読
     * @param handler イベントハンドラー
     * @returns 購読解除関数
     */
    subscribeNnueLoad(handler: NnueLoadEventHandler): () => void;
}

export function createWasmEngineClient(options: WasmEngineClientOptions = {}): WasmEngineClient {
    // NOTE: stopMode のデフォルトは "terminate"。"cooperative" は未実装のため内部で terminate にフォールバックする。
    const stopMode: EngineStopMode = options.stopMode ?? "terminate";
    const mock = createMockEngineClient();
    const listeners = new Set<EngineEventHandler>();
    const nnueLoadListeners = new Set<NnueLoadEventHandler>();
    const logWarningsToConsole = options.logWarningsToConsole ?? false;

    let backend: BackendKind = options.useMock ? "mock" : "single";
    let worker: Worker | null = null;
    let workerGen = 0;
    let reusableThreads: number | null = null;
    let acceptedFactory = defaultWorkerFactory;
    let relaxedDisabled = false;
    let activeRelaxed = false;
    // Transferable buffers are deliberately not retained by rememberInitOpts,
    // but the caller's explicit override must still suppress auto-selection.
    let explicitWasmModuleConfigured = options.defaultInitOptions?.wasmModule !== undefined;
    /** 送った通常探索のうち終わっていない数 (探索は 1 回ごとに bestmove か searchFailed を 1 回返す) */
    let normalSearches = 0;
    let initialized = false;
    let initInFlight: Promise<void> | null = null;
    let lastInitOpts: WasmEngineInitOptions | undefined = rememberInitOpts(
        options.defaultInitOptions,
    );
    let lastPosition: {
        sfen: string;
        moves: string[];
        passRights?: { sente: number; gote: number };
    } | null = null;
    let bookInfo: Extract<WorkerMessage, { type: "bookEngineInfo" }> | undefined;
    let threadedDisabled = false;
    let activeThreads: number | null = null;

    // NNUE の読み込みは駒得評価を解除する。Worker を作り直すときは MaterialLevel と
    // NNUE を含め、設定ごとに最後に受け付けたコマンドを、その順で送り直す。
    type Setting = Extract<WorkerCommandPayload, { type: "setOption" | "loadNnue" }>;
    const nnueKey = Symbol("loadNnue");
    const acceptedSettings = new Map<string | symbol, Setting>();
    const rememberSetting = (command: Setting) => {
        const key = command.type === "loadNnue" ? nnueKey : command.name;
        acceptedSettings.delete(key);
        acceptedSettings.set(key, command);
    };
    /** 使っている評価関数。Worker を作り直すたびに読み直すので、使い終わるまで整理で消させない。 */
    const nnueHold = createNnueHold(globalThis.navigator?.locks);
    const warnedReasons = new Set<string>();

    const emitNnueLoad = (event: NnueLoadEvent) => {
        for (const handler of nnueLoadListeners) {
            handler(event);
        }
    };

    const emit = (event: EngineEvent) => {
        if (event.type === "bestmove") normalSearches = Math.max(0, normalSearches - 1);
        if (event.type === "error" && event.severity !== "warning") {
            lastPosition = null;
        }
        for (const handler of listeners) {
            handler(event);
        }
    };

    const isPanicEvent = (event: EngineEvent): boolean =>
        event.type === "error" && event.severity !== "warning" && isWasmPanic(event.message);

    const emitWarn = (code: EngineErrorCode, message: string) => {
        if (warnedReasons.has(code)) return;
        warnedReasons.add(code);
        if (logWarningsToConsole && typeof console !== "undefined") {
            console.warn(`[engine-wasm] ${code}: ${message}`);
        }
        emit({ type: "error", message, severity: "warning", code });
    };

    const emitError = (
        code: EngineErrorCode,
        message: string,
        operationNotice?: EngineOperationNotice,
    ) => {
        emit({
            type: "error",
            message,
            severity: "error",
            code,
            ...(operationNotice && { operationNotice }),
        });
    };

    const pendingAcks = new Map<string, { resolve: () => void; reject: (error: Error) => void }>();

    /** 結果待ちの詰み探索 (worker を作り直すと失敗させる) */
    const pendingMates = new Map<
        string,
        {
            resolve: (outcome: MateOutcome) => void;
            reject: (error: Error) => void;
            onProgress?: (progress: MateProgress) => void;
            onLine?: (line: MateLine) => void;
        }
    >();

    const rejectAllPending = (error: unknown) => {
        const err = error instanceof Error ? error : new Error(String(error));
        for (const pending of pendingAcks.values()) {
            pending.reject(err);
        }
        pendingAcks.clear();
        for (const pending of pendingMates.values()) {
            pending.reject(err);
        }
        pendingMates.clear();
    };

    /** 準備中 (エンジンの初期化待ち) の詰み探索を始めたときの cancelEpoch。取り消されたら busy に数えない */
    let mateStartingEpoch: number | null = null;
    /** 準備中 (エンジンの初期化待ち) の通常探索の数。呼び出しごとに自分の分だけ増減する */
    let searchesStarting = 0;
    /** stop / dispose / reset のたびに進める。準備中の詰み探索はこれが変わったら送らない */
    let cancelEpoch = 0;
    const mateBusy = () => mateStartingEpoch === cancelEpoch || pendingMates.size > 0;

    /** 解析・詰み探索の最中は、ほかの操作をすぐ失敗させる (待たせると後ろの操作がタイムアウトし、worker の状態とずれる) */
    const assertIdle = () => {
        if (analysisBridge.busy()) throw new EngineOperationError("analysisBusy");
        if (mateBusy())
            throw new EngineOperationError("mateBusy", "詰み探索が終わってから操作してください");
    };

    const receiveMate = (message: MateMessage) => {
        const pending = pendingMates.get(message.requestId);
        if (!pending) return;
        switch (message.type) {
            case "mateProgress":
                pending.onProgress?.(message.progress);
                return;
            case "mateLine":
                pending.onLine?.(message.line);
                return;
            case "mateFinished":
                pendingMates.delete(message.requestId);
                pending.resolve(message.outcome);
                return;
            case "mateError":
                pendingMates.delete(message.requestId);
                // 呼び出し側が失敗を受けて次の操作を投げる前に、壊れた worker の作り直しを始める
                if (isWasmPanic(message.message)) recoverFromPanic();
                pending.reject(new Error(message.message));
                return;
        }
    };

    const createRequestId = (): string => {
        if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
            return (crypto as { randomUUID: () => string }).randomUUID();
        }
        return `${Date.now()}-${Math.random()}`;
    };

    let mockUnsubscribe: (() => void) | null = null;

    const attachMock = () => {
        if (mockUnsubscribe) return;
        mockUnsubscribe = mock.subscribe(emit);
    };

    const detachMock = () => {
        if (!mockUnsubscribe) return;
        mockUnsubscribe();
        mockUnsubscribe = null;
    };

    if (backend === "mock") {
        attachMock();
    }

    const normalizeOptionName = (name: string) => {
        if (name.toLowerCase() === "threads") return "Threads";
        // エンジンは Hash を USI_Hash の別名として扱うので、送り直すときに古い方が勝たないよう 1 つにまとめる
        if (name === "Hash") return "USI_Hash";
        return name;
    };

    const mergeInitOptions = (opts?: WasmEngineInitOptions) => {
        if (!opts) return;
        if (Object.hasOwn(opts, "wasmModule"))
            explicitWasmModuleConfigured = opts.wasmModule !== undefined;
        const preserved = rememberInitOpts(opts);
        if (!preserved) return;
        const next: WasmEngineInitOptions = { ...lastInitOpts, ...preserved };
        if (!Object.hasOwn(opts, "wasmModule") && lastInitOpts?.wasmModule) {
            next.wasmModule = lastInitOpts.wasmModule;
        }
        lastInitOpts = next;
    };

    /** エンジンの解釈 (packages/rust-core/shared/engine_options.rs) と同じく、負の数・整数でない値は断る */
    const parseThreadsOption = (value: string | number | boolean): number => {
        const parsed =
            typeof value === "number"
                ? value
                : typeof value === "string" && /^[+-]?\d+$/.test(value)
                  ? Number(value)
                  : Number.NaN;
        if (!Number.isSafeInteger(parsed) || parsed < 0) {
            throw new RangeError(`Threads expects a non-negative integer, got ${String(value)}`);
        }
        return Math.max(1, parsed);
    };

    const parseThreadsValue = (value: unknown): number | undefined => {
        if (typeof value === "number" && Number.isFinite(value)) {
            return Math.trunc(value);
        }
        if (typeof value === "string" && value.trim() !== "") {
            const parsed = Number(value);
            if (Number.isFinite(parsed)) {
                return Math.trunc(parsed);
            }
        }
        return undefined;
    };

    const getIncrementalMoves = (prev: string[], next: string[]): string[] | null => {
        if (prev.length > next.length) return null;
        for (let i = 0; i < prev.length; i += 1) {
            if (prev[i] !== next[i]) return null;
        }
        return next.slice(prev.length);
    };

    const getThreadedAvailability = () => {
        if (threadedDisabled) return false;
        if (typeof crossOriginIsolated === "undefined" || !crossOriginIsolated) return false;
        if (typeof SharedArrayBuffer === "undefined") return false;
        return true;
    };

    const computeEffectiveThreads = (requested?: number) => {
        const desired = parseThreadsValue(requested) ?? 1;
        const threadedAvailable = getThreadedAvailability();
        if (!threadedAvailable) {
            if (desired > 1 && !threadedDisabled) {
                emitWarn(
                    "WASM_THREADS_UNAVAILABLE",
                    "Wasm threads unavailable (crossOriginIsolated=false or SharedArrayBuffer unsupported); falling back to single-threaded engine.",
                );
            }
            return { effective: 1, threadedAvailable: false };
        }
        const max = Math.max(1, threadCapForDevice());
        let effective = desired;
        if (effective < 1) effective = 1;
        if (effective > max) effective = max;
        if (desired !== effective && requested !== undefined) {
            emitWarn(
                "WASM_THREADS_CLAMPED",
                `Threads requested=${desired} exceeds max=${max}; using ${effective}.`,
            );
        }
        return { effective, threadedAvailable: true };
    };

    const shouldUseThreadedWorker = () => getThreadedAvailability();

    const postToWorker = (command: WorkerCommand) => {
        if (!worker) {
            throw new Error("Wasm engine worker is not initialized");
        }
        const transfer = collectTransfers(command);
        if (transfer.length > 0) {
            worker.postMessage(command, transfer);
        } else {
            worker.postMessage(command);
        }
    };

    const postToWorkerAwait = async (
        command: WorkerCommandPayload,
        timeoutMs = DEFAULT_WORKER_TIMEOUT_MS,
    ): Promise<void> => {
        if (!worker) {
            throw new Error("Wasm engine worker is not initialized");
        }
        // モデルやグローバルな評価設定は init だけでは元に戻らない。失敗した場合も含めて対象外にする。
        if (
            command.type === "loadNnue" ||
            (command.type === "setOption" &&
                !["MaterialLevel", "MultiPV", "USI_Hash"].includes(command.name)) ||
            (command.type === "init" &&
                (command.opts?.modelUri ||
                    command.opts?.nnuePath ||
                    command.wasmModule ||
                    command.opts?.threads !== reusableThreads))
        )
            reusableThreads = null;
        const requestId = createRequestId();
        return new Promise<void>((resolve, reject) => {
            const timeoutId =
                timeoutMs > 0
                    ? setTimeout(() => {
                          const pending = pendingAcks.get(requestId);
                          if (!pending) return;
                          pendingAcks.delete(requestId);
                          pending.reject(new Error(`Worker request timed out: ${command.type}`));
                      }, timeoutMs)
                    : null;

            pendingAcks.set(requestId, {
                resolve: () => {
                    if (timeoutId) clearTimeout(timeoutId);
                    resolve();
                },
                reject: (error) => {
                    if (timeoutId) clearTimeout(timeoutId);
                    reject(error);
                },
            });

            try {
                postToWorker({ ...command, requestId } as WorkerCommand);
            } catch (error) {
                pendingAcks.delete(requestId);
                if (timeoutId) clearTimeout(timeoutId);
                reject(error instanceof Error ? error : new Error(String(error)));
            }
        });
    };

    const replaceWorker = (reason: string) => {
        normalSearches = 0;
        reusableThreads = null;
        if (worker) {
            try {
                worker.terminate();
            } catch {
                // ignore terminate errors
            }
            worker = null;
        }
        workerGen += 1;
        initialized = false;
        activeThreads = null;
        activeRelaxed = false;
        analysisBridge.invalidate(reason);
        rejectAllPending(new Error(reason));
    };

    const enterErrorState = (
        message: string,
        code: EngineErrorCode,
        operationNotice?: EngineOperationNotice,
    ) => {
        replaceWorker("engine worker is unavailable");
        initInFlight = null;
        backend = "error";
        emitError(code, message, operationNotice);
        // Do not attach mock - engine is in error state
    };

    const spawnWorker = (
        kind: WorkerKind,
        forceReplace: boolean,
        factory: typeof defaultWorkerFactory,
        studyThreads: number | null,
    ) => {
        if (backend === "mock" || backend === "error") return;
        if (!forceReplace && worker && backend === kind) return;

        if (forceReplace || worker || backend !== kind) {
            replaceWorker("worker replaced");
        }
        backend = kind;

        const gen = workerGen;
        // 生成失敗も初期化側で扱い、threaded から single への復旧を先に試す。
        bookInfo = undefined;
        reusableThreads = studyThreads;
        if (
            options.reuseStudyWorker &&
            idleStudyWorker &&
            idleStudyWorker.threads !== studyThreads
        ) {
            idleStudyWorker.discard();
        }
        const idle =
            studyThreads !== null && idleStudyWorker?.threads === studyThreads
                ? idleStudyWorker.take()
                : null;
        worker = idle ?? (options.workerFactory ?? factory)(kind);

        worker.onmessage = (msg: MessageEvent) => {
            if (gen !== workerGen) return;
            if (typeof msg.data?.type === "string" && msg.data.type.startsWith("analysis")) {
                analysisBridge.receive(msg.data as AnalysisMessage);
                return;
            }
            if (typeof msg.data?.type === "string" && msg.data.type.startsWith("mate")) {
                receiveMate(msg.data as MateMessage);
                return;
            }
            const data = msg.data as WorkerMessage;
            if (data?.type === "compiledDefault") {
                if (!options.workerFactory && factory === defaultWorkerFactory)
                    compiledDefaults.set(kind, data.module);
                return;
            }
            if (data?.type === "bookEngineInfo") {
                bookInfo = data;
                return;
            }
            if (data?.type === "ack" && data.requestId) {
                const pending = pendingAcks.get(data.requestId);
                if (!pending) return;
                pendingAcks.delete(data.requestId);
                if (data.error) {
                    // 待機中コマンド内で panic した場合は ack(error) が error イベント
                    // より先に届く。reject を受けた呼び出し側 (batch 解析等) が次の
                    // ジョブを壊れた worker へ投げる前に再生成を始めておく。
                    if (isWasmPanic(data.error)) recoverFromPanic();
                    pending.reject(
                        data.error === "NNUE_EMBEDDED_ROUTING_CONFLICT"
                            ? new EngineOperationError("embeddedRoutingConflict")
                            : new Error(data.error),
                    );
                } else {
                    pending.resolve();
                }
                return;
            }
            if (data?.type === "event" && data.payload) {
                // 再初期化を先に走らせ、後続ジョブの loadPosition が新 worker を待てるようにする。
                if (isPanicEvent(data.payload)) recoverFromPanic();
                emit(data.payload);
                return;
            }
            if (data?.type === "events" && Array.isArray(data.payload)) {
                if (data.payload.some(isPanicEvent)) recoverFromPanic();
                for (const event of data.payload) {
                    emit(event);
                }
                return;
            }
            if (data?.type === "searchFailed") {
                normalSearches = Math.max(0, normalSearches - 1);
                return;
            }
            if (data?.type === "nnueLoadProgress") {
                emitNnueLoad({
                    type: "progress",
                    loaded: data.loaded,
                    total: data.total,
                });
                return;
            }
            if (data?.type === "nnueLoaded") {
                emitNnueLoad({
                    type: "loaded",
                    size: data.size,
                });
                return;
            }
        };

        worker.onerror = (err) => {
            if (gen !== workerGen) return;
            emitWarn("WASM_WORKER_FAILED", "Engine worker encountered an error.");
            if (backend === "threaded") {
                threadedDisabled = true;
                void recoverWorker("single");
                return;
            }
            if (factory !== acceptedFactory) {
                void recoverWorker("single");
                return;
            }
            const code = classifyErrorCode(err);
            enterErrorState("Engine worker encountered an error", code);
            if (typeof console !== "undefined") console.error("engine worker error", err);
        };
    };

    const buildInitPayload = (effectiveThreads: number): WasmEngineInitOptions => {
        const { wasmModule: _ignored, ...rest } = lastInitOpts ?? {};
        return {
            ...rest,
            updateMinNodes:
                rest.updateMinNodes ?? searchUpdateMinNodes({ coarsePointer: isCoarsePointer() }),
            backend: "wasm",
            threads: effectiveThreads,
        };
    };

    const getInitWasmModule = (opts?: WasmEngineInitOptions): WasmModuleSource | undefined => {
        if (opts && Object.hasOwn(opts, "wasmModule")) {
            return opts.wasmModule;
        }
        return lastInitOpts?.wasmModule;
    };

    const restoreLastPosition = async () => {
        if (!worker || !lastPosition) return;
        await postToWorkerAwait({
            type: "loadPosition",
            sfen: lastPosition.sfen,
            moves: lastPosition.moves,
            passRights: lastPosition.passRights,
        });
    };

    const canUseRelaxed = (
        factory: typeof defaultWorkerFactory,
        threads: number,
        wasmModule: WasmModuleSource | undefined,
    ) =>
        factory === relaxedWorkerFactory &&
        threads === 1 &&
        !explicitWasmModuleConfigured &&
        wasmModule === undefined &&
        !relaxedDisabled;

    const initWorkerWithKind = async (
        kind: WorkerKind,
        opts: WasmEngineInitOptions,
        wasmModule: WasmModuleSource | undefined,
        forceReplace: boolean,
        factory: typeof defaultWorkerFactory,
        generation: { current: number },
    ) => {
        const spawn = (replace: boolean) => {
            try {
                const studyThreads =
                    options.reuseStudyWorker &&
                    !options.workerFactory &&
                    factory === defaultWorkerFactory &&
                    kind === "threaded" &&
                    wasmModule === undefined &&
                    !opts.modelUri &&
                    !opts.nnuePath &&
                    typeof document !== "undefined" &&
                    !document.hidden
                        ? (opts.threads ?? null)
                        : null;
                spawnWorker(kind, replace, factory, studyThreads);
            } finally {
                // A deliberate fallback replacement belongs to this same attempt.
                generation.current = workerGen;
            }
        };
        spawn(forceReplace);
        const assertCurrent = () => {
            if (generation.current !== workerGen)
                throw new Error("Worker replaced during initialization");
        };
        if (!worker || backend === "mock") {
            throw new Error("engine worker is unavailable");
        }
        const useRelaxed = canUseRelaxed(factory, opts.threads ?? 1, wasmModule);
        const selectedRelaxedUrl = kind === "threaded" ? relaxedThreadedWasmUrl : relaxedWasmUrl;
        const normalModule =
            factory === defaultWorkerFactory || factory === relaxedWorkerFactory
                ? wasmModule
                : undefined;
        const reuseDefault =
            !options.workerFactory &&
            factory === defaultWorkerFactory &&
            normalModule === undefined;
        try {
            await postToWorkerAwait({
                type: "init",
                opts,
                ...(reuseDefault
                    ? { defaultModule: compiledDefaults.get(kind) ?? (true as const) }
                    : {}),
                wasmModule: useRelaxed ? selectedRelaxedUrl : normalModule,
            });
        } catch (error) {
            if (!useRelaxed || generation.current !== workerGen) throw error;
            // A failed fetch/compile must not poison wasm-bindgen state or the
            // usual SIMD fallback. Create a fresh worker before replaying settings.
            relaxedDisabled = true;
            spawn(true);
            await postToWorkerAwait({ type: "init", opts, wasmModule: normalModule });
        }
        assertCurrent();
        initialized = true;
        for (const command of acceptedSettings.values()) {
            // 切り替え先の Worker では直前のモデルを読めない。
            if (command.type === "loadNnue" && factory !== acceptedFactory) continue;
            await postToWorkerAwait(command);
            assertCurrent();
        }
        await restoreLastPosition();
        assertCurrent();
        activeThreads = opts.threads ?? 1;
        activeRelaxed = useRelaxed && !relaxedDisabled;
    };

    const recoverWorker = async (kind: WorkerKind) => {
        if (backend === "mock") return;
        const requestedThreads = lastInitOpts?.threads;
        const { effective } = computeEffectiveThreads(requestedThreads);
        const effectiveThreads = kind === "threaded" ? effective : 1;
        const payload = buildInitPayload(effectiveThreads);
        const module = getInitWasmModule();
        // 進行中の初期化として登録し、局面などを戻し終えるまで ensureReady を待たせる (失敗も待つ側に伝わる)
        const generation = { current: workerGen };
        const attempt = initWorkerWithKind(
            kind,
            payload,
            module,
            true,
            acceptedFactory,
            generation,
        );
        initInFlight = attempt;
        try {
            await attempt;
        } catch (error) {
            // stop / reset で置き換えた後の失敗は、新しい worker の初期化に持ち込まない
            if (generation.current !== workerGen) return;
            const code = classifyErrorCode(error);
            enterErrorState("Wasm engine initialization failed", code);
        } finally {
            if (initInFlight === attempt) initInFlight = null;
        }
    };

    const startInit = async (opts?: WasmEngineInitOptions, factory = acceptedFactory) => {
        mergeInitOptions(opts);
        const requestedThreads = lastInitOpts?.threads;
        const { effective } = computeEffectiveThreads(requestedThreads);
        const payload = buildInitPayload(effective);
        const module = getInitWasmModule(opts);
        const desiredKind = shouldUseThreadedWorker() ? "threaded" : "single";
        const forceReplace =
            backend !== "mock" &&
            worker != null &&
            backend === desiredKind &&
            activeThreads != null &&
            (activeThreads !== effective ||
                activeRelaxed !== canUseRelaxed(factory, effective, module));

        if (backend === "mock") {
            await mock.init(opts);
            return;
        }

        initialized = false;

        const generation = { current: workerGen };
        const attempt = initWorkerWithKind(
            desiredKind,
            payload,
            module,
            forceReplace,
            factory,
            generation,
        );
        try {
            await attempt;
            return;
        } catch (error) {
            // panic 復旧などで置換済みなら、旧初期化の失敗は新 Worker に適用しない。
            if (generation.current !== workerGen) throw error;
            if ((backend as BackendKind) === "mock") {
                await mock.init(opts);
                return;
            }
            if (desiredKind === "threaded") {
                emitWarn(
                    "WASM_THREADS_INIT_FAILED",
                    "Threaded wasm initialization failed; falling back to single-threaded engine.",
                );
                threadedDisabled = true;
                const fallbackPayload = buildInitPayload(1);
                const fallbackModule = getInitWasmModule();
                const fallbackGeneration = { current: workerGen };
                const fallback = initWorkerWithKind(
                    "single",
                    fallbackPayload,
                    fallbackModule,
                    false,
                    factory,
                    fallbackGeneration,
                );
                try {
                    await fallback;
                } catch (fallbackError) {
                    if (fallbackGeneration.current !== workerGen) throw fallbackError;
                    if (factory !== acceptedFactory) throw fallbackError;
                    const fallbackCode = classifyErrorCode(fallbackError);
                    enterErrorState("Wasm engine initialization failed", fallbackCode);
                    throw fallbackError;
                }
                return;
            }
            if (factory !== acceptedFactory) throw error;
            enterErrorState("Wasm engine initialization failed", classifyErrorCode(error));
            throw error;
        }
    };

    const ensureReady = async () => {
        if (backend === "mock") return;
        // init の ack の後も設定・NNUE・局面を戻している間は initialized が先に立つので、進行中の初期化を先に待つ
        // (待たずに送ると、戻す前の局面で探索・詰み探索が走る)
        while (initInFlight) await initInFlight;
        if (initialized) return;
        const attempt = startInit();
        initInFlight = attempt;
        try {
            await attempt;
        } finally {
            if (initInFlight === attempt) initInFlight = null;
        }
    };

    const analysisBridge = createAnalysisBridge({
        available: () => initialized && backend === "threaded",
        ready: async () => {
            if (normalSearches > 0 || searchesStarting > 0)
                throw new EngineOperationError("searchBeforeAnalysis");
            if (mateBusy()) throw new EngineOperationError("mateBeforeAnalysis");
            await ensureReady();
        },
        send: (command) => postToWorker(command),
        release: async () => {
            if (mateBusy())
                throw new EngineOperationError(
                    "mateBusy",
                    "詰み探索が終わってから操作してください",
                );
            await postToWorkerAwait({ type: "releaseAnalysis" });
        },
        fail: () => enterErrorState("Analysis state was lost", "TIMEOUT", "analysisStateLost"),
    });

    const terminateAndRecover = () => {
        if (backend === "mock") return;
        cancelEpoch += 1;
        replaceWorker("engine worker terminated");
        initInFlight = null;
        const recovery = ensureReady();
        const generation = workerGen;
        void recovery.catch((error) => {
            if (generation !== workerGen) return;
            const code = classifyErrorCode(error);
            enterErrorState("Wasm engine initialization failed", code);
        });
    };

    let recoveringFromPanic = false;

    // panic 後の wasm インスタンスは復旧不能なので worker ごと作り直す。
    // lastPosition は panic を招いた手を含む可能性があるため復元せず捨てる
    // （再ロードすると再び panic して復旧が空回りする）。
    const recoverFromPanic = () => {
        if (backend === "mock" || backend === "error") return;
        if (recoveringFromPanic) return;
        recoveringFromPanic = true;
        lastPosition = null;
        // 進行中の init を先に破棄してから worker を落とす。逆順だと replaceWorker
        // の rejectAllPending で失敗した init が initInFlight に残ったまま
        // ensureReady に await され得る。
        initInFlight = null;
        replaceWorker("engine worker recovered after panic");
        // 復旧中の single への切り替えでも workerGen は変わる。
        const epoch = cancelEpoch;
        const recovery = ensureReady();
        const generation = workerGen;
        void recovery
            .then(() => {
                if (epoch !== cancelEpoch) return;
                const event = {
                    type: "error",
                    severity: "warning",
                    code: "WASM_WORKER_FAILED",
                    message: "The engine was restarted and its position was reset",
                    operationNotice: "positionResetAfterRecovery",
                } as const;
                emit(event);
            })
            .catch((error) => {
                if (generation !== workerGen) return;
                const code = classifyErrorCode(error);
                enterErrorState("Wasm engine recovery after panic failed", code);
            })
            .finally(() => {
                recoveringFromPanic = false;
            });
    };

    const mateClient: MateClient = {
        available: () => initialized && (backend === "single" || backend === "threaded"),
        async solve(params, onProgress, onLine) {
            assertIdle();
            if (normalSearches > 0 || searchesStarting > 0) {
                throw new EngineOperationError(
                    "searchBeforeMate",
                    "通常探索を停止してから詰み探索を始めてください",
                );
            }
            if (backend === "mock" || backend === "error") {
                throw new EngineOperationError("mateUnavailable", "詰み探索は利用できません");
            }
            const normalized = normalizeMateParams(params);
            analysisBridge.invalidate("新しい局面・設定・探索が指定されました");
            const cancelled = cancelEpoch;
            mateStartingEpoch = cancelled;
            try {
                await ensureReady();
            } finally {
                // 取り消された後に始まった別の solve の準備の印は消さない
                if (mateStartingEpoch === cancelled) mateStartingEpoch = null;
            }
            if (cancelEpoch !== cancelled)
                throw new EngineOperationError("mateCancelledBeforeStart");
            if (!worker)
                throw new EngineOperationError("mateUnavailable", "詰み探索は利用できません");
            // 補助スレッドはエンジンのスレッドプールで動くので、プールより多く並べても速くならない
            const threads = Math.min(normalized.threads ?? 1, activeThreads ?? 1);
            const requestId = createRequestId();
            return new Promise<MateOutcome>((resolve, reject) => {
                pendingMates.set(requestId, { resolve, reject, onProgress, onLine });
                try {
                    postToWorker({
                        type: "solveMate",
                        requestId,
                        params: { ...normalized, threads },
                    });
                } catch (error) {
                    pendingMates.delete(requestId);
                    reject(error instanceof Error ? error : new Error(String(error)));
                }
            });
        },
    };

    return {
        analysis: analysisBridge.client,
        mate: mateClient,
        async getBookEngineInfo() {
            if (!worker || backend === "mock")
                throw new EngineOperationError("engineBytesUnavailable");
            const generation = workerGen;
            await postToWorkerAwait({ type: "bookEngineInfo" });
            if (generation !== workerGen || !bookInfo)
                throw new EngineOperationError("engineBytesUnavailable");
            return {
                sha256: bookInfo.sha256,
                options: bookInfo.options,
                defaults: {
                    MultiPV: "1",
                    USI_Hash: "64",
                    DrawValueBlack: "-2",
                    DrawValueWhite: "-2",
                },
            };
        },
        async init(opts?: WasmEngineInitOptions) {
            assertIdle();
            analysisBridge.invalidate("新しい局面・設定・探索が指定されました");
            if (backend === "mock") {
                await mock.init(opts);
                return;
            }
            // Allow retry from error state
            if (backend === "error") {
                // startInit が現在の設定と可用性から Worker の種類を選び直す。
                backend = "single";
                initialized = false;
                warnedReasons.clear();
            }
            while (initInFlight) await initInFlight;
            lastPosition = null;
            const attempt = startInit(opts);
            initInFlight = attempt;
            try {
                await attempt;
            } finally {
                if (initInFlight === attempt) initInFlight = null;
            }
        },
        cancelInitialization() {
            if (!initInFlight) return;
            cancelEpoch += 1;
            replaceWorker("engine initialization cancelled");
        },
        async loadPosition(sfen: string, moves?: string[], options?: LoadPositionOptions) {
            assertIdle();
            analysisBridge.invalidate("新しい局面・設定・探索が指定されました");
            if (backend === "mock") {
                return mock.loadPosition(sfen, moves, options);
            }
            if (backend === "error") {
                throw new EngineOperationError(
                    "engineErrorState",
                    "エンジンはエラー状態です。init()を呼び出してリトライしてください。",
                );
            }
            await ensureReady();
            if (!worker) {
                return mock.loadPosition(sfen, moves, options);
            }
            const normalizedMoves = moves ?? [];
            const passRights = options?.passRights;

            // パス権設定が変わった場合は差分適用ではなく完全再読み込み
            const passRightsChanged =
                lastPosition?.passRights?.sente !== passRights?.sente ||
                lastPosition?.passRights?.gote !== passRights?.gote;

            const incrementalMoves =
                lastPosition && lastPosition.sfen === sfen && !passRightsChanged
                    ? getIncrementalMoves(lastPosition.moves, normalizedMoves)
                    : null;
            if (incrementalMoves !== null) {
                if (incrementalMoves.length > 0) {
                    await postToWorkerAwait({ type: "applyMoves", moves: incrementalMoves });
                }
                lastPosition = { sfen, moves: normalizedMoves.slice(), passRights };
                return;
            }
            await postToWorkerAwait({
                type: "loadPosition",
                sfen,
                moves: normalizedMoves,
                passRights,
            });
            lastPosition = { sfen, moves: normalizedMoves.slice(), passRights };
        },
        async search(params: SearchParams): Promise<SearchHandle> {
            assertIdle();
            analysisBridge.invalidate("新しい局面・設定・探索が指定されました");
            if (backend === "mock") {
                return mock.search(params);
            }
            if (backend === "error") {
                emit({
                    type: "error",
                    message: "Engine is in an error state",
                    severity: "error",
                    code: "ENGINE_ERROR_STATE",
                });
                return {
                    async cancel() {
                        /* no-op */
                    },
                };
            }
            searchesStarting += 1;
            try {
                await ensureReady();
            } finally {
                searchesStarting -= 1;
            }
            if (!worker) {
                return mock.search(params);
            }
            postToWorker({ type: "search", params });
            // 送れたときだけ数える (送信に失敗すると bestmove も searchFailed も返らない)
            normalSearches += 1;
            return {
                async cancel() {
                    if (backend === "mock") {
                        return mock.stop();
                    }
                    if (stopMode === "terminate") {
                        terminateAndRecover();
                    } else {
                        if (typeof console !== "undefined") {
                            console.warn(MSG_COOPERATIVE_STOP_NOT_SUPPORTED);
                        }
                        terminateAndRecover();
                    }
                },
            };
        },
        async stop() {
            if (backend === "mock") {
                return mock.stop();
            }
            if (backend === "error") {
                return; // no-op in error state
            }
            if (stopMode === "terminate") {
                terminateAndRecover();
            } else {
                if (typeof console !== "undefined") {
                    console.warn(MSG_COOPERATIVE_STOP_NOT_SUPPORTED);
                }
                terminateAndRecover();
            }
        },
        async setOption(name: string, value: string | number | boolean) {
            assertIdle();
            analysisBridge.invalidate("新しい局面・設定・探索が指定されました");
            const normalized = normalizeOptionName(name);
            if (normalized === "Threads") {
                const threads = parseThreadsOption(value);
                lastInitOpts = { ...lastInitOpts, threads };
                if (initialized) {
                    emitWarn(
                        "WASM_THREADS_DEFERRED",
                        "Threads option is applied on the next init.",
                    );
                }
                return;
            }

            // 作り直しが進行中なら、設定を戻し終えてから新しい値を送る。
            await ensureReady();
            const command: Setting = { type: "setOption", name: normalized, value };
            if (backend === "mock" || !worker) {
                await mock.setOption(name, value);
            } else {
                await postToWorkerAwait(command);
            }
            rememberSetting(command);
        },
        subscribe(handler: EngineEventHandler) {
            listeners.add(handler);
            return () => listeners.delete(handler);
        },
        /**
         * NNUE ロードイベントを購読
         */
        subscribeNnueLoad(handler: NnueLoadEventHandler) {
            nnueLoadListeners.add(handler);
            return () => nnueLoadListeners.delete(handler);
        },
        async dispose() {
            cancelEpoch += 1;
            nnueHold.release();
            if (backend === "mock") {
                await mock.dispose();
                detachMock();
                return;
            }
            if (
                worker &&
                reusableThreads !== null &&
                initialized &&
                !initInFlight &&
                !normalSearches &&
                !pendingAcks.size &&
                !pendingMates.size &&
                !document.hidden
            ) {
                retireStudyWorker(worker, reusableThreads, createRequestId());
                worker = null;
            } else if (worker) {
                try {
                    postToWorker({ type: "dispose" });
                } catch {
                    // ignore
                }
            }
            replaceWorker("engine worker disposed");
            detachMock();
            listeners.clear();
            nnueLoadListeners.clear();
            lastPosition = null;
            lastInitOpts = undefined;
            explicitWasmModuleConfigured = false;
            acceptedSettings.clear();
            acceptedFactory = defaultWorkerFactory;
            warnedReasons.clear();
            threadedDisabled = false;
            initInFlight = null;
        },
        async reset(): Promise<void> {
            cancelEpoch += 1;
            // Cancel any in-flight operations
            if (initInFlight) {
                initInFlight = null;
            }
            rejectAllPending(new Error("Engine reset requested"));

            // Terminate existing worker
            if (worker) {
                replaceWorker("reset requested");
            }

            // Clear error or mock state
            if (backend === "error" || backend === "mock") {
                backend = "single";
            }

            initialized = false;
            threadedDisabled = false;
            warnedReasons.clear();
            // Note: Does not call init() - caller should explicitly call init() after reset()
        },
        getBackendStatus(): EngineBackendStatus {
            if (backend === "error") return "error";
            if (backend === "mock") return "mock";
            // Return "ready" for both initialized and uninitialized normal states
            return "ready";
        },
        getThreadInfo(): ThreadInfo {
            // Error state: return minimal thread info
            if (backend === "error") {
                const hcRaw =
                    typeof navigator !== "undefined" &&
                    Number.isFinite(navigator.hardwareConcurrency)
                        ? navigator.hardwareConcurrency
                        : 1;
                return {
                    activeThreads: 0,
                    maxThreads: 0,
                    threadedAvailable: false,
                    hardwareConcurrency: Math.max(1, Math.trunc(hcRaw)),
                };
            }
            const hcRaw =
                typeof navigator !== "undefined" && Number.isFinite(navigator.hardwareConcurrency)
                    ? navigator.hardwareConcurrency
                    : 1;
            const hardwareConcurrency = Math.max(1, Math.trunc(hcRaw));
            const threadedAvailable = getThreadedAvailability();
            return {
                activeThreads: activeThreads ?? 1,
                hardwareConcurrency,
                threadedAvailable,
                maxThreads: threadedAvailable ? threadCapForDevice() : 1,
            };
        },
        async loadNnue(nnueId: string, layerStacks?: LayerStacksOptions): Promise<void> {
            assertIdle();
            analysisBridge.invalidate("新しい局面・設定・探索が指定されました");
            if (backend === "mock") {
                // モックではNNUEロードは no-op
                return;
            }
            if (backend === "error") {
                throw new EngineOperationError(
                    "engineErrorState",
                    "エンジンはエラー状態です。init()を呼び出してリトライしてください。",
                );
            }
            const searchPending = searchesStarting > 0;
            const epoch = cancelEpoch;
            while (initInFlight) await initInFlight;
            const load = async () => {
                if (epoch !== cancelEpoch) throw new EngineOperationError("nnueLoadCancelled");
                if (!initialized) await startInit();
                const assertCurrent = () => {
                    if (!worker || epoch !== cancelEpoch || initInFlight !== attempt)
                        throw new EngineOperationError("nnueLoadCancelled");
                };
                const header = inspectNnueHeader(await loadNnueHeader(nnueId));
                const useRelaxed =
                    !header.denseConcatMini &&
                    !header.denseConcat &&
                    !options.workerFactory &&
                    activeThreads === 1 &&
                    !relaxedDisabled &&
                    !explicitWasmModuleConfigured &&
                    getInitWasmModule() === undefined &&
                    supportsRelaxedSimd() &&
                    (await loadNnueContentHash(nnueId).catch(() => undefined)) ===
                        measuredRamuSha256;
                const nextFactory = header.denseConcatMini
                    ? createDenseMiniWorker
                    : header.denseConcat
                      ? createDenseWorker
                      : useRelaxed
                        ? relaxedWorkerFactory
                        : defaultWorkerFactory;
                assertCurrent();
                const source: NnueLoadSource = { type: "idb", id: nnueId };
                const command: Setting = { type: "loadNnue", source, layerStacks };
                const switching = nextFactory !== acceptedFactory;
                if (switching && (normalSearches > 0 || searchPending))
                    throw new EngineOperationError("searchBeforeNnue");
                try {
                    if (switching) {
                        replaceWorker("NNUE edition changed");
                        await startInit(undefined, nextFactory);
                        assertCurrent();
                    }
                    await postToWorkerAwait(command);
                    assertCurrent();
                    acceptedFactory = nextFactory;
                    rememberSetting(command);
                } catch (error) {
                    // 復旧処理が引き継いだ Worker は破棄しない。
                    if (epoch !== cancelEpoch) throw new EngineOperationError("nnueLoadCancelled");
                    if (switching && initInFlight === attempt) replaceWorker("NNUE load failed");
                    throw error;
                }
            };
            const attempt = nnueHold.during(nnueId, load);
            initInFlight = attempt;
            try {
                await attempt;
            } finally {
                if (initInFlight === attempt) initInFlight = null;
            }
        },
    };
}

// NNUE フォーマット検出 API
export {
    detect_nnue_format,
    is_nnue_compatible,
    wasm_board_to_sfen,
    wasm_get_initial_board,
    wasm_get_legal_moves,
    wasm_parse_sfen_to_board,
    wasm_replay_moves_strict,
    wasm_validate_moves_strict,
} from "../pkg/engine_wasm.js";

// NNUE ストレージ
export { createIndexedDBNnueStorage } from "./nnue/indexed-db";
