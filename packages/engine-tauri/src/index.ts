import type {
    EngineClient,
    EngineEvent,
    EngineEventHandler,
    EngineInitOptions,
    LayerStacksOptions,
    LoadPositionOptions,
    SearchHandle,
    SearchParams,
    ThreadInfo,
} from "@shogi/engine-client";
import { createMockEngineClient, toEngineCommandError } from "@shogi/engine-client";
import { Channel, invoke as tauriInvoke } from "@tauri-apps/api/core";
import type { UnlistenFn } from "@tauri-apps/api/event";
import { listen as tauriListen } from "@tauri-apps/api/event";
import { normalizeEngineEvent } from "./engine-event";
import { nativeEngineHash } from "./engine-hash";
import { createNativeAnalysis } from "./native-analysis";

export {
    createEngineRegistryService,
    type EngineRegistration,
    type EngineRegistryService,
    type OptionValue,
    type UsiOptionDef,
} from "./engine-registry-service";
// Engine session service
export {
    createEngineSessionService,
    type EngineSessionService,
} from "./engine-session-service";
// NNUE ストレージ
export { createTauriNnueStorage } from "./nnue-storage";
// Preview session
export {
    createPreviewSessionService,
    type PreviewSessionService,
    type PreviewSessionStatus,
} from "./preview-session-service";
// USI エンジン
export { createUsiEngineClient } from "./usi-engine-client";

type InvokeFn = typeof tauriInvoke;
type ListenFn = typeof tauriListen;
type NativeEventSubscription = { ready: Promise<void>; unlisten?: UnlistenFn };

export interface TauriIpc {
    invoke: InvokeFn;
    listen: ListenFn;
}
interface LegalMovesParams {
    sfen: string;
    moves?: string[];
    passRights?: { sente: number; gote: number };
    ipc?: Partial<TauriIpc>;
}

interface TauriEngineClientOptions extends EngineInitOptions {
    defaultMaterialLevel?: number;
    /**
     * IPC 実装を差し替える場合に指定 (テスト用)。
     */
    ipc?: Partial<TauriIpc>;
    /**
     * IPC エラー時にモックへフォールバックするか。false なら例外をそのまま投げる。
     */
    useMockOnError?: boolean;
    /**
     * エンジンイベントのチャンネル名。デフォルトは `engine://event` を想定。
     */
    eventName?: string;
    /**
     * コンソールにデバッグログを出すか。
     */
    debug?: boolean;
}

const DEFAULT_EVENT_NAME = "engine://event";

export function createTauriEngineClient(options: TauriEngineClientOptions = {}): EngineClient {
    return createTauriClient(options);
}

export function createTauriBatchEngineClient(): EngineClient {
    return createTauriClient({ useMockOnError: false }, crypto.randomUUID());
}

export async function getNativeBatchParallelism(): Promise<number> {
    const { hardwareConcurrency } = await tauriInvoke<ThreadInfo>("engine_thread_info");
    return hardwareConcurrency;
}

