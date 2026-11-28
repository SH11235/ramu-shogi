import {
    NNUE_DB_NAME,
    NNUE_DB_VERSION,
    NNUE_MAX_SIZE_BYTES,
    NNUE_PROGRESS_THROTTLE_MS,
} from "@shogi/app-core";
import type {
    AnalysisBudget,
    AnalysisFinished,
    EngineEvent,
    EngineInitOptions,
    LayerStacksOptions,
    MateLine,
    MateOutcome,
    MateParams,
    MateProgress,
    SearchParams,
} from "@shogi/engine-client";
import type { AnalysisCommand } from "./analysisProtocol";
import type { MateCommand, MateMessage } from "./mateProtocol";

type WasmModuleSource = WebAssembly.Module | ArrayBuffer | Uint8Array | string | URL;
type WasmInitInput =
    | WasmModuleSource
    | {
          module_or_path: WasmModuleSource;
          memory?: WebAssembly.Memory;
          thread_stack_size?: number;
      };

type PassRightsInput = { sente: number; gote: number };

type WasmWorkerBindings = {
    prepareAnalysis?: (
        resume: boolean,
        budget: AnalysisBudget,
    ) => { runId: number; address: number };
    runAnalysis?: (runId: number) => Omit<AnalysisFinished, "sessionId">;
    releaseAnalysis?: () => void;
    solveMate?: (
        params: MateParams,
        onProgress: (progress: MateProgress) => void,
        onLine: (line: MateLine) => void,
    ) => MateOutcome;
    initWasm: (input?: WasmInitInput) => Promise<unknown>;
    applyMoves: (moves: string[]) => Promise<void> | void;
    disposeEngine: () => void;
    initEngine: (opts?: EngineInitOptions) => Promise<void> | void;
    configureLayerStacks: (options?: LayerStacksOptions) => Promise<void> | void;
    loadModel: (bytes: Uint8Array) => Promise<void> | void;
    allocNnueBuffer: (len: number) => number;
    loadModelFromPtr: (ptr: number, len: number) => void;
    freeNnueBuffer: (ptr: number, len: number) => void;
    loadPosition: (
        sfen: string,
        moves?: string[],
        passRights?: PassRightsInput,
    ) => Promise<void> | void;
    runSearch: (params?: SearchParams) => Promise<void> | void;
    setEventHandler: (handler: (event: EngineEvent) => void) => void;
    setOption: (name: string, value: string | number | boolean) => Promise<void> | void;
    stopEngine: () => void;
    initThreadPool?: (poolSize: number) => Promise<void> | void;
    defaultWasmModuleUrl?: URL;
};

type WasmExports = {
    memory?: WebAssembly.Memory;
};

type DirectWriteBindings = {
    memory: WebAssembly.Memory;
    allocNnueBuffer: (len: number) => number;
    loadModelFromPtr: (ptr: number, len: number) => void;
    freeNnueBuffer: (ptr: number, len: number) => void;
};

type CommandBase = { requestId?: string };

type InitCommand = CommandBase & {
    type: "init";
    opts?: EngineInitOptions;
    wasmModule?: WasmModuleSource;
};

/**
 * NNUE ロード元の種別
 */
type NnueLoadSource =
    | { type: "idb"; id: string } // IndexedDB から
    | { type: "url"; url: string } // URL から fetch
    | { type: "bytes"; bytes: Uint8Array }; // 直接バイト列（transferable）

type WorkerCommand =
    | AnalysisCommand
    | MateCommand
    | InitCommand
    | (CommandBase & {
          type: "loadPosition";
          sfen: string;
          moves?: string[];
          passRights?: PassRightsInput;
      })
    | (CommandBase & { type: "applyMoves"; moves: string[] })
    | (CommandBase & { type: "search"; params: SearchParams })
    | (CommandBase & { type: "stop" })
    | (CommandBase & { type: "dispose" })
    | (CommandBase & { type: "setOption"; name: string; value: string | number | boolean })
    | (CommandBase & {
          type: "loadNnue";
          source: NnueLoadSource;
          layerStacks?: LayerStacksOptions;
      });

