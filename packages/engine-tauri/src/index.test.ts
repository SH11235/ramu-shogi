import type { EngineEvent } from "@shogi/engine-client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TauriIpc } from "./index";
import { createTauriEngineClient, getLegalMoves } from "./index";

type SearchChannel = { onmessage: (event: EngineEvent) => void };

vi.mock("@tauri-apps/api/core", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@tauri-apps/api/core")>()),
    Channel: vi.fn(function (this: SearchChannel, onmessage: SearchChannel["onmessage"]) {
        this.onmessage = onmessage;
    }),
}));

describe("createTauriEngineClient", () => {
    let mockInvoke: ReturnType<typeof vi.fn>;
    let mockIpc: TauriIpc;

    const params = { limits: { maxDepth: 1 } };
    const events = expect.anything();
    const oldMove: EngineEvent = { type: "bestmove", move: "2g2f" };
    const newMove: EngineEvent = { type: "bestmove", move: "7g7f" };

    const deliver = (index: number, event: unknown) => {
        const searches = mockInvoke.mock.calls.filter(([command]) => command === "engine_search");
        (searches[index][1].events as SearchChannel).onmessage(event as EngineEvent);
    };

    const deferred = () => {
        let resolve!: () => void;
        let reject!: (reason: unknown) => void;
        const promise = new Promise<void>((done, fail) => {
            resolve = done;
            reject = fail;
        });
        return { promise, resolve, reject };
    };

    const holdSearchReplies = () => {
        const replies: ReturnType<typeof deferred>[] = [];
        mockInvoke.mockImplementation((command: string) => {
            if (command !== "engine_search") return Promise.resolve();
            const reply = deferred();
            replies.push(reply);
            return reply.promise;
        });
        return replies;
    };

    const record = (client: ReturnType<typeof createTauriEngineClient>) => {
        const handler = vi.fn();
        client.subscribe(handler);
        return handler;
    };

    beforeEach(() => {
        mockInvoke = vi.fn().mockResolvedValue(undefined);
        mockIpc = { invoke: mockInvoke as TauriIpc["invoke"] };
    });

    afterEach(() => {
        vi.clearAllMocks();
        vi.unstubAllGlobals();
    });

    describe("検索の通知の届け先", () => {
        it("ほかのクライアントの検索の通知は届かない", async () => {
            const game = createTauriEngineClient({ ipc: mockIpc });
            const analysis = createTauriEngineClient({ ipc: mockIpc });
            const gameEvents = record(game);
            const analysisEvents = record(analysis);
            await analysis.search(params);
            await game.search(params);

            deliver(0, oldMove);
            deliver(1, newMove);

            expect(gameEvents.mock.calls).toEqual([[newMove]]);
            expect(analysisEvents.mock.calls).toEqual([[oldMove]]);
        });

        it("検索の返事より先に届いた最善手も渡す", async () => {
            const replies = holdSearchReplies();
            const client = createTauriEngineClient({ ipc: mockIpc });
            const handler = record(client);
            const search = client.search(params);
            deliver(0, newMove);
            expect(handler.mock.calls).toEqual([[newMove]]);
            replies[0].resolve();
            await search;
        });

        it("stop で止めた検索の最善手は渡す", async () => {
            const client = createTauriEngineClient({ ipc: mockIpc });
            const handler = record(client);
            await client.search(params);
            await client.stop();
            deliver(0, oldMove);
            expect(handler.mock.calls).toEqual([[oldMove]]);
        });

        it.each(["前", "後"])(
            "次の検索が断られても、前の検索の最善手は、断りの返事の%sに届いたものを渡す",
            async (order) => {
                const replies = holdSearchReplies();
                const client = createTauriEngineClient({ ipc: mockIpc, useMockOnError: false });
                const handler = record(client);
                const running = client.search(params);
                replies[0].resolve();
                await running;

                const refused = client.search(params).catch((reason: unknown) => reason);
                if (order === "前") deliver(0, oldMove);
                replies[1].reject({ code: "csaGameRunning", message: "reserved" });
                expect(await refused).toMatchObject({ code: "csaGameRunning" });
                if (order === "後") deliver(0, oldMove);
                expect(handler.mock.calls).toEqual([[oldMove]]);
            },
        );

        it.each(["前", "後"])(
            "検索を始められなかった知らせは、断りの返事の%sでも渡す",
            async (order) => {
                const replies = holdSearchReplies();
                const client = createTauriEngineClient({ ipc: mockIpc, useMockOnError: false });
                const handler = record(client);
                const failure: EngineEvent = { type: "error", message: "no kings" };
                const refused = client.search(params).catch((reason: unknown) => reason);
                if (order === "前") deliver(0, failure);
                replies[0].reject("no kings");
                await refused;
                if (order === "後") deliver(0, failure);
                expect(handler.mock.calls).toEqual([[failure]]);
            },
        );

        it("モックに切り替わった後に届いた通知は渡さない", async () => {
            const client = createTauriEngineClient({ ipc: mockIpc });
            const handler = record(client);
            await client.search(params);
            mockInvoke.mockRejectedValueOnce(new Error("IPC failed"));
            await client.loadPosition("startpos");
            deliver(0, oldMove);
            expect(handler).not.toHaveBeenCalled();
        });

        it.each(["dispose", "reset"] as const)(
            "%s の前の検索は、後から届いた通知を渡さず、次の検索にも混ざらない",
            async (method) => {
                const replies = holdSearchReplies();
                const client = createTauriEngineClient({ ipc: mockIpc });
                const old = client.search(params).catch((reason: unknown) => reason);
                await client[method]?.();
                const handler = record(client);
                deliver(0, oldMove);

                const current = client.search(params);
                replies[1].resolve();
                await current;
                deliver(0, oldMove);
                replies[0].resolve();
                expect(await old).toMatchObject({ name: "AbortError" });
                deliver(0, oldMove);
                deliver(1, newMove);
                expect(handler.mock.calls).toEqual([[newMove]]);
            },
        );

        it("does not switch to mock when an init superseded by reset fails", async () => {
            const stale = deferred();
            mockInvoke.mockReturnValueOnce(stale.promise);
            const client = createTauriEngineClient({ ipc: mockIpc });
            const handler = record(client);
            const prior = client.init();
            await client.reset?.();
            await client.init();
            stale.reject(new Error("superseded"));
            await prior;

            await client.search(params);
            deliver(0, newMove);
            expect(handler.mock.calls).toEqual([[newMove]]);
        });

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
            const client = createTauriEngineClient({ ipc: mockIpc });
            const stale = client.search({ limits: { maxDepth: 1 } }).catch((e: unknown) => e);
            await vi.waitFor(() =>
                expect(mockInvoke).toHaveBeenCalledWith("engine_search", {
                    params: { limits: { maxDepth: 1 } },
                    evaluator: null,
                    events,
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
                events,
            });
            await client.dispose();
        });

        it("does not stop a fresh native search when an old handle is cancelled after reset", async () => {
            mockInvoke.mockResolvedValue(undefined);
            const client = createTauriEngineClient({ ipc: mockIpc, useMockOnError: false });
            const prior = await client.search({ limits: { maxDepth: 1 } });
            await client.reset?.();
            await client.search({ limits: { maxDepth: 2 } });
            await prior.cancel();
            expect(mockInvoke.mock.calls.filter(([command]) => command === "engine_stop")).toEqual([
                ["engine_stop"],
            ]);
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
            expect(mockInvoke).toHaveBeenLastCalledWith("engine_search", {
                params,
                evaluator: { kind: "nnue", key: "key-a", fvScale: 16 },
                events,
            });
            await a.setOption("MaterialLevel", 1);
            await a.search(params);
            expect(mockInvoke).toHaveBeenLastCalledWith("engine_search", {
                params,
                evaluator: { kind: "material", level: 1 },
                events,
            });
            await b.search(params);
            expect(mockInvoke).toHaveBeenLastCalledWith("engine_search", {
                params,
                evaluator: { kind: "nnue", key: "key-b", fvScale: 24 },
                events,
            });
            await b.reset?.();
            await b.search(params);
            expect(mockInvoke).toHaveBeenLastCalledWith("engine_search", {
                params,
                evaluator: null,
                events,
            });
        });
        it("使っている評価関数を、使い終わるまで整理で消させない", async () => {
            const held = new Set<string>();
            vi.stubGlobal("navigator", {
                locks: {
                    request: (name: string, _options: unknown, work: () => Promise<void>) => {
                        held.add(name);
                        return work().finally(() => held.delete(name));
                    },
                },
            });
            const client = createTauriEngineClient({ ipc: mockIpc, useMockOnError: false });
            await client.loadNnue?.("a");
            await client.loadNnue?.("b");
            await client.stop();
            await vi.waitFor(() => expect([...held]).toEqual(["shogi-nnue-in-use:b"]));
            await client.reset?.();
            await vi.waitFor(() => expect([...held]).toEqual([]));

            await client.loadNnue?.("b");
            expect([...held]).toEqual(["shogi-nnue-in-use:b"]);
            await client.dispose();
            await vi.waitFor(() => expect([...held]).toEqual([]));
        });
        it("評価関数を指定しない対局とリセット後の対局は駒得で読む", async () => {
            const client = createTauriEngineClient({
                ipc: mockIpc,
                defaultMaterialLevel: 9,
                useMockOnError: false,
            });
            const params = { limits: { maxDepth: 1 } };
            const materialRequest = {
                params,
                evaluator: { kind: "material", level: 9 },
                events,
            };
            await client.search(params);
            expect(mockInvoke).toHaveBeenLastCalledWith("engine_search", materialRequest);
            mockInvoke.mockResolvedValueOnce("model-key");
            await client.loadNnue?.("model-id");
            await client.search(params);
            expect(mockInvoke).toHaveBeenLastCalledWith("engine_search", {
                params,
                evaluator: { kind: "nnue", key: "model-key", fvScale: 0 },
                events,
            });
            await client.reset?.();
            await client.search(params);
            expect(mockInvoke).toHaveBeenLastCalledWith("engine_search", materialRequest);
        });
        it("init で IPC を呼び出す", async () => {
            mockInvoke.mockResolvedValue(undefined);

            const client = createTauriEngineClient({
                ipc: mockIpc,
            });

            await client.init();

            expect(mockInvoke).toHaveBeenCalledWith("engine_init", { opts: undefined });
        });

        it("init オプションを正しく渡す", async () => {
            mockInvoke.mockResolvedValue(undefined);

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

            const client = createTauriEngineClient({
                ipc: mockIpc,
            });

            await client.init();
            const handle = await client.search({ limits: { maxDepth: 10 } });

            expect(mockInvoke).toHaveBeenCalledWith("engine_search", {
                params: { limits: { maxDepth: 10 } },
                evaluator: null,
                events,
            });
            expect(handle.cancel).toBeInstanceOf(Function);
        });

        it("stop で IPC を呼び出す", async () => {
            mockInvoke.mockResolvedValue(undefined);

            const client = createTauriEngineClient({
                ipc: mockIpc,
            });

            await client.stop();

            expect(mockInvoke).toHaveBeenCalledWith("engine_stop");
        });

        it("setOption で IPC を呼び出す", async () => {
            mockInvoke.mockResolvedValue(undefined);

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

        it("届いたイベントの null の項目を落としてからハンドラに渡す", async () => {
            const client = createTauriEngineClient({ ipc: mockIpc });
            const handler = record(client);
            await client.search(params);
            deliver(0, { type: "info", depth: 0, nodes: 0, scoreCp: null, scoreMate: null });
            expect(handler).toHaveBeenCalledWith({ type: "info", depth: 0, nodes: 0 });
        });

        it("unsubscribe でハンドラを削除する", async () => {
            const client = createTauriEngineClient({ ipc: mockIpc });
            const handler = vi.fn();
            const unsubscribe = client.subscribe(handler);
            await client.search(params);
            unsubscribe();
            deliver(0, newMove);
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
            const client = createTauriEngineClient({ ipc: mockIpc });
            await client.init();
            expect(client.getThreadInfo?.().activeThreads).toBe(4);
        });

        it("初期化前・取得に失敗したときは activeThreads を 0（不明）にする", async () => {
            mockInvoke.mockImplementation(async (command: string) => {
                if (command === "engine_thread_info") throw new Error("not available");
            });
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

            const client = createTauriEngineClient({
                ipc: mockIpc,
            });

            await client.init();
            await client.dispose();

            expect(mockInvoke).toHaveBeenCalledWith("engine_stop");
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