function createTauriClient(options: TauriEngineClientOptions, workerId?: string): EngineClient {
    const {
        defaultMaterialLevel,
        ipc: ipcOverrides,
        useMockOnError = true,
        eventName = DEFAULT_EVENT_NAME,
        ...initDefaults
    } = options;
    const debug = options.debug ?? false;

    const mock = createMockEngineClient();
    const listeners = new Set<EngineEventHandler>();
    const mockSubscriptions = new Map<EngineEventHandler, () => void>();
    const ipc: TauriIpc = {
        invoke: ipcOverrides?.invoke ?? tauriInvoke,
        listen: ipcOverrides?.listen ?? tauriListen,
    };

    const invoke = async <T>(operation: string, args?: Record<string, unknown>) => {
        try {
            if (workerId === undefined) {
                return args === undefined
                    ? await ipc.invoke<T>(`engine_${operation}`)
                    : await ipc.invoke<T>(`engine_${operation}`, args);
            }
            return await ipc.invoke<T>(`engine_batch_${operation}`, { workerId, ...args });
        } catch (reason) {
            throw toEngineCommandError(reason);
        }
    };
    let selection: { kind: "nnue"; key: string } | { kind: "material"; level: number } | null =
        null;
    let fvScale = 0;
    let activeBatchSearch: string | null = null;
    let issuedBatchSearch = 0;
    let batchSearchWatermark = 0;

    const retireBatchSearches = () => {
        batchSearchWatermark = issuedBatchSearch;
        activeBatchSearch = null;
    };

    let usingMock = false;
    let eventSubscription: NativeEventSubscription | null = null;
    let nativeLifecycleGeneration = 0;
    let cachedThreadInfo: ThreadInfo | null = null;

    // engine_thread_info を取れていない（初期化前・取得失敗・モック）ときの値。実際に動いている数は
    // 分からないので activeThreads は 0（不明）にする。1 を返すと、呼び出し側が「1 スレッドで動いた」と記録する。
    const defaultThreadInfo: ThreadInfo = {
        activeThreads: 0,
        maxThreads: 1,
        threadedAvailable: true,
        hardwareConcurrency: 1,
    };

    const fetchThreadInfo = async (): Promise<ThreadInfo> => {
        try {
            const response = await (workerId === undefined
                ? ipc.invoke<ThreadInfo>("engine_thread_info")
                : ipc.invoke<ThreadInfo>("engine_thread_info", { workerId }));
            return {
                activeThreads: response.activeThreads,
                maxThreads: response.maxThreads,
                threadedAvailable: response.threadedAvailable,
                hardwareConcurrency: response.hardwareConcurrency,
            };
        } catch (error) {
            if (debug) {
                console.warn("[engine-tauri] Failed to fetch thread info, using defaults:", error);
            }
            return defaultThreadInfo;
        }
    };

    const emit = (event: EngineEvent) => {
        if (debug) {
            console.info("[engine-tauri] emit", { listenerCount: listeners.size, event });
        }
        for (const handler of listeners) {
            handler(event);
        }
    };

    const attachListenersToMock = () => {
        for (const handler of listeners) {
            if (mockSubscriptions.has(handler)) continue;
            mockSubscriptions.set(handler, mock.subscribe(handler));
        }
    };

    const detachMockSubscriptions = () => {
        for (const unsubscribe of mockSubscriptions.values()) {
            unsubscribe();
        }
        mockSubscriptions.clear();
    };

    const releaseNativeListener = (unlisten?: UnlistenFn) => {
        try {
            void Promise.resolve(unlisten?.()).catch(() => undefined);
        } catch {
            // The client no longer owns this listener even if native cleanup fails.
        }
    };

    const clearEventSubscription = () => {
        const current = eventSubscription;
        eventSubscription = null;
        releaseNativeListener(current?.unlisten);
    };

    const invalidateNativeLifecycle = () => {
        nativeLifecycleGeneration += 1;
        clearEventSubscription();
    };

    const isNativeOperationCurrent = (generation: number) =>
        workerId !== undefined || generation === nativeLifecycleGeneration;

    const cancelledNativeSearch = () =>
        new DOMException("Native search was cancelled", "AbortError");

    const switchToMock = async () => {
        usingMock = true;
        clearEventSubscription();
        attachListenersToMock();
    };

    const ensureEventSubscription = async () => {
        if (workerId !== undefined || usingMock) return;
        if (eventSubscription) return eventSubscription.ready;

        const current: NativeEventSubscription = {
            // Share one registration before IPC starts, including if listen throws synchronously.
            ready: Promise.resolve().then(async () => {
                if (eventSubscription !== current) return;
                try {
                    if (debug) {
                        console.info("[engine-tauri] subscribing to", eventName);
                    }
                    const unlisten = await ipc.listen<EngineEvent>(eventName, (evt) => {
                        if (eventSubscription !== current) return;
                        if (debug) {
                            console.info("[engine-tauri] event", evt.payload);
                        }
                        emit(normalizeEngineEvent(evt.payload));
                    });
                    if (eventSubscription === current) current.unlisten = unlisten;
                    else releaseNativeListener(unlisten);
                } catch (error) {
                    if (eventSubscription !== current) return;
                    eventSubscription = null;
                    console.error("Failed to subscribe to engine events:", error);
                    if (useMockOnError === false) throw error;
                    await switchToMock();
                }
            }),
        };
        eventSubscription = current;
        return current.ready;
    };

    const handleIpcError = async (error: unknown) => {
        if (useMockOnError === false) throw error;
        await switchToMock();
    };

    const runOrMock = async <T>(fn: () => Promise<T>, mockFn: () => Promise<T>): Promise<T> => {
        if (usingMock) return mockFn();
        try {
            const result = await fn();
            return result;
        } catch (error) {
            await handleIpcError(error);
            return mockFn();
        }
    };

    return {
        async getBookEngineInfo() {
            if (usingMock) throw new Error("簡易エンジンの実行ファイルがありません");
            const actual = await ipc.invoke<Record<string, string>>("engine_record_options", {
                workerId,
            });
            return {
                sha256: await nativeEngineHash(),
                options: actual,
                defaults: {
                    DrawValueBlack: "-2",
                    DrawValueWhite: "-2",
                },
            };
        },
        analysis:
            workerId === undefined
                ? undefined
                : createNativeAnalysis(invoke, () => !usingMock && cachedThreadInfo !== null),
        async init(initOpts) {
            const generation = nativeLifecycleGeneration;
            const mergedInitOpts =
                initOpts ?? (Object.keys(initDefaults).length > 0 ? initDefaults : undefined);
            if (usingMock) return mock.init(mergedInitOpts);

            try {
                await invoke("init", { opts: mergedInitOpts });
                if (!isNativeOperationCurrent(generation)) return;
                await ensureEventSubscription();
                if (!isNativeOperationCurrent(generation)) return;
                const info = await fetchThreadInfo();
                if (isNativeOperationCurrent(generation)) cachedThreadInfo = info;
            } catch (error) {
                if (!isNativeOperationCurrent(generation)) return;
                await handleIpcError(error);
                if (isNativeOperationCurrent(generation)) await mock.init(mergedInitOpts);
            }
        },
        async loadPosition(sfen, moves, options?: LoadPositionOptions) {
            return runOrMock(
                () =>
                    invoke("position", {
                        sfen,
                        moves,
                        // Tauri は、JS 側の camelCase の名前を Rust 側の `pass_rights` に対応づける。
                        passRights: options?.passRights,
                    }),
                () => mock.loadPosition(sfen, moves, options),
            );
        },
        async search(params: SearchParams): Promise<SearchHandle> {
            if (usingMock) return mock.search(params);

            const generation = nativeLifecycleGeneration;
            try {
                if (workerId !== undefined) {
                    const searchId = crypto.randomUUID();
                    const request = ++issuedBatchSearch;
                    let rejected = false;
                    const admit = () => {
                        if (rejected) return false;
                        if (request > batchSearchWatermark) {
                            batchSearchWatermark = request;
                            activeBatchSearch = searchId;
                        }
                        return activeBatchSearch === searchId;
                    };
                    let finishSearch!: () => void;
                    const finished = new Promise<void>((resolve) => {
                        finishSearch = resolve;
                    });
                    const events = new Channel<EngineEvent>((event) => {
                        const terminal = event.type === "bestmove" || event.type === "error";
                        if (terminal) finishSearch();
                        // A batch channel only emits after the native worker admits the search,
                        // but its first event may arrive before the IPC response.
                        if (!admit()) return;
                        if (terminal) activeBatchSearch = null;
                        emit(normalizeEngineEvent(event));
                    });
                    try {
                        await invoke("search", { params, searchId, events });
                        admit();
                    } catch (error) {
                        rejected = true;
                        if (activeBatchSearch === searchId) activeBatchSearch = null;
                        throw error;
                    }
                    return {
                        cancel: async () => {
                            await invoke("stop", { searchId });
                            if (activeBatchSearch === searchId) await finished;
                        },
                    };
                }
                await ensureEventSubscription();
                if (!isNativeOperationCurrent(generation)) throw cancelledNativeSearch();
                if (usingMock) return mock.search(params);
                const evaluator =
                    selection?.kind === "nnue"
                        ? { ...selection, fvScale }
                        : (selection ??
                          (defaultMaterialLevel === undefined
                              ? null
                              : { kind: "material", level: defaultMaterialLevel }));
                await invoke("search", { params, evaluator });
                if (!isNativeOperationCurrent(generation)) throw cancelledNativeSearch();
                return {
                    cancel: async () => {
                        if (isNativeOperationCurrent(generation)) {
                            await ipc.invoke("engine_stop").catch(() => undefined);
                        }
                    },
                };
            } catch (error) {
                if (!isNativeOperationCurrent(generation)) throw cancelledNativeSearch();
                await handleIpcError(error);
                if (!isNativeOperationCurrent(generation)) throw cancelledNativeSearch();
                return mock.search(params);
            }
        },
        async stop() {
            retireBatchSearches();
            return runOrMock(
                () => invoke("stop"),
                () => mock.stop(),
            );
        },
        async setOption(name, value) {
            return runOrMock(
                async () => {
                    await invoke("option", { name, value });
                    if (workerId === undefined) {
                        if (name === "MaterialLevel")
                            selection = { kind: "material", level: Number(value) };
                        if (name === "FV_SCALE") fvScale = Number(value);
                    }
                    // Update cache if Threads option was changed
                    if (name === "Threads") {
                        cachedThreadInfo = await fetchThreadInfo();
                    }
                },
                () => mock.setOption(name, value),
            );
        },
        subscribe(handler) {
            listeners.add(handler);
            if (debug) {
                console.info("[engine-tauri] subscribe", { listenerCount: listeners.size });
            }
            if (usingMock && !mockSubscriptions.has(handler)) {
                mockSubscriptions.set(handler, mock.subscribe(handler));
            }

            return () => {
                listeners.delete(handler);
                const unsubscribe = mockSubscriptions.get(handler);
                if (unsubscribe) {
                    unsubscribe();
                    mockSubscriptions.delete(handler);
                }
                if (debug) {
                    console.info("[engine-tauri] unsubscribe", { listenerCount: listeners.size });
                }
            };
        },
        async dispose() {
            invalidateNativeLifecycle();
            retireBatchSearches();
            await runOrMock(
                async () => {
                    if (workerId !== undefined) await invoke("dispose");
                    else await invoke("stop").catch(() => undefined);
                },
                () => mock.dispose(),
            );
            detachMockSubscriptions();
            listeners.clear();
            selection = null;
            fvScale = 0;
            cachedThreadInfo = null;
        },
        getThreadInfo(): ThreadInfo {
            // モックに切り替わった後は、その前に取れた値は動いていないエンジンの数になる。
            if (usingMock) return defaultThreadInfo;
            return cachedThreadInfo ?? defaultThreadInfo;
        },
        async reset(): Promise<void> {
            invalidateNativeLifecycle();
            retireBatchSearches();
            // モック使用中の場合はモックをリセット
            if (usingMock) {
                await mock.dispose();
                usingMock = false;
                detachMockSubscriptions();
            }

            // 進行中の検索を停止
            try {
                await invoke(workerId === undefined ? "stop" : "dispose");
            } catch {
                // ignore stop errors during reset
            }

            // キャッシュをクリア
            selection = null;
            fvScale = 0;
            cachedThreadInfo = null;

            // Note: init() は呼び出し側が明示的に呼ぶ必要がある
        },
        async loadNnue(nnueId: string, layerStacks?: LayerStacksOptions): Promise<void> {
            return runOrMock(
                async () => {
                    const args = { nnueId, layerStacks };
                    if (workerId === undefined) {
                        const key = await invoke<string>("load_nnue", { args });
                        selection = { kind: "nnue", key };
                    } else {
                        await invoke("load_nnue", { args });
                    }
                },
                async () => {
                    // モックではNNUEロードは no-op
                },
            );
        },
    };
}