type ModelCache = { uri: string; bytes: Uint8Array };

type NnueLoadResult = { kind: "bytes"; bytes: Uint8Array } | { kind: "direct"; size: number };

type AckMessage = { type: "ack"; requestId: string; error?: string };

const INFO_THROTTLE_MS = 50;

async function streamReaderToBuffer(
    reader: ReadableStreamDefaultReader<Uint8Array>,
    target: Uint8Array,
    total: number,
    onProgress: (loaded: number, total: number) => void,
): Promise<void> {
    let offset = 0;
    let lastProgressTime = 0;

    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (!value) continue;

            if (offset + value.length > target.length) {
                throw new Error(`Stream exceeds buffer: ${offset + value.length}/${target.length}`);
            }

            target.set(value, offset);
            offset += value.length;

            const now = Date.now();
            if (now - lastProgressTime > NNUE_PROGRESS_THROTTLE_MS) {
                onProgress(offset, total);
                lastProgressTime = now;
            }
        }
    } finally {
        reader.releaseLock();
    }

    if (offset !== total) {
        throw new Error(`Incomplete stream: ${offset}/${total} bytes`);
    }

    onProgress(total, total);
}

async function streamBlobToBuffer(
    blob: Blob,
    target: Uint8Array,
    onProgress: (loaded: number, total: number) => void,
): Promise<void> {
    const reader = blob.stream().getReader();
    await streamReaderToBuffer(reader, target, blob.size, onProgress);
}

function allocateNnueBuffer(total: number, directWrite: DirectWriteBindings): number {
    if (total <= 0 || total > NNUE_MAX_SIZE_BYTES) {
        throw new Error(`Invalid NNUE size: ${total}`);
    }

    const ptr = directWrite.allocNnueBuffer(total);
    if (!ptr) {
        throw new Error("Failed to allocate NNUE buffer");
    }
    return ptr;
}

// 台帳の合計上限を超えるモデルは直接書き込みに回さず、従来どおり bytes を load_model に渡す。
function fitsDirectWrite(total: number): boolean {
    return total > 0 && total <= NNUE_MAX_SIZE_BYTES;
}

async function loadNnueWithDirectWrite(
    total: number,
    stream: ReadableStream<Uint8Array>,
    directWrite: DirectWriteBindings,
    onProgress: (loaded: number, total: number) => void,
): Promise<number> {
    const ptr = allocateNnueBuffer(total, directWrite);
    let consumed = false;
    try {
        const target = new Uint8Array(directWrite.memory.buffer, ptr >>> 0, total);
        await streamReaderToBuffer(stream.getReader(), target, total, onProgress);
        consumed = true;
        directWrite.loadModelFromPtr(ptr, total);
        return total;
    } finally {
        if (!consumed) {
            directWrite.freeNnueBuffer(ptr, total);
        }
    }
}

function loadNnueBytesWithDirectWrite(bytes: Uint8Array, directWrite: DirectWriteBindings): number {
    const total = bytes.length;
    const ptr = allocateNnueBuffer(total, directWrite);
    let consumed = false;
    try {
        const target = new Uint8Array(directWrite.memory.buffer, ptr >>> 0, total);
        target.set(bytes);
        consumed = true;
        directWrite.loadModelFromPtr(ptr, total);
        return total;
    } finally {
        if (!consumed) {
            directWrite.freeNnueBuffer(ptr, total);
        }
    }
}

