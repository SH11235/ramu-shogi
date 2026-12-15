import type { EngineEvent } from "@shogi/engine-client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ipcEvents from "../fixtures/ipc-events.json";
import type { TauriIpc } from "./index";
import { createTauriEngineClient, getLegalMoves } from "./index";

describe("createTauriEngineClient", () => {
    let mockInvoke: ReturnType<typeof vi.fn>;
    let mockListen: ReturnType<typeof vi.fn>;
    let mockUnlisten: ReturnType<typeof vi.fn<() => void>>;
    let mockIpc: TauriIpc;

    const deferredListen = () => {
        let resolve!: (off: () => void) => void;
        let reject!: (reason: Error) => void;
        const promise = new Promise<() => void>((done, fail) => {
            resolve = done;
            reject = fail;
        });
        return { promise, resolve, reject };
    };

    beforeEach(() => {
        mockInvoke = vi.fn();
        mockListen = vi.fn();
        mockUnlisten = vi.fn<() => void>();
        mockIpc = {
            invoke: mockInvoke as TauriIpc["invoke"],
            listen: mockListen as TauriIpc["listen"],
        };
    });

    afterEach(() => {
        vi.clearAllMocks();
    });

    describe("native event subscription ownership", () => {
        it("shares one pending registration across concurrent init and search", async () => {
            const pending = deferredListen();
            mockInvoke.mockResolvedValue(undefined);
            mockListen.mockImplementation(() => pending.promise);
            const client = createTauriEngineClient({ ipc: mockIpc, useMockOnError: false });
            const callback = vi.fn();
            client.subscribe(callback);

            const operations = [
                client.init(),
                client.init(),
                client.search({ limits: { maxDepth: 1 } }),
            ];
            await vi.waitFor(() => expect(mockListen).toHaveBeenCalled());
            pending.resolve(mockUnlisten);
            await Promise.all(operations);
            expect(mockListen).toHaveBeenCalledTimes(1);
            mockListen.mock.calls[0][1]({ payload: { type: "bestmove", move: "7g7f" } });
            expect(callback).toHaveBeenCalledTimes(1);
            await client.dispose();
            expect(mockUnlisten).toHaveBeenCalledTimes(1);
        });

        it("shares a failed registration and lets the next init retry", async () => {
            const pending = deferredListen();
            const failed = new Error("IPC listen failed");
            const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
            mockInvoke.mockResolvedValue(undefined);
            mockListen
                .mockImplementationOnce(() => pending.promise)
                .mockResolvedValue(mockUnlisten);
            const client = createTauriEngineClient({ ipc: mockIpc, useMockOnError: false });

            try {
                const operations = Promise.allSettled([client.init(), client.init()]);
                await vi.waitFor(() => expect(mockListen).toHaveBeenCalled());
                pending.reject(failed);
                expect(await operations).toEqual([
                    { status: "rejected", reason: failed },
                    { status: "rejected", reason: failed },
                ]);
                expect(mockListen).toHaveBeenCalledTimes(1);
                await client.init();
                expect(mockListen).toHaveBeenCalledTimes(2);
                await client.dispose();
                expect(mockUnlisten).toHaveBeenCalledTimes(1);
            } finally {
                consoleError.mockRestore();
            }
        });

        it("does not switch a new subscription to mock after a stale registration fails", async () => {
            const stale = deferredListen();
            mockInvoke.mockResolvedValue(undefined);
            mockListen.mockImplementationOnce(() => stale.promise).mockResolvedValue(mockUnlisten);
            const client = createTauriEngineClient({ ipc: mockIpc });
            const callback = vi.fn();
            client.subscribe(callback);

            const prior = client.init();
            await vi.waitFor(() => expect(mockListen).toHaveBeenCalledTimes(1));
            await client.reset?.();
            await client.init();
            stale.reject(new Error("superseded"));
            await prior;
            expect(mockUnlisten).not.toHaveBeenCalled();

            mockListen.mock.calls[1][1]({ payload: { type: "bestmove", move: "7g7f" } });
            expect(callback).toHaveBeenCalledTimes(1);
            await client.dispose();
            expect(mockUnlisten).toHaveBeenCalledTimes(1);
        });

        it.each(["dispose", "reset"] as const)(
            "does not start an old search after %s releases its pending registration",
            async (method) => {
                const stale = deferredListen();
                const staleOff = vi.fn(async () => {
                    throw new Error("native unsubscribe failed");
                });
                mockInvoke.mockResolvedValue(undefined);
                mockListen
                    .mockImplementationOnce(() => stale.promise)
                    .mockResolvedValue(mockUnlisten);
                const client = createTauriEngineClient({ ipc: mockIpc });
                const callback = vi.fn();
                client.subscribe(callback);

                const old = client.search({ limits: { maxDepth: 1 } });
                const outcome = old.catch((reason: unknown) => reason);
                await vi.waitFor(() => expect(mockListen).toHaveBeenCalledTimes(1));
                await client[method]?.();
                await client.search({ limits: { maxDepth: 2 } });

                stale.resolve(staleOff);
                expect(await outcome).toMatchObject({ name: "AbortError" });
                expect(
                    mockInvoke.mock.calls.filter(([command]) => command === "engine_search"),
                ).toEqual([
                    ["engine_search", { params: { limits: { maxDepth: 2 } }, evaluator: null }],
                ]);
                expect(callback).not.toHaveBeenCalled();
                expect(staleOff).toHaveBeenCalledTimes(1);
                await client.dispose();
            },
        );

        it("does not restore old thread information after a newer native init", async () => {
            const oldInfo = {
                activeThreads: 8,
                maxThreads: 8,
                threadedAvailable: true,
                hardwareConcurrency: 8,
            };
            const newInfo = {
                activeThreads: 2,
                maxThreads: 8,
                threadedAvailable: true,
                hardwareConcurrency: 8,
            };
            let resolveInfo!: (info: typeof oldInfo) => void;
            const oldResult = new Promise<typeof oldInfo>((resolve) => {
                resolveInfo = resolve;
            });
            mockInvoke
                .mockResolvedValueOnce(undefined)
                .mockReturnValueOnce(oldResult)
                .mockResolvedValueOnce(undefined)
                .mockResolvedValueOnce(undefined)
                .mockResolvedValueOnce(newInfo);
            mockListen.mockResolvedValue(mockUnlisten);
            const client = createTauriEngineClient({ ipc: mockIpc, useMockOnError: false });
            const prior = client.init();
            await vi.waitFor(() => expect(mockInvoke).toHaveBeenCalledWith("engine_thread_info"));
            await client.reset?.();
            await client.init();
            expect(client.getThreadInfo?.()).toEqual(newInfo);
            resolveInfo(oldInfo);
            await prior;
            expect(client.getThreadInfo?.()).toEqual(newInfo);
        });

        it("does not enter mock fallback when a sent native search rejects after reset", async () => {
            let rejectOld!: (reason: Error) => void;
            const oldResult = new Promise<never>((_, reject) => {
                rejectOld = reject;
            });
            mockInvoke.mockReturnValueOnce(oldResult).mockResolvedValue(undefined);
            mockListen.mockResolvedValue(mockUnlisten);
            const client = createTauriEngineClient({ ipc: mockIpc });
            const stale = client.search({ limits: { maxDepth: 1 } }).catch((e: unknown) => e);
            await vi.waitFor(() =>
                expect(mockInvoke).toHaveBeenCalledWith("engine_search", {
                    params: { limits: { maxDepth: 1 } },
                    evaluator: null,
                }),
            );
            await client.reset?.();
            await client.search({ limits: { maxDepth: 2 } });
            rejectOld(new Error("old response"));
            expect(await stale).toMatchObject({ name: "AbortError" });

            // If the failure entered mock mode, this new request would not reach IPC.
            await client.search({ limits: { maxDepth: 3 } });
            expect(mockInvoke).toHaveBeenLastCalledWith("engine_search", {
                params: { limits: { maxDepth: 3 } },
                evaluator: null,
            });
            await client.dispose();
        });

        it("does not stop a fresh native search when an old handle is cancelled after reset", async () => {
            mockInvoke.mockResolvedValue(undefined);
            mockListen.mockResolvedValue(mockUnlisten);
            const client = createTauriEngineClient({ ipc: mockIpc, useMockOnError: false });
            const prior = await client.search({ limits: { maxDepth: 1 } });
            await client.reset?.();
            await client.search({ limits: { maxDepth: 2 } });
            await prior.cancel();
            expect(mockInvoke.mock.calls.filter(([command]) => command === "engine_stop")).toEqual([
                ["engine_stop"],
            ]);
        });

        it.each(["dispose", "reset"] as const)(
            "releases registration resolved after %s without replacing the new one",
            async (method) => {
                const stale = deferredListen();
                const staleOff = vi.fn();
                const activeOff = vi.fn();
                mockInvoke.mockResolvedValue(undefined);
                mockListen.mockImplementationOnce(() => stale.promise).mockResolvedValue(activeOff);
                const client = createTauriEngineClient({ ipc: mockIpc, useMockOnError: false });

                const prior = client.init();
                await vi.waitFor(() => expect(mockListen).toHaveBeenCalledTimes(1));
                await client[method]?.();
                const listener = vi.fn();
                client.subscribe(listener);
                await client.init();
                stale.resolve(staleOff);
                await prior;

                const evt = { payload: { type: "bestmove", move: "7g7f" } };
                mockListen.mock.calls[0][1](evt);
                expect(listener).not.toHaveBeenCalled();
                mockListen.mock.calls[1][1](evt);
                expect(listener).toHaveBeenCalledTimes(1);
                expect(staleOff).toHaveBeenCalledTimes(1);
                expect(activeOff).not.toHaveBeenCalled();
                await client.dispose();
                expect(activeOff).toHaveBeenCalledTimes(1);
            },
        );
    });

    describe("基本操作", () => {
        it("wraps model loading arguments for the native command", async () => {
            mockInvoke.mockResolvedValue(undefined);
            const client = createTauriEngineClient({ ipc: mockIpc });
            const layerStacks = { bucketMode: "kingrank9" as const };
            await client.loadNnue?.("model-id", layerStacks);
            expect(mockInvoke).toHaveBeenCalledWith("engine_load_nnue", {
                args: { nnueId: "model-id", layerStacks },
            });
        });
        it("メイン探索には各クライアントが最後に選んだ評価を渡す", async () => {
            const a = createTauriEngineClient({ ipc: mockIpc, useMockOnError: false });
            const b = createTauriEngineClient({ ipc: mockIpc });
            const params = { limits: { maxDepth: 1 } };
            mockInvoke.mockResolvedValueOnce("key-a");
            await a.loadNnue?.("a", {
                bucketMode: "kingrank9",
                progressCoeffBase64: "coefficients",
            });
            await a.setOption("FV_SCALE", "16");
            mockInvoke.mockResolvedValueOnce("key-b");
            await b.loadNnue?.("b");
            await b.setOption("FV_SCALE", 24);
            mockInvoke.mockRejectedValueOnce(new Error("invalid model"));
            await expect(a.loadNnue?.("broken")).rejects.toThrow("invalid model");
            await a.search(params);
            expect(mockInvoke).toHaveBeenLastCalledWith("engine_search", {
                params,
                evaluator: { kind: "nnue", key: "key-a", fvScale: 16 },
            });
            await a.setOption("MaterialLevel", 1);
            await a.search(params);
            expect(mockInvoke).toHaveBeenLastCalledWith("engine_search", {
                params,
                evaluator: { kind: "material", level: 1 },
            });
            await b.search(params);
            expect(mockInvoke).toHaveBeenLastCalledWith("engine_search", {
                params,
                evaluator: { kind: "nnue", key: "key-b", fvScale: 24 },
            });
            await b.reset?.();
            await b.search(params);
            expect(mockInvoke).toHaveBeenLastCalledWith("engine_search", {
                params,
                evaluator: null,
            });
        });
        it("評価関数を指定しない対局とリセット後の対局は駒得で読む", async () => {
            const client = createTauriEngineClient({
                ipc: mockIpc,
                defaultMaterialLevel: 9,
                useMockOnError: false,
            });
            const params = { limits: { maxDepth: 1 } };
            const materialRequest = { params, evaluator: { kind: "material", level: 9 } };
            await client.search(params);
            expect(mockInvoke).toHaveBeenLastCalledWith("engine_search", materialRequest);
            mockInvoke.mockResolvedValueOnce("model-key");
            await client.loadNnue?.("model-id");
            await client.search(params);
            expect(mockInvoke).toHaveBeenLastCalledWith("engine_search", {
                params,
                evaluator: { kind: "nnue", key: "model-key", fvScale: 0 },
            });
            await client.reset?.();
            await client.search(params);
            expect(mockInvoke).toHaveBeenLastCalledWith("engine_search", materialRequest);
        });
        it("init で IPC を呼び出す", async () => {
            mockInvoke.mockResolvedValue(undefined);
            mockListen.mockResolvedValue(mockUnlisten);

            const client = createTauriEngineClient({
                ipc: mockIpc,
            });

            await client.init();

            expect(mockInvoke).toHaveBeenCalledWith("engine_init", { opts: undefined });
            expect(mockListen).toHaveBeenCalledWith(ipcEvents.engine, expect.any(Function));
        });

        it("init オプションを正しく渡す", async () => {
            mockInvoke.mockResolvedValue(undefined);
            mockListen.mockResolvedValue(mockUnlisten);

            const client = createTauriEngineClient({
                ipc: mockIpc,
                threads: 4,
                ttSizeMb: 1024,
            });

            await client.init({ multiPv: 3 });

            expect(mockInvoke).toHaveBeenCalledWith("engine_init", {
                opts: { multiPv: 3 },
            });
        });

        it("loadPosition で IPC を呼び出す", async () => {
            mockInvoke.mockResolvedValue(undefined);
            mockListen.mockResolvedValue(mockUnlisten);

            const client = createTauriEngineClient({
                ipc: mockIpc,
            });

            await client.loadPosition("startpos", ["7g7f"]);

            expect(mockInvoke).toHaveBeenCalledWith("engine_position", {
                sfen: "startpos",
                moves: ["7g7f"],
            });
        });

        it("search で IPC を呼び出す", async () => {
            mockInvoke.mockResolvedValue(undefined);
            mockListen.mockResolvedValue(mockUnlisten);

            const client = createTauriEngineClient({
                ipc: mockIpc,
            });

            await client.init();
            const handle = await client.search({ limits: { maxDepth: 10 } });

            expect(mockInvoke).toHaveBeenCalledWith("engine_search", {
                params: { limits: { maxDepth: 10 } },
                evaluator: null,
            });
            expect(handle.cancel).toBeInstanceOf(Function);
        });

        it("stop で IPC を呼び出す", async () => {
            mockInvoke.mockResolvedValue(undefined);
            mockListen.mockResolvedValue(mockUnlisten);

            const client = createTauriEngineClient({
                ipc: mockIpc,
            });

            await client.stop();

            expect(mockInvoke).toHaveBeenCalledWith("engine_stop");
        });

        it("setOption で IPC を呼び出す", async () => {
            mockInvoke.mockResolvedValue(undefined);
            mockListen.mockResolvedValue(mockUnlisten);

            const client = createTauriEngineClient({
                ipc: mockIpc,
            });

            await client.setOption("threads", 4);

            expect(mockInvoke).toHaveBeenCalledWith("engine_option", {
                name: "threads",
                value: 4,
            });
        });
    });

    describe("イベント購読", () => {
        it("subscribe でイベントリスナーを登録する", () => {
            const client = createTauriEngineClient({
                ipc: mockIpc,
            });

            const handler = vi.fn();
            const unsubscribe = client.subscribe(handler);

            expect(unsubscribe).toBeInstanceOf(Function);
        });

        it("イベントが発行されたらハンドラを呼び出す", async () => {
            let eventCallback: ((evt: { payload: EngineEvent }) => void) | null = null;

            mockInvoke.mockResolvedValue(undefined);
            mockListen.mockImplementation(
                (_eventName: string, callback: (evt: { payload: EngineEvent }) => void) => {
                    eventCallback = callback;
                    return Promise.resolve(mockUnlisten);
                },
            );

            const client = createTauriEngineClient({
                ipc: mockIpc,
            });

            const handler = vi.fn();
            client.subscribe(handler);

            await client.init();

            // イベントを発行
            const event: EngineEvent = {
                type: "bestmove",
                move: "7g7f",
            };
            if (eventCallback) {
                (eventCallback as (evt: { payload: EngineEvent }) => void)({ payload: event });
            }

            expect(handler).toHaveBeenCalledWith(event);
        });

        it("届いたイベントの null の項目を落としてからハンドラに渡す", async () => {
            let eventCallback: ((evt: { payload: unknown }) => void) | null = null;
            mockInvoke.mockResolvedValue(undefined);
            mockListen.mockImplementation(
                (_eventName: string, callback: (evt: { payload: unknown }) => void) => {
                    eventCallback = callback;
                    return Promise.resolve(mockUnlisten);
                },
            );
            const client = createTauriEngineClient({ ipc: mockIpc });
            const handler = vi.fn();
            client.subscribe(handler);
            await client.init();

            (eventCallback as unknown as (evt: { payload: unknown }) => void)({
                payload: { type: "info", depth: 0, nodes: 0, scoreCp: null, scoreMate: null },
            });

            expect(handler).toHaveBeenCalledWith({ type: "info", depth: 0, nodes: 0 });
        });

        it("unsubscribe でハンドラを削除する", async () => {
            let eventCallback: ((evt: { payload: EngineEvent }) => void) | null = null;

            mockInvoke.mockResolvedValue(undefined);
            mockListen.mockImplementation(
                (_eventName: string, callback: (evt: { payload: EngineEvent }) => void) => {
                    eventCallback = callback;
                    return Promise.resolve(mockUnlisten);
                },
            );

            const client = createTauriEngineClient({
                ipc: mockIpc,
            });

            const handler = vi.fn();
            const unsubscribe = client.subscribe(handler);

            await client.init();

            // unsubscribe を呼び出す
            unsubscribe();

            // イベントを発行
            const event: EngineEvent = {
                type: "bestmove",
                move: "7g7f",
            };
            if (eventCallback) {
                (eventCallback as (evt: { payload: EngineEvent }) => void)({ payload: event });
            }

            // ハンドラは呼ばれない
            expect(handler).not.toHaveBeenCalled();
        });
    });

    describe("エラーハンドリング", () => {
        it("useMockOnError: true の場合、IPC エラー時にモックにフォールバックする", async () => {
            mockInvoke.mockRejectedValue(new Error("IPC failed"));

            const client = createTauriEngineClient({
                ipc: mockIpc,
                useMockOnError: true,
            });

            // エラーは投げられず、モックが動作する
            await expect(client.init()).resolves.toBeUndefined();
            await expect(client.loadPosition("startpos")).resolves.toBeUndefined();
        });

        it("useMockOnError: false の場合、IPC エラーを投げる", async () => {
            mockInvoke.mockRejectedValue(new Error("IPC failed"));

            const client = createTauriEngineClient({
                ipc: mockIpc,
                useMockOnError: false,
            });

            // エラーが投げられる
            await expect(client.init()).rejects.toThrow("IPC failed");
        });

        it("listen エラー時にモックにフォールバックする (useMockOnError: true)", async () => {
            mockInvoke.mockResolvedValue(undefined);
            mockListen.mockRejectedValue(new Error("Listen failed"));

            const client = createTauriEngineClient({
                ipc: mockIpc,
                useMockOnError: true,
            });

            const handler = vi.fn();
            client.subscribe(handler);

            // init で listen が失敗するが、モックにフォールバック
            await expect(client.init()).resolves.toBeUndefined();
        });
    });

    describe("getThreadInfo", () => {
        it("engine_thread_info で取れた実際のスレッド数を返す", async () => {
            mockInvoke.mockImplementation(async (command: string) =>
                command === "engine_thread_info"
                    ? {
                          activeThreads: 4,
                          maxThreads: 8,
                          threadedAvailable: true,
                          hardwareConcurrency: 8,
                      }
                    : undefined,
            );
            mockListen.mockResolvedValue(mockUnlisten);
            const client = createTauriEngineClient({ ipc: mockIpc });
            await client.init();
            expect(client.getThreadInfo?.().activeThreads).toBe(4);
        });

        it("初期化前・取得に失敗したときは activeThreads を 0（不明）にする", async () => {
            mockInvoke.mockImplementation(async (command: string) => {
                if (command === "engine_thread_info") throw new Error("not available");
            });
            mockListen.mockResolvedValue(mockUnlisten);
            const client = createTauriEngineClient({ ipc: mockIpc });
            expect(client.getThreadInfo?.().activeThreads).toBe(0);
            await client.init();
            expect(client.getThreadInfo?.().activeThreads).toBe(0);
        });

        it("モックに切り替わった後は、前に取れたスレッド数を返さない", async () => {
            mockInvoke.mockImplementation(async (command: string) => {
                if (command === "engine_thread_info") {
                    return {
                        activeThreads: 4,
                        maxThreads: 8,
                        threadedAvailable: true,
                        hardwareConcurrency: 8,
                    };
                }
                if (command === "engine_position") throw new Error("IPC failed");
            });
            mockListen.mockResolvedValue(mockUnlisten);
            const client = createTauriEngineClient({ ipc: mockIpc });
            await client.init();
            expect(client.getThreadInfo?.().activeThreads).toBe(4);
            await client.loadPosition("startpos");
            expect(client.getThreadInfo?.().activeThreads).toBe(0);
        });
    });

    describe("dispose", () => {
        it("dispose でリソースをクリーンアップする", async () => {
            mockInvoke.mockResolvedValue(undefined);
            mockListen.mockResolvedValue(mockUnlisten);

            const client = createTauriEngineClient({
                ipc: mockIpc,
            });

            await client.init();
            await client.dispose();

            expect(mockInvoke).toHaveBeenCalledWith("engine_stop");
            expect(mockUnlisten).toHaveBeenCalled();
        });
    });

    describe("カスタムイベント名", () => {
        it("eventName オプションで独自のイベント名を使用できる", async () => {
            mockInvoke.mockResolvedValue(undefined);
            mockListen.mockResolvedValue(mockUnlisten);

            const client = createTauriEngineClient({
                ipc: mockIpc,
                eventName: "custom://event",
            });

            await client.init();

            expect(mockListen).toHaveBeenCalledWith("custom://event", expect.any(Function));
        });
    });
});