export async function getLegalMoves(params: LegalMovesParams): Promise<string[]> {
    const ipc = {
        invoke: params.ipc?.invoke ?? tauriInvoke,
    };
    try {
        const result = await ipc.invoke<string[]>("engine_legal_moves", {
            sfen: params.sfen,
            moves: params.moves,
            passRights: params.passRights,
        });
        return result;
    } catch (error) {
        console.error("Failed to get legal moves:", error);
        return [];
    }
}

/** NNUE フォーマット情報 */
interface NnueFormatInfo {
    architecture: string;
    l1Dimension: number;
    l2Dimension: number;
    l3Dimension: number;
    activation: string;
    versionHeader: string;
}

/**
 * NNUE ファイルのフォーマット情報を検出
 * @param header NNUE ファイルのヘッダー（Uint8Array）
 * @param fileSize ファイル全体のサイズ
 */
export async function detect_nnue_format(
    header: Uint8Array,
    fileSize: number,
): Promise<NnueFormatInfo> {
    // Uint8Array を Base64 に変換
    const headerBase64 = btoa(String.fromCharCode(...header));
    return tauriInvoke<NnueFormatInfo>("detect_nnue_format_cmd", {
        args: { header: headerBase64, fileSize },
    });
}

/**
 * NNUE ファイルが互換性があるか確認
 * @param header NNUE ファイルのヘッダー（Uint8Array）
 * @param fileSize ファイル全体のサイズ
 */
export async function is_nnue_compatible(header: Uint8Array, fileSize: number): Promise<boolean> {
    // Uint8Array を Base64 に変換
    const headerBase64 = btoa(String.fromCharCode(...header));
    return tauriInvoke<boolean>("is_nnue_compatible_cmd", {
        args: { header: headerBase64, fileSize },
    });
}