async function fetchNnueBlobFromIndexedDB(id: string): Promise<Blob> {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(NNUE_DB_NAME, NNUE_DB_VERSION);

        request.onerror = () => reject(new Error(`IndexedDB open failed: ${request.error}`));

        request.onsuccess = () => {
            const db = request.result;
            const tx = db.transaction("nnue-blobs", "readonly");
            const store = tx.objectStore("nnue-blobs");
            const getRequest = store.get(id);

            getRequest.onerror = () => reject(new Error(`Failed to get NNUE: ${getRequest.error}`));

            getRequest.onsuccess = () => {
                const blob = getRequest.result as Blob | undefined;
                if (!blob) {
                    reject(new Error(`NNUE not found: ${id}`));
                    return;
                }
                resolve(blob);
            };
        };

        request.onupgradeneeded = (event) => {
            // Worker から開く場合でも DB が存在しない可能性があるため、
            // indexed-db.ts と同じスキーマでストアを作成する
            const db = (event.target as IDBOpenDBRequest).result;
            if (!db.objectStoreNames.contains("nnue-blobs")) {
                db.createObjectStore("nnue-blobs");
            }
            if (!db.objectStoreNames.contains("nnue-meta")) {
                const metaStore = db.createObjectStore("nnue-meta", { keyPath: "id" });
                metaStore.createIndex("by-source", "source");
                metaStore.createIndex("by-created", "createdAt");
                metaStore.createIndex("by-preset-key", "presetKey");
                metaStore.createIndex("by-content-hash", "contentHashSha256");
            }
        };
    });
}

/**
 * Worker 内で IndexedDB から NNUE バイナリを読み込む
 * メモリ効率のため、事前確保方式で stream 読み込み
 */
async function loadNnueFromIndexedDB(
    id: string,
    onProgress: (loaded: number, total: number) => void,
    directWrite?: DirectWriteBindings | null,
): Promise<NnueLoadResult> {
    const blob = await fetchNnueBlobFromIndexedDB(id);

    if (directWrite && fitsDirectWrite(blob.size)) {
        const size = await loadNnueWithDirectWrite(
            blob.size,
            blob.stream(),
            directWrite,
            onProgress,
        );
        return { kind: "direct", size };
    }

    const result = new Uint8Array(blob.size);
    await streamBlobToBuffer(blob, result, onProgress);
    return { kind: "bytes", bytes: result };
}

/**
 * URL から NNUE をストリーム読み込み
 */
async function loadNnueFromUrl(
    url: string,
    onProgress: (loaded: number, total: number) => void,
    directWrite?: DirectWriteBindings | null,
): Promise<NnueLoadResult> {
    const res = await fetch(url);
    if (!res.ok) {
        throw new Error(`Failed to fetch NNUE from ${url}: ${res.status} ${res.statusText}`);
    }

    const contentLength = res.headers.get("content-length");
    const total = contentLength ? Number.parseInt(contentLength, 10) : 0;

    if (directWrite && res.body && fitsDirectWrite(total)) {
        const size = await loadNnueWithDirectWrite(total, res.body, directWrite, onProgress);
        return { kind: "direct", size };
    }

    if (!res.body) {
        // Fallback: body が ReadableStream でない場合
        const buffer = await res.arrayBuffer();
        onProgress(buffer.byteLength, buffer.byteLength);
        return { kind: "bytes", bytes: new Uint8Array(buffer) };
    }

    if (total > 0) {
        const result = new Uint8Array(total);
        await streamReaderToBuffer(res.body.getReader(), result, total, onProgress);
        return { kind: "bytes", bytes: result };
    }

    // Stream 読み込み（総サイズ不明）
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let loaded = 0;
    let lastProgressTime = 0;

    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (!value) continue;

            chunks.push(value);
            loaded += value.length;

            const now = Date.now();
            if (now - lastProgressTime > NNUE_PROGRESS_THROTTLE_MS) {
                onProgress(loaded, total);
                lastProgressTime = now;
            }
        }
    } finally {
        reader.releaseLock();
    }

    const result = new Uint8Array(loaded);
    let offset = 0;
    for (const chunk of chunks) {
        result.set(chunk, offset);
        offset += chunk.length;
    }

    onProgress(loaded, total);
    return { kind: "bytes", bytes: result };
}