describe("getLegalMoves", () => {
    let mockInvoke: ReturnType<typeof vi.fn>;
    let mockIpc: Partial<TauriIpc>;

    beforeEach(() => {
        mockInvoke = vi.fn();
        mockIpc = {
            invoke: mockInvoke as TauriIpc["invoke"],
        };
    });

    afterEach(() => {
        vi.clearAllMocks();
    });

    it("IPC 経由で合法手を取得する", async () => {
        mockInvoke.mockResolvedValue(["7g7f", "2g2f", "6g6f"]);

        const result = await getLegalMoves({
            sfen: "startpos",
            ipc: mockIpc,
        });

        expect(mockInvoke).toHaveBeenCalledWith("engine_legal_moves", {
            sfen: "startpos",
            moves: undefined,
        });
        expect(result).toEqual(["7g7f", "2g2f", "6g6f"]);
    });

    it("moves パラメータを正しく渡す", async () => {
        mockInvoke.mockResolvedValue(["3c3d", "8c8d"]);

        const result = await getLegalMoves({
            sfen: "startpos",
            moves: ["7g7f"],
            ipc: mockIpc,
        });

        expect(mockInvoke).toHaveBeenCalledWith("engine_legal_moves", {
            sfen: "startpos",
            moves: ["7g7f"],
        });
        expect(result).toEqual(["3c3d", "8c8d"]);
    });

    it("パス権は、Tauri のコマンドの引数名（camelCase の passRights）で渡す", async () => {
        // Rust 側の引数は `pass_rights` だが、Tauri は JS 側の camelCase の名前から対応づける。
        // snake_case で渡すと無視され、パス権が無いものとして扱われる。
        mockInvoke.mockResolvedValue(["pass"]);
        await getLegalMoves({
            sfen: "startpos",
            moves: ["7g7f"],
            passRights: { sente: 1, gote: 2 },
            ipc: mockIpc,
        });
        expect(mockInvoke).toHaveBeenCalledWith("engine_legal_moves", {
            sfen: "startpos",
            moves: ["7g7f"],
            passRights: { sente: 1, gote: 2 },
        });

        mockInvoke.mockResolvedValue(undefined);
        const client = createTauriEngineClient({ ipc: mockIpc });
        await client.loadPosition("startpos", ["7g7f", "pass"], {
            passRights: { sente: 1, gote: 2 },
        });
        expect(mockInvoke).toHaveBeenCalledWith("engine_position", {
            sfen: "startpos",
            moves: ["7g7f", "pass"],
            passRights: { sente: 1, gote: 2 },
        });
    });

    it("エラー時は空配列を返す", async () => {
        mockInvoke.mockRejectedValue(new Error("Failed to get legal moves"));

        const result = await getLegalMoves({
            sfen: "startpos",
            ipc: mockIpc,
        });

        expect(result).toEqual([]);
    });
});
