import { NNUE_MAX_SIZE_BYTES, NNUE_PROGRESS_THROTTLE_MS, sha256Hex } from "@shogi/app-core";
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
import { loadNnueSnapshot } from "./nnue/indexed-db";

type WasmModuleSource = WebAssembly.Module | ArrayBuffer | Uint8Array | string | URL;
type WasmInitInput =
    | WasmModuleSource
    | {
          module_or_path: WasmModuleSource | Response;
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
    defaultWasmModule: WasmModuleSource;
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
    /** true は初回（コンパイル後に親へ返す）。 */
    defaultModule?: WebAssembly.Module | true;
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
    | (CommandBase & { type: "bookEngineInfo" })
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

/**
 * Worker 内で IndexedDB から NNUE バイナリを読み込む
 * メモリ効率のため、事前確保方式で stream 読み込み
 */
async function loadNnueBlob(
    blob: Blob,
    onProgress: (loaded: number, total: number) => void,
    directWrite?: DirectWriteBindings | null,
): Promise<NnueLoadResult> {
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
    const body = res.body;

    if (!body) {
        // Fallback: body が ReadableStream でない場合
        const buffer = await res.arrayBuffer();
        onProgress(buffer.byteLength, buffer.byteLength);
        return { kind: "bytes", bytes: new Uint8Array(buffer) };
    }

    if (total > 0) {
        try {
            if (directWrite && fitsDirectWrite(total)) {
                const size = await loadNnueWithDirectWrite(total, body, directWrite, onProgress);
                return { kind: "direct", size };
            }

            const result = new Uint8Array(total);
            await streamReaderToBuffer(body.getReader(), result, total, onProgress);
            return { kind: "bytes", bytes: result };
        } catch (error) {
            // Stop the abandoned download without delaying or replacing the original error.
            void body.cancel().catch(() => {});
            throw error;
        }
    }

    // Stream 読み込み（総サイズ不明）
    const reader = body.getReader();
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
    // init の設定復元と、その直後の明示ロードが同じときだけ再利用する。
    // 本体は保持せず、探索や評価方式の変更を挟んだら通常どおり読み直す。
    let previousNnue: string | undefined;
    let cachedModel: ModelCache | null = null;
    let lastInit: InitCommand | null = null;
    let moduleReady: Promise<void> | null = null;
    let hashSource: string | Uint8Array | undefined;
    let moduleHash: string | undefined;
    let appliedOptions: Record<string, string> = {};
    let threadPoolReady: Promise<void> | null = null;
    let wasmExports: WasmExports | null = null;

    let lastInfoPostedAt = Number.NEGATIVE_INFINITY;
    // 通常探索は同期実行で、次の段を読む間はタイマーも動かない。最初の本は待たずに送り、
    // 以降は同じ探索で実際に届いた最大の連番を目安に、同じ深さの本をまとめて送る。
    // 合法手が少ないと設定本数には届かない。逆に後の段で本数が増えても打ち切らない。
    let pvStartedAt = 0;
    let pvDepth: number | undefined;
    let pvCount = 0;
    let previousWidth = 0;
    /**
     * 間引きの間に届いた info を、深さと本ごと（`pv:<depth>:<multipv>`）と、候補（評価値・読み筋）の無い途中経過の
     * 種類ごと（`progress` / `currMove`）に最後の 1 件だけ持つ。本を深さで分けないと、読み終えた段の本が次の段の
     * 同じ順位の本に上書きされ、受け取る側が段の並びを組めない。途中経過を本と同じ枠に入れると、届いた本の値を
     * 上書きしてしまう。送るときは届いた順に並べる（新しい局面数のあとに古い本が届いて、値が戻って見えないように）。
     */
    const pendingInfo = new Map<string, { seq: number; event: EngineEvent }>();
    let infoSeq = 0;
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

        if (pendingInfo.size) {
            const infos = Array.from(pendingInfo.values())
                .sort((a, b) => a.seq - b.seq)
                .map(({ event }) => event);
            batch.push(...infos);
            pendingInfo.clear();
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
            const rank = typeof event.multipv === "number" && event.multipv > 0 ? event.multipv : 1;
            const key =
                event.currMove !== undefined
                    ? "currMove"
                    : event.scoreCp === undefined &&
                        event.scoreMate === undefined &&
                        (event.pv === undefined || event.pv.length === 0)
                      ? "progress"
                      : `pv:${event.depth ?? "-"}:${rank}`;
            // 同じ枠の古い値を消してから入れ直し、届いた順の最後に並べる。
            pendingInfo.delete(key);
            pendingInfo.set(key, { seq: ++infoSeq, event });
            const now = getNowMs();
            let sendPv = false;
            if (key.startsWith("pv:") && event.depth !== undefined) {
                if (event.depth !== pvDepth) {
                    previousWidth = Math.max(previousWidth, pvCount);
                    pvDepth = event.depth;
                    pvStartedAt = now;
                    pvCount = 0;
                }
                if (rank === pvCount + 1) {
                    pvCount = rank;
                    // 次のコールバックが数秒後になる場合もあるため、本が揃った段は
                    // 直前の送信から 50ms 未満でも送る。1 本読みの間引きは変えない。
                    sendPv =
                        rank === 1
                            ? previousWidth === 0
                            : rank === previousWidth || rank === Number(appliedOptions.MultiPV);
                }
            }
            const collecting =
                pvCount > 0 && pvCount < previousWidth && now - pvStartedAt < INFO_THROTTLE_MS;
            if (sendPv || (!collecting && now - lastInfoPostedAt >= INFO_THROTTLE_MS)) {
                lastInfoPostedAt = now;
                flushEvents();
            }
            return;
        }
        // Force flush pending info before bestmove to ensure final stats are sent
        if (event.type === "bestmove" && pendingInfo.size > 0) {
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

    async function ensureModule(
        wasmModule?: WasmModuleSource,
        defaultModule?: WebAssembly.Module | true,
    ) {
        if (!moduleReady) {
            const input = wasmModule ?? bindings.defaultWasmModule;
            const initialize = async () => {
                if (typeof input === "string" || input instanceof URL) {
                    // 定跡の記録ではコンパイル済みでも配布元のバイト列を照合する。
                    hashSource = input.toString();
                    if (wasmModule === undefined && defaultModule && defaultModule !== true)
                        return bindings.initWasm({ module_or_path: defaultModule });
                    const response = await fetch(input);
                    if (!response.ok) throw new Error("エンジン本体を読み込めません");
                    if (
                        wasmModule === undefined &&
                        defaultModule === true &&
                        typeof WebAssembly.compileStreaming === "function" &&
                        response.headers.get("content-type") === "application/wasm"
                    ) {
                        const module = await WebAssembly.compileStreaming(response);
                        const exports = await bindings.initWasm({ module_or_path: module });
                        try {
                            ctx.postMessage({ type: "compiledDefault", module });
                        } catch {
                            // Module を複製できない環境でも今の Worker は利用できる。
                        }
                        return exports;
                    }
                    return bindings.initWasm({ module_or_path: response });
                }
                if (input instanceof ArrayBuffer) hashSource = new Uint8Array(input);
                if (input instanceof Uint8Array) hashSource = input;
                return bindings.initWasm({ module_or_path: input });
            };
            moduleReady = initialize().then((exports) => {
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
        await ensureModule(command?.wasmModule ?? lastInit?.wasmModule, command?.defaultModule);

        const opts = command?.opts ?? lastInit?.opts;
        await ensureThreadPool(opts);
        await bindings.initEngine(opts ?? undefined);
        appliedOptions = { Threads: String(opts?.threads ?? 1) };
        if (opts?.multiPv !== undefined) appliedOptions.MultiPV = String(Math.max(1, opts.multiPv));
        if (opts?.ttSizeMb !== undefined) appliedOptions.USI_Hash = String(opts.ttSizeMb);
        engineInitialized = true;

        await loadModelIfNeeded(opts);

        // NNUE未ロード時はMaterial評価を明示的に有効化（rshogi-core 0.2.3で必須化）
        const modelUri = opts?.modelUri ?? opts?.nnuePath;
        if (!modelUri) {
            await bindings.setOption("MaterialLevel", 9);
            appliedOptions.MaterialLevel = "9";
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
        const previous = previousNnue;
        previousNnue = undefined;
        let key: string | undefined;
        await bindings.configureLayerStacks(layerStacks);
        const directWrite = getDirectWriteBindings();
        let result: NnueLoadResult;

        switch (source.type) {
            case "idb": {
                const { blob, hash } = await loadNnueSnapshot(source.id);
                if (hash) key = JSON.stringify([source.id, hash, blob.size, layerStacks]);
                if (key && key === previous) {
                    postNnueProgress(blob.size, blob.size);
                    result = { kind: "direct", size: blob.size };
                } else {
                    result = await loadNnueBlob(blob, postNnueProgress, directWrite);
                }
                break;
            }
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

        previousNnue = key;
        // 成功通知
        ctx.postMessage({
            type: "nnueLoaded",
            size,
        });
    }

    let commandQueue: Promise<void> = Promise.resolve();

    async function handleCommand(command: WorkerCommand) {
        // prepareEngine が NNUE の後に復元する設定はモデルを切り替えない。
        // MaterialLevel は駒得評価に戻すため、同じ NNUE でも再適用が必要。
        const keepsModel =
            command.type === "setOption" &&
            engineInitialized &&
            ["MultiPV", "USI_Hash", "FV_SCALE"].includes(command.name);
        if (command.type !== "loadNnue" && !keepsModel) previousNnue = undefined;
        const requestId = "requestId" in command ? command.requestId : undefined;

        try {
            if (
                !["prepareAnalysis", "runAnalysis", "releaseAnalysis", "bookEngineInfo"].includes(
                    command.type,
                )
            )
                analysisSession = null;
            switch (command.type) {
                case "init":
                    lastInit = command;
                    await applyInit(command);
                    postAck(requestId);
                    break;
                case "bookEngineInfo": {
                    if (!moduleHash) {
                        if (!hashSource) throw new Error("エンジン本体のバイト列を確認できません");
                        let bytes: Uint8Array;
                        if (typeof hashSource === "string") {
                            const response = await fetch(hashSource, { cache: "force-cache" });
                            if (!response.ok) throw new Error("エンジン本体を読み込めません");
                            bytes = new Uint8Array(await response.arrayBuffer());
                        } else {
                            bytes = hashSource;
                        }
                        moduleHash = sha256Hex(bytes);
                        hashSource = undefined;
                    }
                    ctx.postMessage({
                        type: "bookEngineInfo",
                        sha256: moduleHash,
                        options: { ...appliedOptions },
                    });
                    postAck(requestId);
                    break;
                }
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
                    const prepared = {
                        type: "analysisPrepared",
                        requestId,
                        sessionId: command.sessionId,
                        ...descriptor,
                    };
                    // buffer だけを渡すと Chromium で終了済みの大きな領域が回収されにくい。
                    // Memory ごと共有しても線形メモリの内容はコピーされない。
                    try {
                        ctx.postMessage({ ...prepared, buffer: wasmExports.memory });
                    } catch (error) {
                        if (!(error instanceof DOMException && error.name === "DataCloneError"))
                            throw error;
                        ctx.postMessage({ ...prepared, buffer: wasmExports.memory.buffer });
                    }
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
                    pvDepth = undefined;
                    pvCount = 0;
                    previousWidth = 0;
                    pendingInfo.clear();
                    postAck(requestId);
                    await bindings.runSearch(command.params ?? undefined);
                    break;
                case "setOption":
                    await ensureEngineReady();
                    await bindings.setOption(command.name, command.value);
                    appliedOptions[command.name] = String(command.value);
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
            previousNnue = undefined;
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
            if (command.type === "bookEngineInfo") return;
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