export function createEngineWorker(bindings: WasmWorkerBindings) {
    const ctx: {
        postMessage: (value: unknown) => void;
        onmessage: ((msg: { data: WorkerCommand }) => void) | null;
    } = self as unknown as {
        postMessage: (value: unknown) => void;
        onmessage: ((msg: { data: WorkerCommand }) => void) | null;
    };

    let analysisRun: { sessionId: string; runId: number } | null = null;
    let analysisSession: string | null = null;
    let engineInitialized = false;
    let cachedModel: ModelCache | null = null;
    let lastInit: InitCommand | null = null;
    let moduleReady: Promise<void> | null = null;
    let threadPoolReady: Promise<void> | null = null;
    let wasmExports: WasmExports | null = null;

    let lastInfoPostedAt = Number.NEGATIVE_INFINITY;
    const pendingInfoByPv = new Map<number, EngineEvent>();
    /**
     * 候補（評価値・読み筋）の無い途中経過（一定間隔の局面数と、いま調べている手）。本ごとの info と
     * 同じ枠に入れると、間引きの間に届いた本の値を上書きしてしまうので、種類ごとに最後の 1 件を持つ。
     */
    const pendingStatusInfo = new Map<"progress" | "currMove", EngineEvent>();
    let pendingEvents: EngineEvent[] = [];

    const getNowMs = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

    const postAck = (requestId: string | undefined, error?: unknown) => {
        if (!requestId) return;
        const message: AckMessage = { type: "ack", requestId };
        if (error) {
            message.error = String(error);
        }
        ctx.postMessage(message);
    };

    const flushEvents = () => {
        const batch: EngineEvent[] = [];

        if (pendingStatusInfo.size) {
            batch.push(...pendingStatusInfo.values());
            pendingStatusInfo.clear();
        }

        if (pendingInfoByPv.size) {
            const infos = Array.from(pendingInfoByPv.entries())
                .sort(([a], [b]) => a - b)
                .map(([, event]) => event);
            batch.push(...infos);
            pendingInfoByPv.clear();
        }

        if (pendingEvents.length) {
            batch.push(...pendingEvents);
            pendingEvents = [];
        }

        if (!batch.length) return;
        ctx.postMessage({ type: "events", payload: batch });
    };

    const postEvent = (event: EngineEvent) => {
        if (event.type === "info") {
            if (event.currMove !== undefined) {
                pendingStatusInfo.set("currMove", event);
            } else if (
                event.scoreCp === undefined &&
                event.scoreMate === undefined &&
                (event.pv === undefined || event.pv.length === 0)
            ) {
                pendingStatusInfo.set("progress", event);
            } else {
                const pv =
                    typeof event.multipv === "number" && event.multipv > 0 ? event.multipv : 1;
                pendingInfoByPv.set(pv, event);
            }
            const now = getNowMs();
            if (now - lastInfoPostedAt >= INFO_THROTTLE_MS) {
                lastInfoPostedAt = now;
                flushEvents();
            }
            return;
        }
        // Force flush pending info before bestmove to ensure final stats are sent
        if (event.type === "bestmove" && (pendingInfoByPv.size > 0 || pendingStatusInfo.size > 0)) {
            flushEvents();
        }
        pendingEvents.push(event);
        flushEvents();
    };

    function getDirectWriteBindings(): DirectWriteBindings | null {
        const memory = wasmExports?.memory;
        if (!memory) return null;
        return {
            memory,
            allocNnueBuffer: bindings.allocNnueBuffer,
            loadModelFromPtr: bindings.loadModelFromPtr,
            freeNnueBuffer: bindings.freeNnueBuffer,
        };
    }

    async function ensureModule(wasmModule?: WasmModuleSource) {
        if (!moduleReady) {
            const input =
                wasmModule ??
                bindings.defaultWasmModuleUrl ??
                new URL("../pkg/engine_wasm_bg.wasm", import.meta.url);
            moduleReady = bindings.initWasm({ module_or_path: input }).then((exports) => {
                wasmExports = exports as WasmExports;
                bindings.setEventHandler((event: EngineEvent) => {
                    if (analysisRun && event.type === "info") {
                        ctx.postMessage({ type: "analysisInfo", ...analysisRun, info: event });
                    } else {
                        postEvent(event);
                    }
                });
            });
        }
        await moduleReady;
    }

    async function ensureThreadPool(opts?: EngineInitOptions) {
        const threads = opts?.threads ?? 1;
        const poolSize = Math.max(0, threads - 1);
        if (poolSize <= 0) return;
        if (!bindings.initThreadPool) {
            throw new Error("initThreadPool missing in threaded build");
        }
        if (!threadPoolReady) {
            threadPoolReady = Promise.resolve(bindings.initThreadPool(poolSize)).then(
                () => undefined,
            );
        }
        await threadPoolReady;
    }

    async function loadModelIfNeeded(opts?: EngineInitOptions) {
        const uri = opts?.modelUri ?? opts?.nnuePath;
        if (!uri) return;
        await bindings.configureLayerStacks(undefined);

        if (cachedModel && cachedModel.uri === uri) {
            await bindings.loadModel(cachedModel.bytes);
            return;
        }

        const res = await fetch(uri);
        if (!res.ok) {
            throw new Error(`Failed to fetch model from ${uri}: ${res.status} ${res.statusText}`);
        }

        const bytes = new Uint8Array(await res.arrayBuffer());
        cachedModel = { uri, bytes };
        await bindings.loadModel(bytes);
    }

    async function applyInit(command?: InitCommand) {
        await ensureModule(command?.wasmModule ?? lastInit?.wasmModule);

        const opts = command?.opts ?? lastInit?.opts;
        await ensureThreadPool(opts);
        await bindings.initEngine(opts ?? undefined);
        engineInitialized = true;

        await loadModelIfNeeded(opts);

        // NNUE未ロード時はMaterial評価を明示的に有効化（rshogi-core 0.2.3で必須化）
        const modelUri = opts?.modelUri ?? opts?.nnuePath;
        if (!modelUri) {
            await bindings.setOption("MaterialLevel", 9);
        }
    }

    async function ensureEngineReady() {
        if (!engineInitialized) {
            await applyInit(lastInit ?? undefined);
            engineInitialized = true;
        }
    }

    /**
     * NNUE ロード進捗を通知
     */
    function postNnueProgress(loaded: number, total: number) {
        ctx.postMessage({
            type: "nnueLoadProgress",
            loaded,
            total,
        });
    }

    /**
     * NNUE をロード
     */
    async function handleLoadNnue(
        source: NnueLoadSource,
        layerStacks?: LayerStacksOptions,
    ): Promise<void> {
        await bindings.configureLayerStacks(layerStacks);
        const directWrite = getDirectWriteBindings();
        let result: NnueLoadResult;

        switch (source.type) {
            case "idb":
                result = await loadNnueFromIndexedDB(source.id, postNnueProgress, directWrite);
                break;
            case "url":
                result = await loadNnueFromUrl(source.url, postNnueProgress, directWrite);
                break;
            case "bytes":
                if (directWrite && fitsDirectWrite(source.bytes.length)) {
                    const size = loadNnueBytesWithDirectWrite(source.bytes, directWrite);
                    result = { kind: "direct", size };
                } else {
                    result = { kind: "bytes", bytes: source.bytes };
                }
                postNnueProgress(source.bytes.length, source.bytes.length);
                break;
        }

        let size = 0;
        if (result.kind === "bytes") {
            size = result.bytes.length;
            // Wasm にロード
            await bindings.loadModel(result.bytes);
        } else {
            size = result.size;
        }

        // 成功通知
        ctx.postMessage({
            type: "nnueLoaded",
            size,
        });
    }

    let commandQueue: Promise<void> = Promise.resolve();

    async function handleCommand(command: WorkerCommand) {
        const requestId = "requestId" in command ? command.requestId : undefined;

        try {
            if (!["prepareAnalysis", "runAnalysis", "releaseAnalysis"].includes(command.type))
                analysisSession = null;
            switch (command.type) {
                case "init":
                    lastInit = command;
                    await applyInit(command);
                    postAck(requestId);
                    break;
                case "loadPosition":
                    await ensureEngineReady();
                    await bindings.loadPosition(
                        command.sfen,
                        command.moves ?? undefined,
                        command.passRights,
                    );
                    postAck(requestId);
                    break;
                case "applyMoves":
                    await ensureEngineReady();
                    await bindings.applyMoves(command.moves);
                    postAck(requestId);
                    break;
                case "prepareAnalysis": {
                    await ensureEngineReady();
                    if (
                        !bindings.prepareAnalysis ||
                        !(wasmExports?.memory?.buffer instanceof SharedArrayBuffer)
                    )
                        throw new Error("共有メモリ解析は利用できません");
                    if (command.resume && analysisSession !== command.sessionId)
                        throw new Error("解析セッションが一致しません");
                    const descriptor = bindings.prepareAnalysis(command.resume, command.budget);
                    analysisSession = command.sessionId;
                    ctx.postMessage({
                        type: "analysisPrepared",
                        requestId,
                        sessionId: command.sessionId,
                        ...descriptor,
                        buffer: wasmExports.memory.buffer,
                    });
                    break;
                }
                case "runAnalysis": {
                    if (!bindings.runAnalysis || analysisSession !== command.sessionId)
                        throw new Error("解析セッションが一致しません");
                    analysisRun = { sessionId: command.sessionId, runId: command.runId };
                    try {
                        const result = bindings.runAnalysis(command.runId);
                        ctx.postMessage({
                            type: "analysisFinished",
                            result: { ...result, sessionId: command.sessionId },
                        });
                        if (!result.resumable) analysisSession = null;
                    } finally {
                        analysisRun = null;
                    }
                    break;
                }
                case "releaseAnalysis":
                    bindings.releaseAnalysis?.();
                    analysisSession = null;
                    postAck(requestId);
                    break;
                case "solveMate": {
                    await ensureEngineReady();
                    if (!bindings.solveMate) throw new Error("詰み探索は利用できません");
                    const outcome = bindings.solveMate(
                        command.params,
                        (progress) => {
                            const message: MateMessage = {
                                type: "mateProgress",
                                requestId: command.requestId,
                                progress,
                            };
                            ctx.postMessage(message);
                        },
                        (line) => {
                            const message: MateMessage = {
                                type: "mateLine",
                                requestId: command.requestId,
                                line,
                            };
                            ctx.postMessage(message);
                        },
                    );
                    const message: MateMessage = {
                        type: "mateFinished",
                        requestId: command.requestId,
                        outcome,
                    };
                    ctx.postMessage(message);
                    break;
                }
                case "search":
                    await ensureEngineReady();
                    lastInfoPostedAt = Number.NEGATIVE_INFINITY;
                    postAck(requestId);
                    await bindings.runSearch(command.params ?? undefined);
                    break;
                case "setOption":
                    await ensureEngineReady();
                    await bindings.setOption(command.name, command.value);
                    postAck(requestId);
                    break;
                case "stop":
                    if (engineInitialized) {
                        bindings.stopEngine();
                    }
                    postAck(requestId);
                    break;
                case "dispose":
                    if (engineInitialized) {
                        bindings.disposeEngine();
                        engineInitialized = false;
                    }
                    postAck(requestId);
                    break;
                case "loadNnue":
                    await ensureModule(lastInit?.wasmModule);
                    await handleLoadNnue(command.source, command.layerStacks);
                    postAck(requestId);
                    break;
                default:
                    postAck(requestId);
                    break;
            }
        } catch (error) {
            if (command.type === "prepareAnalysis" || command.type === "runAnalysis") {
                analysisSession = null;
                ctx.postMessage({ type: "analysisError", requestId, message: String(error) });
            }
            if (command.type === "search") {
                // 失敗した探索は bestmove を返さないので、client が実行中の探索の数を減らせるよう知らせる
                ctx.postMessage({ type: "searchFailed" });
            }
            if (command.type === "solveMate") {
                const message: MateMessage = {
                    type: "mateError",
                    requestId: command.requestId,
                    message: String(error),
                };
                ctx.postMessage(message);
            }
            postAck(requestId, error);
            postEvent({ type: "error", message: String(error) });
        }
    }

    ctx.onmessage = (msg: { data: WorkerCommand }) => {
        const command = msg.data;
        commandQueue = commandQueue
            .then(() => handleCommand(command))
            .catch((error) => {
                postEvent({ type: "error", message: String(error) });
            });
    };
}
