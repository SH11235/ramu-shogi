import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TauriIpc } from "./index";
import { createTauriEngineClient, getLegalMoves } from "./index";

describe("createTauriEngineClient", () => {
    let mockInvoke: ReturnType<typeof vi.fn>;
    let mockListen: ReturnType<typeof vi.fn>;
    let mockUnlisten: ReturnType<typeof vi.fn<() => void>>;
    let mockIpc: TauriIpc;

    beforeEach(() => {
        let epoch = 0;
        mockInvoke = vi.fn(async (command) =>
            command === "engine_search" ? { epoch: String(++epoch) } : undefined,
        );
        mockListen = vi.fn();
        mockUnlisten = vi.fn<() => void>();
        mockListen.mockResolvedValue(mockUnlisten);
        mockIpc = {
            invoke: mockInvoke as TauriIpc["invoke"],
            listen: mockListen as TauriIpc["listen"],
            webviewLabel: () => "test-webview",
        };
    });

    afterEach(() => {
        vi.clearAllMocks();
    });

    describe("native init lifecycle", () => {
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
            expect(mockInvoke).toHaveBeenLastCalledWith(
                "engine_search",
                expect.objectContaining({
                    params,
                    evaluator: { kind: "nnue", key: "key-a", fvScale: 16 },
                }),
            );
            await a.setOption("MaterialLevel", 1);
            await a.search(params);
            expect(mockInvoke).toHaveBeenLastCalledWith(
                "engine_search",
                expect.objectContaining({
                    params,
                    evaluator: { kind: "material", level: 1 },
                }),
            );
            await b.search(params);
            expect(mockInvoke).toHaveBeenLastCalledWith(
                "engine_search",
                expect.objectContaining({
                    params,
                    evaluator: { kind: "nnue", key: "key-b", fvScale: 24 },
                }),
            );
            await b.reset?.();
            await b.search(params);
            expect(mockInvoke).toHaveBeenLastCalledWith(
                "engine_search",
                expect.objectContaining({
                    params,
                    evaluator: null,
                }),
            );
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
            expect(mockInvoke).toHaveBeenLastCalledWith(
                "engine_search",
                expect.objectContaining(materialRequest),
            );
            mockInvoke.mockResolvedValueOnce("model-key");
            await client.loadNnue?.("model-id");
            await client.search(params);
            expect(mockInvoke).toHaveBeenLastCalledWith(
                "engine_search",
                expect.objectContaining({
                    params,
                    evaluator: { kind: "nnue", key: "model-key", fvScale: 0 },
                }),
            );
            await client.reset?.();
            await client.search(params);
            expect(mockInvoke).toHaveBeenLastCalledWith(
                "engine_search",
                expect.objectContaining(materialRequest),
            );
        });
        it("init で IPC を呼び出す", async () => {
            mockListen.mockResolvedValue(mockUnlisten);

            const client = createTauriEngineClient({
                ipc: mockIpc,
            });

            await client.init();

            expect(mockInvoke).toHaveBeenCalledWith("engine_init", { opts: undefined });
            expect(mockListen).not.toHaveBeenCalled();
        });

        it("init オプションを正しく渡す", async () => {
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
            mockListen.mockResolvedValue(mockUnlisten);

            const client = createTauriEngineClient({
                ipc: mockIpc,
            });

            await client.init();
            const handle = await client.search({ limits: { maxDepth: 10 } });

            expect(mockInvoke).toHaveBeenCalledWith(
                "engine_search",
                expect.objectContaining({
                    params: { limits: { maxDepth: 10 } },
                    evaluator: null,
                }),
            );
            expect(handle.cancel).toBeInstanceOf(Function);
        });

        it("stop で IPC を呼び出す", async () => {
            mockListen.mockResolvedValue(mockUnlisten);

            const client = createTauriEngineClient({
                ipc: mockIpc,
            });

            await client.stop();

            expect(mockInvoke).toHaveBeenCalledWith("engine_stop");
        });

        it("setOption で IPC を呼び出す", async () => {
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
            mockListen.mockResolvedValue(mockUnlisten);

            const client = createTauriEngineClient({
                ipc: mockIpc,
            });

            await client.init();
            await client.dispose();

            expect(mockInvoke).toHaveBeenCalledWith("engine_stop");
            expect(mockUnlisten).not.toHaveBeenCalled();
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
