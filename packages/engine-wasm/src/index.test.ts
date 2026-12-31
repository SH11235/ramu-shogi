import type { EngineEvent } from "@shogi/engine-client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    createWasmEngineClient,
    memoryThreadCap,
    searchUpdateMinNodes,
    studyReadingHashMb,
} from "./index";

import { loadNnueContentHash, loadNnueHeader } from "./nnue/indexed-db";

vi.mock("./nnue/indexed-db", () => ({
    loadNnueHeader: vi.fn(async () => new Uint8Array()),
    loadNnueContentHash: vi.fn(async (): Promise<string | undefined> => undefined),
}));
function denseHeader(mini = false) {
    const ft = mini ? 768 : 1536;
    const threat = mini ? 256 : 512;
    const arch = new TextEncoder().encode(
        `Features=HalfKaHmMerged(Friend)[290025->${ft}x2],Head=DenseConcat,Threat=216720,ThreatWidth=${threat}`,
    );
    const header = new Uint8Array(12 + arch.length);
    const view = new DataView(header.buffer);
    view.setUint32(0, 0x7af32f21, true);
    view.setUint32(8, arch.length, true);
    header.set(arch, 12);
    return header;
}

type WorkerKind = "single" | "threaded";
type MockWorker = {
    postMessage: ReturnType<typeof vi.fn>;
    terminate: ReturnType<typeof vi.fn>;
    onmessage: ((event: MessageEvent) => void) | null;
    onerror: ((error: ErrorEvent) => void) | null;
};

const createMockWorker = (): MockWorker => ({
    postMessage: vi.fn(),
    terminate: vi.fn(),
    onmessage: null,
    onerror: null,
});

describe("createWasmEngineClient", () => {
    let mockWorker: MockWorker;
    let mockWorkerFactory: (kind: WorkerKind) => Worker;

    beforeEach(() => {
        mockWorker = createMockWorker();
        mockWorkerFactory = vi.fn((_kind: WorkerKind) => mockWorker as unknown as Worker);
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.clearAllMocks();
        vi.unstubAllGlobals();
    });

    describe("useMock オプション", () => {
        it("useMock: true の場合、即座にモック実装を使用する", async () => {
            const client = createWasmEngineClient({ useMock: true });

            await client.init();

            // Worker が作成されないことを確認
            expect(mockWorkerFactory).not.toHaveBeenCalled();
        });

        it("useMock: true の場合、全操作がモックで動作する", async () => {
            const client = createWasmEngineClient({ useMock: true });

            const events: EngineEvent[] = [];
            client.subscribe((event) => events.push(event));

            await client.init();
            await client.loadPosition("startpos");
            await client.search({});

            // モックが動作することを確認（エラーが発生しない）
            expect(events.length).toBeGreaterThanOrEqual(0);
        });
    });

    describe("基本操作", () => {
        it("init で Worker にメッセージを送信する", async () => {
            const client = createWasmEngineClient({ workerFactory: mockWorkerFactory });

            const initPromise = client.init();

            expect(mockWorkerFactory).toHaveBeenCalledTimes(1);
            expect(mockWorker.postMessage).toHaveBeenCalledWith(
                expect.objectContaining({
                    type: "init",
                    opts: expect.objectContaining({ backend: "wasm", updateMinNodes: 5_000_000 }),
                    requestId: expect.any(String),
                }),
            );

            // ack を返す
            const call = mockWorker.postMessage.mock.calls[0][0];
            mockWorker.onmessage?.({
                data: { type: "ack", requestId: call.requestId },
            } as MessageEvent);

            await initPromise;
        });

        it("Worker の応答を待っている初期化を中断できる", async () => {
            const client = createWasmEngineClient({ workerFactory: mockWorkerFactory });
            const events: EngineEvent[] = [];
            client.subscribe((event) => events.push(event));
            const init = client.init();
            const oldHandler = mockWorker.onmessage;
            const [{ requestId }] = mockWorker.postMessage.mock.calls[0];

            client.cancelInitialization?.();
            oldHandler?.({ data: { type: "ack", requestId } } as MessageEvent);

            await expect(init).rejects.toThrow("engine initialization cancelled");
            expect(mockWorker.terminate).toHaveBeenCalledTimes(1);
            expect(mockWorkerFactory).toHaveBeenCalledTimes(1);
            expect(events).toEqual([]);
            await client.dispose();
        });

        it("Threads の setOption は Worker に送らず次回 init に反映する", async () => {
            const client = createWasmEngineClient({ workerFactory: mockWorkerFactory });

            const initPromise = client.init();
            const initCall = mockWorker.postMessage.mock.calls[0][0];
            mockWorker.onmessage?.({
                data: { type: "ack", requestId: initCall.requestId },
            } as MessageEvent);
            await initPromise;

            await client.setOption("Threads", 4);

            expect(mockWorker.postMessage).toHaveBeenCalledTimes(1);
        });

        it("init オプションを正しく渡す", async () => {
            // 途中経過を出し始める局面数を undefined で渡しても、端末ごとの値を使う。
            const client = createWasmEngineClient({
                workerFactory: mockWorkerFactory,
                defaultInitOptions: { updateMinNodes: undefined },
            });

            const initPromise = client.init({ multiPv: 3, ttSizeMb: 1024 });

            expect(mockWorker.postMessage).toHaveBeenCalledWith(
                expect.objectContaining({
                    type: "init",
                    opts: expect.objectContaining({
                        multiPv: 3,
                        ttSizeMb: 1024,
                        updateMinNodes: 5_000_000,
                    }),
                }),
            );

            // ack を返す
            const call = mockWorker.postMessage.mock.calls[0][0];
            mockWorker.onmessage?.({
                data: { type: "ack", requestId: call.requestId },
            } as MessageEvent);

            await initPromise;
        });

        it("loadPosition で Worker にメッセージを送信する", async () => {
            const client = createWasmEngineClient({ workerFactory: mockWorkerFactory });

            // init
            const initPromise = client.init();
            const initCall = mockWorker.postMessage.mock.calls[0][0];
            mockWorker.onmessage?.({
                data: { type: "ack", requestId: initCall.requestId },
            } as MessageEvent);
            await initPromise;

            // loadPosition - trigger the call but don't await yet
            const loading = client.loadPosition("startpos", ["7g7f"]);

            await vi.waitFor(() => expect(mockWorker.postMessage).toHaveBeenCalledTimes(2));

            const loadCall = mockWorker.postMessage.mock.calls[1][0];

            expect(loadCall).toMatchObject({
                type: "loadPosition",
                sfen: "startpos",
                moves: ["7g7f"],
                requestId: expect.any(String),
            });

            // ack を返す
            mockWorker.onmessage?.({
                data: { type: "ack", requestId: loadCall.requestId },
            } as MessageEvent);
            await loading;
        });

        it("同一 SFEN の追加入力は applyMoves で差分だけ送信する", async () => {
            const client = createWasmEngineClient({ workerFactory: mockWorkerFactory });

            const initPromise = client.init();
            const initCall = mockWorker.postMessage.mock.calls[0][0];
            mockWorker.onmessage?.({
                data: { type: "ack", requestId: initCall.requestId },
            } as MessageEvent);
            await initPromise;

            const firstPromise = client.loadPosition("startpos", ["7g7f"]);
            await vi.waitFor(() => expect(mockWorker.postMessage).toHaveBeenCalledTimes(2));

            const firstCall = mockWorker.postMessage.mock.calls[1][0];
            expect(firstCall).toMatchObject({
                type: "loadPosition",
                sfen: "startpos",
                moves: ["7g7f"],
                requestId: expect.any(String),
            });
            mockWorker.onmessage?.({
                data: { type: "ack", requestId: firstCall.requestId },
            } as MessageEvent);
            await firstPromise;

            const secondPromise = client.loadPosition("startpos", ["7g7f", "3c3d"]);
            await vi.waitFor(() => expect(mockWorker.postMessage).toHaveBeenCalledTimes(3));

            const secondCall = mockWorker.postMessage.mock.calls[2][0];
            expect(secondCall).toMatchObject({
                type: "applyMoves",
                moves: ["3c3d"],
                requestId: expect.any(String),
            });
            mockWorker.onmessage?.({
                data: { type: "ack", requestId: secondCall.requestId },
            } as MessageEvent);
            await secondPromise;
        });

        it("search で Worker にメッセージを送信する", async () => {
            const client = createWasmEngineClient({ workerFactory: mockWorkerFactory });

            // init
            const initPromise = client.init();
            const initCall = mockWorker.postMessage.mock.calls[0][0];
            mockWorker.onmessage?.({
                data: { type: "ack", requestId: initCall.requestId },
            } as MessageEvent);
            await initPromise;

            // search
            const handle = await client.search({ limits: { maxDepth: 10 } });

            expect(mockWorker.postMessage).toHaveBeenCalledWith(
                expect.objectContaining({
                    type: "search",
                    params: { limits: { maxDepth: 10 } },
                }),
            );
            expect(handle.cancel).toBeInstanceOf(Function);
        });

        it("setOption で Worker にメッセージを送信する", async () => {
            const client = createWasmEngineClient({ workerFactory: mockWorkerFactory });

            // init
            const initPromise = client.init();
            const initCall = mockWorker.postMessage.mock.calls[0][0];
            mockWorker.onmessage?.({
                data: { type: "ack", requestId: initCall.requestId },
            } as MessageEvent);
            await initPromise;

            // setOption - trigger the call but don't await yet
            const setting = client.setOption("USI_Hash", 256);

            await vi.waitFor(() => expect(mockWorker.postMessage).toHaveBeenCalledTimes(2));

            const optionCall = mockWorker.postMessage.mock.calls[1][0];

            expect(optionCall).toMatchObject({
                type: "setOption",
                name: "USI_Hash",
                value: 256,
                requestId: expect.any(String),
            });

            // ack を返す
            mockWorker.onmessage?.({
                data: { type: "ack", requestId: optionCall.requestId },
            } as MessageEvent);
            await setting;
        });

        it("初期化中の setOption は、初期化を終えてから 1 回だけ送る", async () => {
            const client = createWasmEngineClient({ workerFactory: mockWorkerFactory });

            const initPromise = client.init();
            const initCall = mockWorker.postMessage.mock.calls[0][0];

            vi.useFakeTimers();
            const setPromise = client.setOption("USI_Hash", 256);
            setTimeout(() => {
                expect(mockWorker.postMessage).toHaveBeenCalledTimes(1);
                mockWorker.onmessage?.({
                    data: { type: "ack", requestId: initCall.requestId },
                } as MessageEvent);
            }, 1);
            await vi.advanceTimersByTimeAsync(1);

            await vi.waitFor(() => expect(mockWorker.postMessage).toHaveBeenCalledTimes(2));

            const optionCall = mockWorker.postMessage.mock.calls[1][0];
            expect(optionCall).toMatchObject({ type: "setOption", name: "USI_Hash", value: 256 });
            mockWorker.onmessage?.({
                data: { type: "ack", requestId: optionCall.requestId },
            } as MessageEvent);

            await Promise.all([initPromise, setPromise]);
            expect(mockWorker.postMessage).toHaveBeenCalledTimes(2);
        });
    });

    describe("設定の受け付けと復元", () => {
        type SentCommand = { type: string; requestId?: string; name?: string; value?: unknown };
        let sent: SentCommand[];

        /** FV_SCALE の 1〜100 以外を断るエンジン。ack は少し遅らせ、並行した呼び出しを重ねられるようにする */
        const answerLikeTheEngine = () => {
            sent = [];
            mockWorker.postMessage.mockImplementation((command: SentCommand) => {
                sent.push(command);
                if (!command.requestId) return;
                const scale = command.name === "FV_SCALE" ? Number(command.value) : 1;
                const error =
                    command.type === "setOption" && !(scale >= 1 && scale <= 100)
                        ? `FV_SCALE must be between 1 and 100, got ${String(command.value)}`
                        : undefined;
                setTimeout(() =>
                    mockWorker.onmessage?.({
                        data: { type: "ack", requestId: command.requestId, error },
                    } as MessageEvent),
                );
            });
        };

        const resentOptions = async (client: ReturnType<typeof createWasmEngineClient>) => {
            sent = [];
            await client.init();
            return sent
                .filter((command) => command.type === "setOption")
                .map(({ name, value }) => ({ name, value }));
        };

        it("断られた値は送り直さず、受け付けた値を送り直す", async () => {
            answerLikeTheEngine();
            const client = createWasmEngineClient({ workerFactory: mockWorkerFactory });
            await client.init();
            await client.setOption("FV_SCALE", 16);
            await expect(client.setOption("FV_SCALE", 0)).rejects.toThrow("FV_SCALE");
            await expect(client.setOption("FV_SCALE", Number.NaN)).rejects.toThrow("FV_SCALE");

            expect(await resentOptions(client)).toEqual([{ name: "FV_SCALE", value: 16 }]);
        });

        it("並行して断られても、受け付けた値だけが残る", async () => {
            answerLikeTheEngine();
            const client = createWasmEngineClient({ workerFactory: mockWorkerFactory });
            await client.init();
            await client.setOption("FV_SCALE", 16);
            const results = await Promise.allSettled([
                client.setOption("FV_SCALE", 0),
                client.setOption("FV_SCALE", 101),
            ]);

            expect(results.map((result) => result.status)).toEqual(["rejected", "rejected"]);
            expect(await resentOptions(client)).toEqual([{ name: "FV_SCALE", value: 16 }]);
        });

        it("初期化前に断られても、エラー状態にならず次の設定を受け付ける", async () => {
            answerLikeTheEngine();
            const client = createWasmEngineClient({ workerFactory: mockWorkerFactory });
            await expect(client.setOption("FV_SCALE", 0)).rejects.toThrow("FV_SCALE");
            await client.setOption("FV_SCALE", 24);

            expect(client.getBackendStatus?.()).not.toBe("error");
            expect(await resentOptions(client)).toEqual([{ name: "FV_SCALE", value: 24 }]);
        });

        it("Hash と USI_Hash は同じ設定として、最後に受け付けた値を送り直す", async () => {
            answerLikeTheEngine();
            const client = createWasmEngineClient({ workerFactory: mockWorkerFactory });
            await client.init();
            await client.setOption("Hash", 16);
            await client.setOption("USI_Hash", 32);
            await client.setOption("Hash", 64);

            expect(await resentOptions(client)).toEqual([{ name: "USI_Hash", value: 64 }]);
        });

        it.each([
            { order: ["NNUE", "駒得"], expected: "駒得" },
            { order: ["駒得", "NNUE"], expected: "NNUE" },
            { order: ["NNUE", "駒得", "NNUE"], expected: "NNUE" },
        ])(
            "Worker を作り直しても $order の最後に選んだ評価方式を使う",
            async ({ order, expected }) => {
                answerLikeTheEngine();
                const client = createWasmEngineClient({ workerFactory: mockWorkerFactory });
                await client.init();
                for (const mode of order) {
                    if (mode === "NNUE") await client.loadNnue?.("nnue-1");
                    else await client.setOption("MaterialLevel", 2);
                }

                await client.reset?.();
                sent = [];
                await client.init();

                const evaluations = sent.filter(
                    (command) => command.type === "loadNnue" || command.name === "MaterialLevel",
                );
                expect(evaluations.filter((command) => command.type === "loadNnue")).toHaveLength(
                    1,
                );
                expect(evaluations.at(-1)).toMatchObject(
                    expected === "駒得"
                        ? { type: "setOption", name: "MaterialLevel", value: 2 }
                        : { type: "loadNnue" },
                );
            },
        );

        it("形式の切り替え時だけ Worker を替えて、設定と局面を戻す", async () => {
            answerLikeTheEngine();
            const client = createWasmEngineClient({ workerFactory: mockWorkerFactory });
            await client.init();
            await client.loadNnue?.("normal");
            await client.setOption("FV_SCALE", 14);
            await client.loadPosition("startpos", ["7g7f"]);
            const header = denseHeader();
            vi.mocked(loadNnueHeader).mockResolvedValueOnce(header).mockResolvedValueOnce(header);
            sent = [];
            await client.loadNnue?.("dense");
            expect(sent.map((c) => c.type)).toEqual([
                "init",
                "setOption",
                "loadPosition",
                "loadNnue",
            ]);
            expect(sent.at(-1)).toMatchObject({ source: { id: "dense" } });
            await client.loadNnue?.("dense");
            expect(mockWorkerFactory).toHaveBeenCalledTimes(2);
            await client.loadNnue?.("normal");
            expect(mockWorkerFactory).toHaveBeenCalledTimes(3);
            expect(sent.at(-1)).toMatchObject({ source: { id: "normal" } });
        });

        it("NNUE の読み込みに失敗しても、前の NNUE と駒得評価の選択を復元する", async () => {
            answerLikeTheEngine();
            const client = createWasmEngineClient({ workerFactory: mockWorkerFactory });
            await client.init();
            await client.loadNnue?.("nnue-1");
            await client.setOption("MaterialLevel", 1);
            mockWorker.postMessage.mockImplementationOnce(({ requestId }) => {
                mockWorker.onmessage?.({
                    data: { type: "ack", requestId, error: "NNUE load failed" },
                } as MessageEvent);
            });
            await expect(client.loadNnue?.("nnue-2")).rejects.toThrow("NNUE load failed");

            await client.reset?.();
            sent = [];
            await client.init();
            expect(sent.slice(-2)).toMatchObject([
                { type: "loadNnue", source: { id: "nnue-1" } },
                { type: "setOption", name: "MaterialLevel", value: 1 },
            ]);
        });

        it("Worker を作り直しても、使っている NNUE を片付けるまで、整理で消させない", async () => {
            answerLikeTheEngine();
            const held = new Set<string>();
            vi.stubGlobal("navigator", {
                locks: {
                    request: (name: string, _options: unknown, work: () => Promise<void>) => {
                        held.add(name);
                        return work().finally(() => held.delete(name));
                    },
                },
            });
            const client = createWasmEngineClient({ workerFactory: mockWorkerFactory });
            await client.init();
            await client.loadNnue?.("nnue-1");
            await client.loadNnue?.("nnue-2");
            await client.stop();
            await client.reset?.();
            await vi.waitFor(() => expect([...held]).toEqual(["shogi-nnue-in-use:nnue-2"]));

            await client.dispose();
            await vi.waitFor(() => expect([...held]).toEqual([]));
        });

        it("Threads は整数でない値を断る", async () => {
            const client = createWasmEngineClient({ workerFactory: mockWorkerFactory });
            await expect(client.setOption("Threads", "abc")).rejects.toThrow("Threads");
            await expect(client.setOption("Threads", 1.5)).rejects.toThrow("Threads");
            await expect(client.setOption("Threads", -1)).rejects.toThrow("Threads");
            await expect(client.setOption("Threads", "2")).resolves.toBeUndefined();
            await expect(client.setOption("Threads", "-0")).resolves.toBeUndefined();
        });
    });

    describe("イベント購読", () => {
        it("subscribe でイベントリスナーを登録する", () => {
            const client = createWasmEngineClient({ workerFactory: mockWorkerFactory });

            const handler = vi.fn();
            const unsubscribe = client.subscribe(handler);

            expect(unsubscribe).toBeInstanceOf(Function);
        });

        it("Worker からのイベントメッセージを処理する", async () => {
            const client = createWasmEngineClient({ workerFactory: mockWorkerFactory });

            const events: EngineEvent[] = [];
            client.subscribe((event) => events.push(event));

            // init
            const initPromise = client.init();
            const initCall = mockWorker.postMessage.mock.calls[0][0];
            mockWorker.onmessage?.({
                data: { type: "ack", requestId: initCall.requestId },
            } as MessageEvent);
            await initPromise;

            // イベントを発行
            const event: EngineEvent = {
                type: "bestmove",
                move: "7g7f",
            };
            mockWorker.onmessage?.({
                data: { type: "event", payload: event },
            } as MessageEvent);

            expect(events).toHaveLength(1);
            expect(events[0]).toEqual(event);
        });

        it("Worker からの複数イベントメッセージ (events) を処理する", async () => {
            const client = createWasmEngineClient({ workerFactory: mockWorkerFactory });

            const events: EngineEvent[] = [];
            client.subscribe((event) => events.push(event));

            // init
            const initPromise = client.init();
            const initCall = mockWorker.postMessage.mock.calls[0][0];
            mockWorker.onmessage?.({
                data: { type: "ack", requestId: initCall.requestId },
            } as MessageEvent);
            await initPromise;

            // 複数イベントを発行
            const eventList: EngineEvent[] = [
                { type: "info", depth: 1, scoreCp: 100 },
                { type: "info", depth: 2, scoreCp: 150 },
            ];
            mockWorker.onmessage?.({
                data: { type: "events", payload: eventList },
            } as MessageEvent);

            expect(events).toHaveLength(2);
            expect(events[0]).toEqual(eventList[0]);
            expect(events[1]).toEqual(eventList[1]);
        });

        it("unsubscribe でハンドラを削除する", async () => {
            const client = createWasmEngineClient({ workerFactory: mockWorkerFactory });

            const handler = vi.fn();
            const unsubscribe = client.subscribe(handler);

            // init
            const initPromise = client.init();
            const initCall = mockWorker.postMessage.mock.calls[0][0];
            mockWorker.onmessage?.({
                data: { type: "ack", requestId: initCall.requestId },
            } as MessageEvent);
            await initPromise;

            // unsubscribe
            unsubscribe();

            // イベントを発行
            mockWorker.onmessage?.({
                data: { type: "event", payload: { type: "bestmove", move: "7g7f" } },
            } as MessageEvent);

            // ハンドラは呼ばれない
            expect(handler).not.toHaveBeenCalled();
        });
    });

    describe("エラーハンドリング", () => {
        const autoAckWorker = (error?: string) => {
            const worker = createMockWorker();
            worker.postMessage.mockImplementation((command) => {
                queueMicrotask(() =>
                    worker.onmessage?.({
                        data: { type: "ack", requestId: command.requestId, error },
                    } as MessageEvent),
                );
            });
            return worker as unknown as Worker;
        };

        const enableThreads = () => {
            vi.stubGlobal("crossOriginIsolated", true);
            vi.stubGlobal("navigator", { hardwareConcurrency: 8 });
        };

        it("threaded Worker の生成例外は single に復旧し、fatal を通知しない", async () => {
            enableThreads();
            const factory = vi.fn((kind: WorkerKind) => {
                if (kind === "threaded") throw new Error("Worker spawn failed");
                return autoAckWorker();
            });
            const client = createWasmEngineClient({ workerFactory: factory });
            const events: EngineEvent[] = [];
            client.subscribe((event) => events.push(event));

            await client.init({ threads: 4 });
            await client.loadPosition("startpos");

            expect(factory.mock.calls.map(([kind]) => kind)).toEqual(["threaded", "single"]);
            expect(client.getBackendStatus?.()).toBe("ready");
            expect(client.getThreadInfo?.()).toMatchObject({ activeThreads: 1, maxThreads: 1 });
            expect(
                events.some((event) => event.type === "error" && event.severity !== "warning"),
            ).toBe(false);
            await client.dispose();
        });

        it("threaded と single の両方で生成に失敗したら init を reject する", async () => {
            enableThreads();
            const factory = vi.fn(() => {
                throw new Error("Worker spawn failed");
            });
            const client = createWasmEngineClient({ workerFactory: factory });

            await expect(client.init({ threads: 4 })).rejects.toThrow("Worker spawn failed");
            expect(factory).toHaveBeenCalledTimes(2);
            expect(client.getBackendStatus?.()).toBe("error");
            expect(client.getThreadInfo?.()?.activeThreads).toBe(0);
            await client.dispose();
        });

        it("初期化前に取得した可用性を降格・reset後に更新する", async () => {
            enableThreads();
            let failThreaded = true;
            const client = createWasmEngineClient({
                workerFactory: (kind) =>
                    autoAckWorker(kind === "threaded" && failThreaded ? "init failed" : undefined),
            });
            expect(client.getThreadInfo?.()).toMatchObject({
                threadedAvailable: true,
                maxThreads: 8,
            });
            await client.init({ threads: 4 });
            expect(client.getThreadInfo?.()).toMatchObject({
                threadedAvailable: false,
                maxThreads: 1,
                activeThreads: 1,
            });

            failThreaded = false;
            await client.reset?.();
            expect(client.getThreadInfo?.()).toMatchObject({
                threadedAvailable: true,
                maxThreads: 8,
            });
            await client.init({ threads: 4 });
            expect(client.getThreadInfo?.()?.activeThreads).toBe(4);
            await client.dispose();
        });

        it("Worker 初期化失敗時にエラー状態になる", async () => {
            const failingFactory = vi.fn((_kind: WorkerKind) => {
                throw new Error("Worker initialization failed");
            });

            const client = createWasmEngineClient({ workerFactory: failingFactory });

            // init でエラーが発生し、エラー状態になる
            await expect(client.init()).rejects.toThrow();

            // バックエンドがエラー状態であることを確認
            expect(client.getBackendStatus?.()).toBe("error");
        });

        it("Worker 初期化失敗後にリトライで復帰できる", async () => {
            let failCount = 0;
            const recoverableFactory = vi.fn((_kind: WorkerKind) => {
                failCount++;
                if (failCount === 1) {
                    throw new Error("Worker initialization failed");
                }
                return mockWorker as unknown as Worker;
            });

            const client = createWasmEngineClient({ workerFactory: recoverableFactory });

            // 初回の init は失敗
            await expect(client.init()).rejects.toThrow();
            expect(client.getBackendStatus?.()).toBe("error");

            // リトライで復帰
            const retryPromise = client.init();
            await vi.waitFor(() => expect(mockWorker.postMessage).toHaveBeenCalledTimes(1));
            const initCall = mockWorker.postMessage.mock.calls[0][0];
            mockWorker.onmessage?.({
                data: { type: "ack", requestId: initCall.requestId },
            } as MessageEvent);
            await retryPromise;

            expect(client.getBackendStatus?.()).toBe("ready");
        });

        it("Worker onerror 時にエラー状態になり、リトライを促す", async () => {
            const client = createWasmEngineClient({ workerFactory: mockWorkerFactory });

            const events: EngineEvent[] = [];
            client.subscribe((event) => events.push(event));

            // init
            const initPromise = client.init();
            const initCall = mockWorker.postMessage.mock.calls[0][0];
            mockWorker.onmessage?.({
                data: { type: "ack", requestId: initCall.requestId },
            } as MessageEvent);
            await initPromise;

            // Worker エラーを発生させる
            mockWorker.onerror?.({} as ErrorEvent);

            // エラーイベントが発行される
            const errorEvents = events.filter((e) => e.type === "error");
            expect(errorEvents.length).toBeGreaterThan(0);

            // その後の操作はエラーメッセージを返す（リトライを促す）
            await expect(client.loadPosition("startpos")).rejects.toThrow(
                "エンジンはエラー状態です",
            );
        });

        it("ack でエラーが返された場合は reject する", async () => {
            const client = createWasmEngineClient({ workerFactory: mockWorkerFactory });

            const initPromise = client.init();
            const initCall = mockWorker.postMessage.mock.calls[0][0];

            // エラー付き ack を返す
            mockWorker.onmessage?.({
                data: { type: "ack", requestId: initCall.requestId, error: "Init failed" },
            } as MessageEvent);

            await expect(initPromise).rejects.toThrow("Init failed");
        });
    });

    describe("スレッド関連の初期化", () => {
        it("threaded init 失敗時に single へフォールバックして warning を出す", async () => {
            vi.stubGlobal("crossOriginIsolated", true);
            vi.stubGlobal("SharedArrayBuffer", class {});
            vi.stubGlobal("navigator", { hardwareConcurrency: 8 });

            const workers: { kind: WorkerKind; worker: MockWorker }[] = [];
            const workerFactory = vi.fn((kind: WorkerKind) => {
                const worker = createMockWorker();
                workers.push({ kind, worker });
                return worker as unknown as Worker;
            });

            const client = createWasmEngineClient({ workerFactory });
            const events: EngineEvent[] = [];
            client.subscribe((event) => events.push(event));

            const initPromise = client.init({ threads: 2 });

            const threadedWorker = workers[0].worker;
            const threadedInit = threadedWorker.postMessage.mock.calls[0][0];
            threadedWorker.onmessage?.({
                data: { type: "ack", requestId: threadedInit.requestId, error: "Init failed" },
            } as MessageEvent);

            await vi.waitFor(() => expect(workers[1]?.worker.postMessage).toHaveBeenCalled());

            expect(workerFactory).toHaveBeenCalledTimes(2);
            expect(workerFactory).toHaveBeenNthCalledWith(1, "threaded");
            expect(workerFactory).toHaveBeenNthCalledWith(2, "single");

            const singleWorker = workers[1].worker;
            const singleInit = singleWorker.postMessage.mock.calls[0][0];
            singleWorker.onmessage?.({
                data: { type: "ack", requestId: singleInit.requestId },
            } as MessageEvent);

            await initPromise;

            expect(events).toEqual(
                expect.arrayContaining([
                    expect.objectContaining({
                        type: "error",
                        code: "WASM_THREADS_INIT_FAILED",
                        severity: "warning",
                    }),
                ]),
            );
        });

        it("Threads が利用不可の場合に warning を出して single で初期化する", async () => {
            vi.stubGlobal("crossOriginIsolated", false);
            vi.stubGlobal("SharedArrayBuffer", undefined);

            const client = createWasmEngineClient({ workerFactory: mockWorkerFactory });
            const events: EngineEvent[] = [];
            client.subscribe((event) => events.push(event));

            const initPromise = client.init({ threads: 2 });
            const initCall = mockWorker.postMessage.mock.calls[0][0];
            mockWorker.onmessage?.({
                data: { type: "ack", requestId: initCall.requestId },
            } as MessageEvent);

            await initPromise;

            expect(events).toEqual(
                expect.arrayContaining([
                    expect.objectContaining({
                        type: "error",
                        code: "WASM_THREADS_UNAVAILABLE",
                        severity: "warning",
                    }),
                ]),
            );
        });

        it("Threads が上限超過の場合に clamp warning を出す", async () => {
            vi.stubGlobal("crossOriginIsolated", true);
            vi.stubGlobal("SharedArrayBuffer", class {});
            vi.stubGlobal("navigator", { hardwareConcurrency: 2 });

            const client = createWasmEngineClient({ workerFactory: mockWorkerFactory });
            const events: EngineEvent[] = [];
            client.subscribe((event) => events.push(event));

            const initPromise = client.init({ threads: 8 });
            const initCall = mockWorker.postMessage.mock.calls[0][0];
            mockWorker.onmessage?.({
                data: { type: "ack", requestId: initCall.requestId },
            } as MessageEvent);

            await initPromise;

            expect(events).toEqual(
                expect.arrayContaining([
                    expect.objectContaining({
                        type: "error",
                        code: "WASM_THREADS_CLAMPED",
                        severity: "warning",
                    }),
                ]),
            );
        });

        it("init で threads を変更した場合は worker を再生成する", async () => {
            vi.stubGlobal("crossOriginIsolated", true);
            vi.stubGlobal("SharedArrayBuffer", class {});
            vi.stubGlobal("navigator", { hardwareConcurrency: 8 });

            const workers: MockWorker[] = [];
            const workerFactory = vi.fn((kind: WorkerKind) => {
                void kind;
                const worker = createMockWorker();
                workers.push(worker);
                return worker as unknown as Worker;
            });

            const client = createWasmEngineClient({ workerFactory });

            const initPromise1 = client.init({ threads: 2 });
            const initCall1 = workers[0].postMessage.mock.calls[0][0];
            workers[0].onmessage?.({
                data: { type: "ack", requestId: initCall1.requestId },
            } as MessageEvent);
            await initPromise1;

            const initPromise2 = client.init({ threads: 3 });
            expect(workerFactory).toHaveBeenCalledTimes(2);
            expect(workers[0].terminate).toHaveBeenCalled();

            const initCall2 = workers[1].postMessage.mock.calls[0][0];
            workers[1].onmessage?.({
                data: { type: "ack", requestId: initCall2.requestId },
            } as MessageEvent);
            await initPromise2;
        });
    });

    describe("stop と SearchHandle", () => {
        it("stop (terminate モード) で Worker を終了する", async () => {
            const client = createWasmEngineClient({
                workerFactory: mockWorkerFactory,
                stopMode: "terminate",
            });

            // init
            const initPromise = client.init();
            const initCall = mockWorker.postMessage.mock.calls[0][0];
            mockWorker.onmessage?.({
                data: { type: "ack", requestId: initCall.requestId },
            } as MessageEvent);
            await initPromise;

            await client.stop();

            expect(mockWorker.terminate).toHaveBeenCalled();
        });

        it("SearchHandle.cancel (terminate モード) で Worker を終了する", async () => {
            const client = createWasmEngineClient({
                workerFactory: mockWorkerFactory,
                stopMode: "terminate",
            });

            // init
            const initPromise = client.init();
            const initCall = mockWorker.postMessage.mock.calls[0][0];
            mockWorker.onmessage?.({
                data: { type: "ack", requestId: initCall.requestId },
            } as MessageEvent);
            await initPromise;

            const handle = await client.search({});
            await handle.cancel();

            expect(mockWorker.terminate).toHaveBeenCalled();
        });

        it("cooperative モードは未実装のため terminate にフォールバックする", async () => {
            const consoleWarnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

            const client = createWasmEngineClient({
                workerFactory: mockWorkerFactory,
                stopMode: "cooperative",
            });

            // init
            const initPromise = client.init();
            const initCall = mockWorker.postMessage.mock.calls[0][0];
            mockWorker.onmessage?.({
                data: { type: "ack", requestId: initCall.requestId },
            } as MessageEvent);
            await initPromise;

            await client.stop();

            expect(consoleWarnSpy).toHaveBeenCalledWith(
                expect.stringContaining("cooperative stop is not yet supported"),
            );
            expect(mockWorker.terminate).toHaveBeenCalled();

            consoleWarnSpy.mockRestore();
        });
    });

    describe("dispose", () => {
        it("dispose でリソースをクリーンアップする", async () => {
            const client = createWasmEngineClient({ workerFactory: mockWorkerFactory });

            // init
            const initPromise = client.init();
            const initCall = mockWorker.postMessage.mock.calls[0][0];
            mockWorker.onmessage?.({
                data: { type: "ack", requestId: initCall.requestId },
            } as MessageEvent);
            await initPromise;

            await client.dispose();

            expect(mockWorker.postMessage).toHaveBeenCalledWith(
                expect.objectContaining({ type: "dispose" }),
            );
            expect(mockWorker.terminate).toHaveBeenCalled();
        });

        it("useMock: true の場合、dispose でモックをクリーンアップする", async () => {
            const client = createWasmEngineClient({ useMock: true });

            await client.init();
            await client.dispose();

            // エラーが発生しないことを確認
            expect(mockWorkerFactory).not.toHaveBeenCalled();
        });
    });

    describe("Worker 通信の詳細", () => {
        it("requestId が生成され、ack に使用される", async () => {
            const client = createWasmEngineClient({ workerFactory: mockWorkerFactory });

            const initPromise = client.init();

            // requestId が生成されている
            const call = mockWorker.postMessage.mock.calls[0][0];
            expect(call.requestId).toBeDefined();
            expect(typeof call.requestId).toBe("string");

            // 同じ requestId で ack を返す
            mockWorker.onmessage?.({
                data: { type: "ack", requestId: call.requestId },
            } as MessageEvent);

            await initPromise;
        });

        it("複数の並列リクエストを正しく処理する", async () => {
            const client = createWasmEngineClient({ workerFactory: mockWorkerFactory });

            // init
            const initPromise = client.init();
            const initCall = mockWorker.postMessage.mock.calls[0][0];
            mockWorker.onmessage?.({
                data: { type: "ack", requestId: initCall.requestId },
            } as MessageEvent);
            await initPromise;

            // 2つの並列リクエスト
            const loading = client.loadPosition("startpos");
            const setting = client.setOption("USI_Hash", 256);

            await vi.waitFor(() => expect(mockWorker.postMessage).toHaveBeenCalledTimes(3));

            const call1 = mockWorker.postMessage.mock.calls[1][0];
            const call2 = mockWorker.postMessage.mock.calls[2][0];

            // 逆順で ack を返す
            mockWorker.onmessage?.({
                data: { type: "ack", requestId: call2.requestId },
            } as MessageEvent);
            mockWorker.onmessage?.({
                data: { type: "ack", requestId: call1.requestId },
            } as MessageEvent);
            await Promise.all([loading, setting]);
        });
    });

    describe("スレッド数の動的変更", () => {
        it("スレッド数を複数回変更した場合の動作", async () => {
            vi.stubGlobal("crossOriginIsolated", true);
            vi.stubGlobal("SharedArrayBuffer", class {});
            vi.stubGlobal("navigator", { hardwareConcurrency: 8 });

            const workers: MockWorker[] = [];
            const workerFactory = vi.fn((_kind: WorkerKind) => {
                const worker = createMockWorker();
                workers.push(worker);
                return worker as unknown as Worker;
            });

            const client = createWasmEngineClient({ workerFactory });

            // First init with threads: 2
            const initPromise1 = client.init({ threads: 2 });
            workers[0].onmessage?.({
                data: { type: "ack", requestId: workers[0].postMessage.mock.calls[0][0].requestId },
            } as MessageEvent);
            await initPromise1;

            // Second init with threads: 4
            const initPromise2 = client.init({ threads: 4 });
            expect(workers[0].terminate).toHaveBeenCalled();
            workers[1].onmessage?.({
                data: { type: "ack", requestId: workers[1].postMessage.mock.calls[0][0].requestId },
            } as MessageEvent);
            await initPromise2;

            // Third init with threads: 1 (single thread, no worker recreation needed if already single)
            const initPromise3 = client.init({ threads: 1 });
            expect(workers[1].terminate).toHaveBeenCalled();
            workers[2].onmessage?.({
                data: { type: "ack", requestId: workers[2].postMessage.mock.calls[0][0].requestId },
            } as MessageEvent);
            await initPromise3;

            expect(workerFactory).toHaveBeenCalledTimes(3);
        });

        it("同じスレッド数で再初期化しても Worker は再生成されない", async () => {
            vi.stubGlobal("crossOriginIsolated", true);
            vi.stubGlobal("SharedArrayBuffer", class {});
            vi.stubGlobal("navigator", { hardwareConcurrency: 8 });

            const workers: MockWorker[] = [];
            const workerFactory = vi.fn((_kind: WorkerKind) => {
                const worker = createMockWorker();
                workers.push(worker);
                return worker as unknown as Worker;
            });

            const client = createWasmEngineClient({ workerFactory });

            // First init with threads: 2
            const initPromise1 = client.init({ threads: 2 });
            workers[0].onmessage?.({
                data: { type: "ack", requestId: workers[0].postMessage.mock.calls[0][0].requestId },
            } as MessageEvent);
            await initPromise1;

            // Second init with same threads: 2
            const initPromise2 = client.init({ threads: 2 });
            workers[0].onmessage?.({
                data: { type: "ack", requestId: workers[0].postMessage.mock.calls[1][0].requestId },
            } as MessageEvent);
            await initPromise2;

            // Worker should not be terminated or recreated
            expect(workers[0].terminate).not.toHaveBeenCalled();
            expect(workerFactory).toHaveBeenCalledTimes(1);
        });
    });

    describe("Relaxed SIMD", () => {
        const ramuHash = "fc3a86ab393d054c915db41882ed4b09e8a1c46086ff3e0d8a6ee49ca78190de";
        function setup(
            threaded: boolean,
            supported: boolean,
            failRelaxed = false,
            failThreadedFallback = false,
        ) {
            vi.stubGlobal("crossOriginIsolated", threaded);
            vi.stubGlobal("navigator", { hardwareConcurrency: 8 });
            vi.stubGlobal("WebAssembly", { validate: vi.fn(() => supported) });
            const workers: MockWorker[] = [];
            const urls: string[] = [];
            function TestWorker(url: URL) {
                urls.push(url.pathname);
                const worker = createMockWorker();
                workers.push(worker);
                worker.postMessage.mockImplementation(({ type, requestId, wasmModule }) => {
                    if (!requestId) return;
                    const error =
                        type === "init" &&
                        ((failRelaxed && String(wasmModule).includes("_relaxed_bg")) ||
                            (failThreadedFallback &&
                                workers.length >= 3 &&
                                url.pathname.includes("threaded")))
                            ? "simulated fetch failure"
                            : undefined;
                    queueMicrotask(() =>
                        worker.onmessage?.({
                            data: { type: "ack", requestId, error },
                        } as MessageEvent),
                    );
                });
                return worker;
            }
            vi.stubGlobal("Worker", TestWorker);
            return { client: createWasmEngineClient(), workers, urls };
        }

        it.each([false, true])(
            "selects matching universal RAMU variant (isolated=%s)",
            async (isolated) => {
                const { client, workers, urls } = setup(isolated, true);
                await client.init({ threads: 1 });
                await client.loadPosition("startpos", ["7g7f"]);
                vi.mocked(loadNnueContentHash).mockResolvedValueOnce(ramuHash);
                await client.loadNnue?.("ramu");
                expect(workers).toHaveLength(2);
                expect(urls[1]).toEqual(urls[0]);
                expect(urls[1]).toContain(isolated ? "threaded" : "single");
                expect(workers[1].postMessage.mock.calls[0][0].wasmModule).toContain(
                    isolated
                        ? "pkg-threaded/engine_wasm_relaxed_bg.wasm"
                        : "pkg/engine_wasm_relaxed_bg.wasm",
                );
                expect(workers[1].postMessage).toHaveBeenCalledWith(
                    expect.objectContaining({ type: "loadPosition", moves: ["7g7f"] }),
                );
                vi.mocked(loadNnueContentHash).mockResolvedValueOnce(ramuHash);
                await client.loadNnue?.("ramu");
                expect(workers).toHaveLength(2);
                await client.loadNnue?.("unknown");
                expect(workers).toHaveLength(3);
                expect(workers[2].postMessage.mock.calls[0][0].wasmModule).toBeUndefined();
                await client.dispose();
            },
        );

        it("preserves normal SIMD with unavailable feature or explicit wasmModule", async () => {
            const unavailable = setup(false, false);
            await unavailable.client.init({ threads: 1 });
            await unavailable.client.loadNnue?.("ramu");
            expect(unavailable.workers).toHaveLength(1);
            expect(loadNnueContentHash).not.toHaveBeenCalled();
            await unavailable.client.dispose();

            const explicit = setup(false, true);
            const explicitOpts = { threads: 1, wasmModule: "custom.wasm" };
            await explicit.client.init(explicitOpts);
            await explicit.client.loadNnue?.("ramu");
            expect(explicit.workers).toHaveLength(1);
            expect(explicit.workers[0].postMessage.mock.calls[0][0].wasmModule).toBe("custom.wasm");
            await explicit.client.dispose();

            const transferable = setup(false, true);
            const transferOpts = { threads: 1, wasmModule: new ArrayBuffer(8) };
            await transferable.client.init(transferOpts);
            await transferable.client.loadNnue?.("ramu");
            expect(transferable.workers).toHaveLength(1);
            expect(loadNnueContentHash).not.toHaveBeenCalled();
            await transferable.client.dispose();
        });

        it("recreates the worker and uses standard SIMD if relaxed module init fails", async () => {
            const { client, workers } = setup(false, true, true);
            await client.init({ threads: 1 });
            vi.mocked(loadNnueContentHash).mockResolvedValueOnce(ramuHash);
            await client.loadNnue?.("ramu");
            expect(workers).toHaveLength(3);
            expect(workers[1].terminate).toHaveBeenCalled();
            expect(workers[2].postMessage.mock.calls[0][0].wasmModule).toBeUndefined();
            expect(workers[2].postMessage).toHaveBeenCalledWith(
                expect.objectContaining({ type: "loadNnue", source: { type: "idb", id: "ramu" } }),
            );
            await client.dispose();
        });

        it("preserves threaded-to-single fallback if both relaxed and regular threaded init fail", async () => {
            const { client, workers, urls } = setup(true, true, true, true);
            await client.init({ threads: 1 });
            vi.mocked(loadNnueContentHash).mockResolvedValueOnce(ramuHash);
            await client.loadNnue?.("ramu");
            expect(workers).toHaveLength(4);
            expect(urls[1]).toContain("threaded");
            expect(urls[2]).toContain("threaded");
            expect(urls[3]).toContain("single");
            expect(workers[3].postMessage.mock.calls[0][0].wasmModule).toBeUndefined();
            expect(workers[3].postMessage).toHaveBeenCalledWith(
                expect.objectContaining({ type: "loadNnue", source: { type: "idb", id: "ramu" } }),
            );
            await client.dispose();
        });

        it("keeps the standard threaded module for Threads > 1 and replays model on changes", async () => {
            const { client, workers } = setup(true, true);
            await client.init({ threads: 2 });
            await client.loadNnue?.("ramu");
            expect(workers).toHaveLength(1);
            expect(workers[0].postMessage.mock.calls[0][0].wasmModule).toBeUndefined();
            expect(loadNnueContentHash).not.toHaveBeenCalled();
            await client.init({ threads: 1 });
            vi.mocked(loadNnueContentHash).mockResolvedValueOnce(ramuHash);
            await client.loadNnue?.("ramu");
            expect(workers[2].postMessage.mock.calls[0][0].wasmModule).toContain("_relaxed_bg");
            expect(workers[2].postMessage).toHaveBeenCalledWith(
                expect.objectContaining({ type: "loadNnue", source: { type: "idb", id: "ramu" } }),
            );
            await client.init({ threads: 2 });
            expect(workers[3].postMessage.mock.calls[0][0].wasmModule).toBeUndefined();
            await client.dispose();
        });
    });

    describe("評価関数の形式変更", () => {
        const setup = async (threads = 1) => {
            vi.stubGlobal("crossOriginIsolated", threads > 1);
            vi.stubGlobal("navigator", { hardwareConcurrency: 8 });
            const workers: MockWorker[] = [];
            const urls: string[] = [];
            let paused = "";
            function TestWorker(url: URL) {
                urls.push(url.pathname);
                const worker = createMockWorker();
                workers.push(worker);
                worker.postMessage.mockImplementation(({ type, requestId }) => {
                    if (!requestId || paused === type) return;
                    queueMicrotask(() =>
                        worker.onmessage?.({ data: { type: "ack", requestId } } as MessageEvent),
                    );
                });
                return worker;
            }
            vi.stubGlobal("Worker", TestWorker);
            const client = createWasmEngineClient();
            await client.init({ threads });
            await client.loadNnue?.("normal");
            await client.setOption("FV_SCALE", 14);
            await client.loadPosition("startpos", ["7g7f"]);
            vi.mocked(loadNnueHeader).mockResolvedValueOnce(denseHeader());
            const pause = (type: string) => {
                paused = type;
            };
            const reply = (worker: MockWorker, error?: string) => {
                const requestId = worker.postMessage.mock.calls.at(-1)?.[0].requestId;
                worker.onmessage?.({ data: { type: "ack", requestId, error } } as MessageEvent);
            };
            return { client, workers, urls, pause, reply };
        };

        it.each([1, 2])(
            "通常・Threat 512・Threat 256 の専用 Worker を選択する (threads=%s)",
            async (threads) => {
                const { client, workers, urls } = await setup(threads);
                await client.loadNnue?.("full");
                expect(urls[1]).toContain("engine.worker.dense.");
                if (threads > 1) expect(urls[1]).toContain("threaded");

                vi.mocked(loadNnueHeader)
                    .mockResolvedValueOnce(denseHeader(true))
                    .mockResolvedValueOnce(denseHeader(true));
                await client.loadNnue?.("mini");
                expect(urls[2]).toContain("engine.worker.dense-mini.");
                if (threads > 1) expect(urls[2]).toContain("threaded");
                expect(workers[1].terminate).toHaveBeenCalled();
                expect(workers[2].postMessage).toHaveBeenCalledWith(
                    expect.objectContaining({ type: "setOption", name: "FV_SCALE", value: 14 }),
                );
                expect(workers[2].postMessage).toHaveBeenCalledWith(
                    expect.objectContaining({ type: "loadPosition", moves: ["7g7f"] }),
                );
                await client.loadNnue?.("mini2");
                expect(workers).toHaveLength(3);

                vi.mocked(loadNnueHeader).mockResolvedValueOnce(denseHeader());
                await client.loadNnue?.("full");
                expect(urls[3]).toContain("engine.worker.dense.");
                await client.loadNnue?.("normal");
                expect(urls[4]).not.toContain("dense");
                expect(workers).toHaveLength(5);
                await client.dispose();
            },
        );

        it("mini のロード失敗時には直前の Threat 512 Worker を復元する", async () => {
            const { client, workers, urls, pause, reply } = await setup();
            await client.loadNnue?.("full");
            vi.mocked(loadNnueHeader).mockResolvedValueOnce(denseHeader(true));
            pause("loadNnue");
            const failed = expect(client.loadNnue?.("mini")).rejects.toThrow("failed");
            await vi.waitFor(() =>
                expect(workers[2]?.postMessage).toHaveBeenCalledWith(
                    expect.objectContaining({ type: "loadNnue" }),
                ),
            );
            pause("");
            reply(workers[2], "failed");
            await failed;
            await client.search({});
            expect(urls[3]).toContain("engine.worker.dense.");
            expect(workers[3].postMessage).toHaveBeenCalledWith(
                expect.objectContaining({
                    type: "loadNnue",
                    source: { type: "idb", id: "full" },
                }),
            );
            await client.dispose();
        });

        it.each(["stop", "panic", "threaded", "single", "load", "init"])(
            "切り替え失敗後に確定済みの形式と設定で探索する (%s)",
            async (cause) => {
                const { client, workers, urls, pause, reply } = await setup(
                    cause === "threaded" ? 4 : 1,
                );
                const phase = cause === "init" || cause === "stop" ? "init" : "loadNnue";
                pause(phase);
                const rejection = expect(client.loadNnue?.("dense")).rejects;
                const failed =
                    cause === "stop"
                        ? rejection.toMatchObject({ code: "nnueLoadCancelled" })
                        : rejection.toThrow();
                await vi.waitFor(() =>
                    expect(workers[1]?.postMessage).toHaveBeenCalledWith(
                        expect.objectContaining({ type: phase }),
                    ),
                );
                expect(urls[1]).toContain("engine.worker.dense.");
                if (cause === "threaded") expect(urls[1]).toContain("threaded");
                pause("");
                if (cause === "stop") await client.stop();
                else if (cause === "threaded" || cause === "single")
                    workers[1].onerror?.({} as ErrorEvent);
                else reply(workers[1], cause === "panic" ? "RuntimeError: unreachable" : "failed");
                await failed;
                const events: EngineEvent[] = [];
                client.subscribe((event) => events.push(event));
                await client.search({});
                expect(workers).toHaveLength(3);
                expect(urls[2]).toContain("engine.worker.single");
                expect(workers[2].terminate).not.toHaveBeenCalled();
                const sent = workers[2].postMessage.mock.calls.map(([command]) => command);
                expect(sent).toContainEqual(
                    expect.objectContaining({
                        type: "loadNnue",
                        source: { type: "idb", id: "normal" },
                    }),
                );
                expect(sent).toContainEqual(
                    expect.objectContaining({ name: "FV_SCALE", value: 14 }),
                );
                if (cause !== "panic")
                    expect(sent).toContainEqual(
                        expect.objectContaining({ type: "loadPosition", moves: ["7g7f"] }),
                    );
                expect(sent.at(-1).type).toBe("search");
                const payload = { type: "bestmove", move: cause === "panic" ? "7g7f" : "3c3d" };
                workers[2].onmessage?.({ data: { type: "event", payload } } as MessageEvent);
                expect(events).toContainEqual(payload);
                expect(client.getBackendStatus?.()).toBe("ready");
            },
        );

        it.each([true, false])(
            "通常探索の結果を失わず形式変更を拒否する (開始待ち=%s)",
            async (starting) => {
                const { client, workers } = await setup();
                const events: EngineEvent[] = [];
                client.subscribe((event) => events.push(event));
                const search = client.search({});
                if (!starting) await search;
                await expect(client.loadNnue?.("dense")).rejects.toMatchObject({
                    code: "searchBeforeNnue",
                });
                await search;
                expect(workers[0].terminate).not.toHaveBeenCalled();
                const payload = { type: "bestmove", move: "3c3d" };
                workers[0].onmessage?.({ data: { type: "event", payload } } as MessageEvent);
                expect(events).toContainEqual(payload);
            },
        );

        it("切り替え開始後に依頼された探索は新しい Worker に送る", async () => {
            const { client, workers } = await setup();
            await Promise.all([client.loadNnue?.("dense"), client.search({})]);
            expect(workers[1].postMessage.mock.calls.at(-1)?.[0].type).toBe("search");
        });

        it("内蔵方式の競合を操作エラーとして返す", async () => {
            const { client, workers, pause, reply } = await setup();
            pause("loadNnue");
            const failed = expect(client.loadNnue?.("dense")).rejects.toMatchObject({
                code: "embeddedRoutingConflict",
            });
            await vi.waitFor(() =>
                expect(workers[1]?.postMessage).toHaveBeenCalledWith(
                    expect.objectContaining({ type: "loadNnue" }),
                ),
            );
            reply(workers[1], "NNUE_EMBEDDED_ROUTING_CONFLICT");
            await failed;
        });

        it("切り替え後に待機中の初期化を一つずつ行う", async () => {
            const { client, workers, pause, reply } = await setup(2);
            pause("loadNnue");
            const loading = client.loadNnue?.("dense");
            await vi.waitFor(() =>
                expect(workers[1]?.postMessage).toHaveBeenCalledWith(
                    expect.objectContaining({ type: "loadNnue" }),
                ),
            );
            const first = client.init({ threads: 3 });
            const second = client.init({ threads: 4 });
            pause("init");
            reply(workers[1]);
            await loading;
            await vi.waitFor(() => expect(workers).toHaveLength(3));
            expect(workers[2].postMessage).toHaveBeenCalledTimes(1);
            pause("");
            reply(workers[2]);
            await Promise.all([first, second]);
            expect(workers).toHaveLength(4);
            expect(workers[3].postMessage.mock.calls[0][0].opts.threads).toBe(4);
        });
    });

    describe("panic 復旧", () => {
        const ack = (worker: MockWorker, call: { requestId: string }) => {
            worker.onmessage?.({
                data: { type: "ack", requestId: call.requestId },
            } as MessageEvent);
        };

        const lastCallOfType = (worker: MockWorker, type: string) => {
            const calls = worker.postMessage.mock.calls;
            for (let i = calls.length - 1; i >= 0; i -= 1) {
                if (calls[i][0].type === type) return calls[i][0];
            }
            return undefined;
        };

        const setupWorkers = () => {
            const workers: MockWorker[] = [];
            const workerFactory = vi.fn((_kind: WorkerKind) => {
                const worker = createMockWorker();
                workers.push(worker);
                return worker as unknown as Worker;
            });
            return { workers, workerFactory };
        };

        it.each([
            { threads: 1, fallback: false },
            { threads: 4, fallback: false },
            { threads: 4, fallback: true },
        ])("初期化中のpanic後も復旧Workerを維持する %j", async ({ threads, fallback }) => {
            vi.stubGlobal("crossOriginIsolated", true);
            vi.stubGlobal("navigator", { hardwareConcurrency: 8 });
            const { workers, workerFactory } = setupWorkers();
            const client = createWasmEngineClient({ workerFactory });
            const events: EngineEvent[] = [];
            client.subscribe((event) => events.push(event));
            const firstInit = client.init({ threads });
            const rejected = expect(firstInit).rejects.toThrow("RuntimeError: unreachable");

            if (fallback) {
                const command = lastCallOfType(workers[0], "init");
                workers[0].onmessage?.({
                    data: { type: "ack", requestId: command.requestId, error: "init failed" },
                } as MessageEvent);
                await vi.waitFor(() =>
                    expect(workers[1]?.postMessage).toHaveBeenCalledWith(
                        expect.objectContaining({ type: "init" }),
                    ),
                );
            }
            const failedWorker = workers[workers.length - 1];
            const command = lastCallOfType(failedWorker, "init");
            failedWorker.onmessage?.({
                data: {
                    type: "ack",
                    requestId: command.requestId,
                    error: "RuntimeError: unreachable",
                },
            } as MessageEvent);
            await rejected;
            await vi.waitFor(() =>
                expect(workers[fallback ? 2 : 1]?.postMessage).toHaveBeenCalledWith(
                    expect.objectContaining({ type: "init" }),
                ),
            );

            const replacement = workers[workers.length - 1];
            expect(replacement).not.toBe(failedWorker);
            expect(replacement.terminate).not.toHaveBeenCalled();
            // 復旧中のコマンドは新しい初期化を待ち、重複 init を送らない。
            const load = client.loadPosition("startpos");
            expect(replacement.postMessage).toHaveBeenCalledTimes(1);
            ack(replacement, lastCallOfType(replacement, "init"));
            await vi.waitFor(() =>
                expect(lastCallOfType(replacement, "loadPosition")).toBeDefined(),
            );
            ack(replacement, lastCallOfType(replacement, "loadPosition"));
            await load;
            expect(workers).toHaveLength(fallback ? 3 : 2);
            expect(replacement.terminate).not.toHaveBeenCalled();
            expect(client.getBackendStatus?.()).toBe("ready");
            expect(
                events.filter((event) => event.type === "error" && event.severity !== "warning"),
            ).toHaveLength(0);
            await client.dispose();
        });

        it("panic (unreachable) 検出時に worker を作り直して再初期化する", async () => {
            const { workers, workerFactory } = setupWorkers();
            const client = createWasmEngineClient({ workerFactory });

            const initPromise = client.init();
            ack(workers[0], workers[0].postMessage.mock.calls[0][0]);
            await initPromise;

            // Rust panic はエラーイベントとして届く
            workers[0].onmessage?.({
                data: {
                    type: "events",
                    payload: [{ type: "error", message: "RuntimeError: unreachable executed" }],
                },
            } as MessageEvent);
            await vi.waitFor(() =>
                expect(workers[1]?.postMessage).toHaveBeenCalledWith(
                    expect.objectContaining({ type: "init" }),
                ),
            );

            expect(workers[0].terminate).toHaveBeenCalled();
            expect(workerFactory).toHaveBeenCalledTimes(2);

            const reinitCall = lastCallOfType(workers[1], "init");
            expect(reinitCall).toBeDefined();
            ack(workers[1], reinitCall);

            // 復旧後は新 worker で loadPosition が成功する
            const loadPromise = client.loadPosition("startpos", ["7g7f"]);
            await vi.waitFor(() =>
                expect(lastCallOfType(workers[1], "loadPosition")).toBeDefined(),
            );
            const loadCall = lastCallOfType(workers[1], "loadPosition");
            expect(loadCall).toBeDefined();
            ack(workers[1], loadCall);
            await loadPromise;

            expect(client.getBackendStatus?.()).toBe("ready");
        });

        it("panic 復旧時に読み込み済み NNUE を再ロードする", async () => {
            const { workers, workerFactory } = setupWorkers();
            const client = createWasmEngineClient({ workerFactory });

            const initPromise = client.init();
            ack(workers[0], workers[0].postMessage.mock.calls[0][0]);
            await initPromise;

            const layerStacks = {
                bucketMode: "progresskpabs" as const,
                progressBuckets: 9,
                progressCoeffBase64: "coefficients",
            };
            const nnuePromise = client.loadNnue?.("nnue-1", layerStacks);
            await vi.waitFor(() => expect(lastCallOfType(workers[0], "loadNnue")).toBeDefined());
            const nnueCall = lastCallOfType(workers[0], "loadNnue");
            expect(nnueCall.layerStacks).toEqual(layerStacks);
            ack(workers[0], nnueCall);
            await nnuePromise;

            workers[0].onmessage?.({
                data: {
                    type: "event",
                    payload: { type: "error", message: "RuntimeError: unreachable" },
                },
            } as MessageEvent);
            await vi.waitFor(() =>
                expect(workers[1]?.postMessage).toHaveBeenCalledWith(
                    expect.objectContaining({ type: "init" }),
                ),
            );

            const reinitCall = lastCallOfType(workers[1], "init");
            ack(workers[1], reinitCall);
            await vi.waitFor(() => expect(lastCallOfType(workers[1], "loadNnue")).toBeDefined());

            // 再初期化パスで NNUE が再ロードされる
            const restoredNnue = lastCallOfType(workers[1], "loadNnue");
            expect(restoredNnue).toBeDefined();
            expect(restoredNnue.source).toEqual({ type: "idb", id: "nnue-1" });
            expect(restoredNnue.layerStacks).toEqual(layerStacks);
            ack(workers[1], restoredNnue);
        });

        it("待機中コマンドの ack エラーが panic を示す場合も worker を作り直す", async () => {
            const { workers, workerFactory } = setupWorkers();
            const client = createWasmEngineClient({ workerFactory });

            const initPromise = client.init();
            ack(workers[0], workers[0].postMessage.mock.calls[0][0]);
            await initPromise;

            const loadPromise = client.loadPosition("startpos", ["7c8c+"]);
            await vi.waitFor(() =>
                expect(lastCallOfType(workers[0], "loadPosition")).toBeDefined(),
            );
            const loadCall = lastCallOfType(workers[0], "loadPosition");
            workers[0].onmessage?.({
                data: {
                    type: "ack",
                    requestId: loadCall.requestId,
                    error: "RuntimeError: unreachable",
                },
            } as MessageEvent);

            await expect(loadPromise).rejects.toThrow("unreachable");
            await vi.waitFor(() =>
                expect(workers[1]?.postMessage).toHaveBeenCalledWith(
                    expect.objectContaining({ type: "init" }),
                ),
            );

            expect(workers[0].terminate).toHaveBeenCalled();
            expect(workerFactory).toHaveBeenCalledTimes(2);

            const reinitCall = lastCallOfType(workers[1], "init");
            expect(reinitCall).toBeDefined();
            ack(workers[1], reinitCall);

            const nextLoadPromise = client.loadPosition("startpos", ["7g7f"]);
            await vi.waitFor(() =>
                expect(lastCallOfType(workers[1], "loadPosition")).toBeDefined(),
            );
            const nextLoadCall = lastCallOfType(workers[1], "loadPosition");
            expect(nextLoadCall).toBeDefined();
            ack(workers[1], nextLoadCall);
            await nextLoadPromise;
        });

        it.each([false, true])(
            "panic 復旧後に局面リセットを通知する (fallback=%s)",
            async (fallback) => {
                vi.stubGlobal("crossOriginIsolated", true);
                vi.stubGlobal("navigator", { hardwareConcurrency: 8 });
                const { workers, workerFactory } = setupWorkers();
                const client = createWasmEngineClient({ workerFactory });

                const initPromise = client.init({ threads: fallback ? 4 : 1 });
                ack(workers[0], workers[0].postMessage.mock.calls[0][0]);
                await initPromise;
                const position = client.loadPosition("startpos", ["7g7f"]);
                await vi.waitFor(() =>
                    expect(lastCallOfType(workers[0], "loadPosition")).toBeDefined(),
                );
                ack(workers[0], lastCallOfType(workers[0], "loadPosition"));
                await position;

                const events: unknown[] = [];
                client.subscribe((event) => events.push(event));

                workers[0].onmessage?.({
                    data: {
                        type: "event",
                        payload: { type: "error", message: "RuntimeError: unreachable" },
                    },
                } as MessageEvent);
                await vi.waitFor(() =>
                    expect(workers[1]?.postMessage).toHaveBeenCalledWith(
                        expect.objectContaining({ type: "init" }),
                    ),
                );

                const reinitCall = lastCallOfType(workers[1], "init");
                if (fallback) {
                    expect(workerFactory.mock.calls).toEqual([["threaded"], ["threaded"]]);
                    workers[1].onmessage?.({
                        data: {
                            type: "ack",
                            requestId: reinitCall.requestId,
                            error: "init failed",
                        },
                    } as MessageEvent);
                    await vi.waitFor(() =>
                        expect(workerFactory).toHaveBeenLastCalledWith("single"),
                    );
                    ack(workers[2], lastCallOfType(workers[2], "init"));
                } else {
                    ack(workers[1], reinitCall);
                }

                await vi.waitFor(() =>
                    expect(events).toContainEqual(
                        expect.objectContaining({
                            type: "error",
                            severity: "warning",
                            code: "WASM_WORKER_FAILED",
                            operationNotice: "positionResetAfterRecovery",
                        }),
                    ),
                );
                expect(lastCallOfType(workers[fallback ? 2 : 1], "loadPosition")).toBeUndefined();
            },
        );

        it("通常のエラー (panic でない) では worker を作り直さない", async () => {
            const { workers, workerFactory } = setupWorkers();
            const client = createWasmEngineClient({ workerFactory });

            const initPromise = client.init();
            ack(workers[0], workers[0].postMessage.mock.calls[0][0]);
            await initPromise;

            const received = vi.fn();
            client.subscribe(received);
            workers[0].onmessage?.({
                data: {
                    type: "event",
                    payload: { type: "error", message: "no legal moves" },
                },
            } as MessageEvent);

            expect(received).toHaveBeenCalledWith(
                expect.objectContaining({ message: "no legal moves" }),
            );
            expect(workers[0].terminate).not.toHaveBeenCalled();
            expect(workerFactory).toHaveBeenCalledTimes(1);
        });
    });
});

describe("searchUpdateMinNodes", () => {
    it("スマートフォンは 200 万、PC は 500 万局面から途中経過を出す", () => {
        expect(searchUpdateMinNodes({ coarsePointer: true })).toBe(2_000_000);
        expect(searchUpdateMinNodes({ coarsePointer: false })).toBe(5_000_000);
    });
});

describe("studyReadingHashMb", () => {
    it("メモリが 8 GB なら 256 MB、それ未満は 64 MB。分からなければスマートフォンは 64 MB、PC は 256 MB", () => {
        expect(studyReadingHashMb({ deviceMemoryGb: 8, coarsePointer: true })).toBe(256);
        expect(studyReadingHashMb({ deviceMemoryGb: 4, coarsePointer: false })).toBe(64);
        expect(studyReadingHashMb({ coarsePointer: true })).toBe(64);
        expect(studyReadingHashMb({ coarsePointer: false })).toBe(256);
    });
});

describe("memoryThreadCap", () => {
    it.each([
        { device: { coarsePointer: true }, cap: 2 },
        { device: { coarsePointer: true, deviceMemoryGb: 2 }, cap: 1 },
        { device: { coarsePointer: true, deviceMemoryGb: 4 }, cap: 2 },
        { device: { coarsePointer: true, deviceMemoryGb: 8 }, cap: 4 },
        { device: { coarsePointer: false }, cap: 8 },
        { device: { coarsePointer: false, deviceMemoryGb: 4 }, cap: 2 },
        { device: { coarsePointer: false, deviceMemoryGb: 8 }, cap: 8 },
    ])("$device なら $cap 本まで", ({ device, cap }) => {
        expect(memoryThreadCap(device)).toBe(cap);
    });
});

describe("詰み探索 (mate.solve)", () => {
    /** 受けたコマンドにすぐ ack を返す worker (solveMate の結果は返さない) */
    const createAckingWorker = () => {
        const worker = createMockWorker();
        worker.postMessage.mockImplementation((command: { type: string; requestId?: string }) => {
            if (command.type === "solveMate" || !command.requestId) return;
            queueMicrotask(() =>
                worker.onmessage?.({
                    data: { type: "ack", requestId: command.requestId },
                } as MessageEvent),
            );
        });
        return worker;
    };
    const createReadyClient = async (threads = 1) => {
        const workers: MockWorker[] = [];
        const client = createWasmEngineClient({
            workerFactory: () => {
                const worker = createAckingWorker();
                workers.push(worker);
                return worker as unknown as Worker;
            },
        });
        await client.init({ threads });
        return { client, workers, worker: () => workers[workers.length - 1] };
    };
    const solveCalls = (worker: MockWorker) =>
        worker.postMessage.mock.calls
            .map((call) => call[0] as { type: string; requestId: string; params: unknown })
            .filter((c) => c.type === "solveMate");
    const reply = (worker: MockWorker, data: unknown) =>
        worker.onmessage?.({ data } as MessageEvent);

    afterEach(() => {
        vi.useRealTimers();
        vi.clearAllMocks();
        vi.unstubAllGlobals();
    });

    it("solveMate を送り、進捗と結果を受け取る", async () => {
        const { client, worker } = await createReadyClient();
        expect(client.mate?.available()).toBe(true);
        const progress = vi.fn();
        const solving = client.mate?.solve({ mode: "Power", threads: 4, timeMs: 1000 }, progress);
        await vi.waitFor(() => expect(solveCalls(worker())).toHaveLength(1));
        const [call] = solveCalls(worker());
        // スレッドの無い worker ではエンジンのスレッド数 1 に丸める
        expect(call.params).toEqual({ mode: "Power", threads: 1, timeMs: 1000 });
        reply(worker(), {
            type: "mateProgress",
            requestId: call.requestId,
            progress: { nodes: 10, elapsedMs: 1000 },
        });
        const outcome = { result: { kind: "mate", pv: ["G*5b"] }, nodes: 12, elapsedMs: 3 };
        reply(worker(), { type: "mateFinished", requestId: call.requestId, outcome });
        await expect(solving).resolves.toEqual(outcome);
        expect(progress).toHaveBeenCalledWith({ nodes: 10, elapsedMs: 1000 });
    });

    it("最短手順では shortest を送り、途中で分かった手順を受け取る", async () => {
        const { client, worker } = await createReadyClient();
        const onLine = vi.fn();
        const solving = client.mate?.solve({ shortest: "tsume" }, undefined, onLine);
        await vi.waitFor(() => expect(solveCalls(worker())).toHaveLength(1));
        const [call] = solveCalls(worker());
        expect(call.params).toMatchObject({ shortest: "tsume" });
        const line = { kind: "bounded", pv: ["G*5b"] };
        reply(worker(), { type: "mateLine", requestId: call.requestId, line });
        reply(worker(), { type: "mateLine", requestId: "other", line });
        const outcome = { result: { kind: "unknown" }, nodes: 12, elapsedMs: 3 };
        reply(worker(), { type: "mateFinished", requestId: call.requestId, outcome });
        await expect(solving).resolves.toEqual(outcome);
        expect(onLine).toHaveBeenCalledTimes(1);
        expect(onLine).toHaveBeenCalledWith(line);
    });

    it("スレッド版ではエンジンのスレッド数を上限に丸める", async () => {
        vi.stubGlobal("crossOriginIsolated", true);
        vi.stubGlobal("SharedArrayBuffer", class {});
        vi.stubGlobal("navigator", { hardwareConcurrency: 8 });
        const { client, worker } = await createReadyClient(4);
        for (const [requested, expected] of [
            [8, 4],
            [2, 2],
            [0, 1],
        ]) {
            const solving = client.mate?.solve({ threads: requested });
            await vi.waitFor(() => expect(solveCalls(worker()).length).toBeGreaterThan(0));
            const call = solveCalls(worker()).at(-1);
            expect(call?.params).toMatchObject({ threads: expected });
            reply(worker(), {
                type: "mateFinished",
                requestId: call?.requestId,
                outcome: { result: { kind: "unknown" }, nodes: 0, elapsedMs: 0 },
            });
            await solving;
            worker().postMessage.mockClear();
        }
    });

    it("不正な引数は worker に送らずに失敗する", async () => {
        const { client, worker } = await createReadyClient();
        await expect(client.mate?.solve({ mode: "Fast" as never })).rejects.toThrow(RangeError);
        await expect(client.mate?.solve({ mode: "Auto" as never })).rejects.toThrow(RangeError);
        await expect(client.mate?.solve({ hashMb: Number.NaN })).rejects.toThrow(RangeError);
        await expect(client.mate?.solve({ timeMs: -1 })).rejects.toThrow(RangeError);
        await expect(client.mate?.solve({ shortest: "all" as never })).rejects.toThrow(RangeError);
        expect(solveCalls(worker())).toHaveLength(0);
    });

    it("mateError で失敗する", async () => {
        const { client, worker } = await createReadyClient();
        const solving = client.mate?.solve({ mode: "Speed" });
        await vi.waitFor(() => expect(solveCalls(worker())).toHaveLength(1));
        reply(worker(), {
            type: "mateError",
            requestId: solveCalls(worker())[0].requestId,
            message: "bad",
        });
        await expect(solving).rejects.toThrow("bad");
    });

    it("panic の mateError では、失敗を返す前に worker を作り直し始める", async () => {
        const { client, workers, worker } = await createReadyClient();
        const solving = client.mate?.solve({});
        await vi.waitFor(() => expect(solveCalls(worker())).toHaveLength(1));
        const broken = worker();
        reply(broken, {
            type: "mateError",
            requestId: solveCalls(broken)[0].requestId,
            message: "RuntimeError: unreachable",
        });
        expect(broken.terminate).toHaveBeenCalled();
        expect(workers.length).toBe(2);
        await expect(solving).rejects.toThrow("unreachable");
    });

    it("解いている間のほかの操作はすぐ失敗する", async () => {
        const { client, worker } = await createReadyClient();
        const solving = client.mate?.solve({});
        await vi.waitFor(() => expect(solveCalls(worker())).toHaveLength(1));
        await expect(client.loadPosition("startpos")).rejects.toThrow("詰み探索");
        await expect(client.search({})).rejects.toThrow("詰み探索");
        await expect(client.setOption("MultiPV", 2)).rejects.toThrow("詰み探索");
        await expect(client.mate?.solve({})).rejects.toThrow("詰み探索");
        reply(worker(), {
            type: "mateFinished",
            requestId: solveCalls(worker())[0].requestId,
            outcome: { result: { kind: "noMate" }, nodes: 1, elapsedMs: 0 },
        });
        await solving;
        await expect(client.loadPosition("startpos")).resolves.toBeUndefined();
    });

    it("stop で worker を作り直すと、待っている solve は失敗する", async () => {
        const { client, worker } = await createReadyClient();
        const solving = client.mate?.solve({});
        await vi.waitFor(() => expect(solveCalls(worker())).toHaveLength(1));
        const first = worker();
        await client.stop();
        await expect(solving).rejects.toThrow();
        expect(first.terminate).toHaveBeenCalled();
    });

    it("準備中に stop すると、solve を worker に送らずに失敗する", async () => {
        const { client, workers } = await createReadyClient();
        const solving = client.mate?.solve({});
        await client.stop();
        await expect(solving).rejects.toThrow();
        expect(workers.flatMap((w) => solveCalls(w))).toHaveLength(0);
    });

    it("モックのエンジンでは使えない", async () => {
        const client = createWasmEngineClient({ useMock: true });
        await client.init();
        expect(client.mate?.available()).toBe(false);
        await expect(client.mate?.solve({})).rejects.toThrow("詰み探索は利用できません");
    });

    it("初期化前に呼んでも、スレッド版の worker の生成で自分の solve を取り消さない", async () => {
        vi.stubGlobal("crossOriginIsolated", true);
        vi.stubGlobal("SharedArrayBuffer", class {});
        vi.stubGlobal("navigator", { hardwareConcurrency: 8 });
        const workers: MockWorker[] = [];
        const client = createWasmEngineClient({
            workerFactory: () => {
                const worker = createAckingWorker();
                workers.push(worker);
                return worker as unknown as Worker;
            },
        });
        const solving = client.mate?.solve({});
        await vi.waitFor(() => expect(workers.flatMap((w) => solveCalls(w))).toHaveLength(1));
        const worker = workers[workers.length - 1];
        reply(worker, {
            type: "mateFinished",
            requestId: solveCalls(worker)[0].requestId,
            outcome: { result: { kind: "noMate" }, nodes: 1, elapsedMs: 0 },
        });
        await expect(solving).resolves.toMatchObject({ result: { kind: "noMate" } });
    });

    it("通常探索を始めた直後の solve は失敗する", async () => {
        const { client } = await createReadyClient();
        const searching = client.search({});
        await expect(client.mate?.solve({})).rejects.toThrow("通常探索");
        await searching;
    });

    it("wasm 側で受け取れない数値は送る前に失敗し、置換表は上限に丸める", async () => {
        const { client, worker } = await createReadyClient();
        await expect(client.mate?.solve({ nodes: 2 ** 53 })).rejects.toThrow(RangeError);
        const solving = client.mate?.solve({ hashMb: 2 ** 32 });
        await vi.waitFor(() => expect(solveCalls(worker())).toHaveLength(1));
        const [call] = solveCalls(worker());
        expect(call.params).toMatchObject({ hashMb: 1024 });
        reply(worker(), {
            type: "mateFinished",
            requestId: call.requestId,
            outcome: { result: { kind: "unknown" }, nodes: 0, elapsedMs: 0 },
        });
        await solving;
    });

    it("初期化待ちの solve を reset で取り消すと、続く init は待たされずに進む", async () => {
        const workers: MockWorker[] = [];
        const client = createWasmEngineClient({
            workerFactory: () => {
                // init の ack を返さない worker (初期化待ちのまま)
                const worker = createMockWorker();
                workers.push(worker);
                return worker as unknown as Worker;
            },
        });
        const solving = client.mate?.solve({});
        solving?.catch(() => {});
        await client.reset?.();
        const initializing = client.init();
        const initCall = workers
            .at(-1)
            ?.postMessage.mock.calls.map((call) => call[0])
            .find((c) => c.type === "init");
        expect(initCall).toBeDefined();
        workers.at(-1)?.onmessage?.({
            data: { type: "ack", requestId: initCall.requestId },
        } as MessageEvent);
        await expect(initializing).resolves.toBeUndefined();
        await expect(solving).rejects.toThrow();
    });

    it("解いている間は解析の release もすぐ失敗する", async () => {
        const { client, worker } = await createReadyClient();
        const solving = client.mate?.solve({});
        await vi.waitFor(() => expect(solveCalls(worker())).toHaveLength(1));
        await expect(client.analysis?.release()).rejects.toThrow("詰み探索");
        reply(worker(), {
            type: "mateFinished",
            requestId: solveCalls(worker())[0].requestId,
            outcome: { result: { kind: "noMate" }, nodes: 1, elapsedMs: 0 },
        });
        await solving;
    });

    it("初期化待ちの通常探索を reset した後の通常探索の準備中も、solve は失敗する", async () => {
        const workers: MockWorker[] = [];
        const client = createWasmEngineClient({
            workerFactory: () => {
                const worker = createMockWorker();
                workers.push(worker);
                return worker as unknown as Worker;
            },
        });
        const first = client.search({});
        first.catch(() => {});
        await client.reset?.();
        const second = client.search({});
        second.catch(() => {});
        // 取り消した 1 つめの準備が終わっても、2 つめの準備中の印は残る
        await expect(first).rejects.toThrow();
        await expect(client.mate?.solve({})).rejects.toThrow("通常探索");
    });

    it("通常探索を 2 回送ると、2 つめの bestmove まで solve は失敗する", async () => {
        const { client, worker } = await createReadyClient();
        await client.search({});
        await client.search({});
        const bestmove = { type: "event", payload: { type: "bestmove", move: "7g7f" } };
        reply(worker(), bestmove);
        await expect(client.mate?.solve({})).rejects.toThrow("通常探索");
        reply(worker(), bestmove);
        const solving = client.mate?.solve({});
        await vi.waitFor(() => expect(solveCalls(worker())).toHaveLength(1));
        reply(worker(), {
            type: "mateFinished",
            requestId: solveCalls(worker())[0].requestId,
            outcome: { result: { kind: "noMate" }, nodes: 1, elapsedMs: 0 },
        });
        await solving;
    });

    it("先に送った通常探索が失敗しても、後ろの探索が終わるまで solve は失敗する", async () => {
        const { client, worker } = await createReadyClient();
        await client.search({});
        await client.search({});
        reply(worker(), { type: "searchFailed" });
        reply(worker(), {
            type: "event",
            payload: { type: "error", severity: "error", message: "invalid limits" },
        });
        await expect(client.mate?.solve({})).rejects.toThrow("通常探索");
        reply(worker(), { type: "event", payload: { type: "bestmove", move: "7g7f" } });
        const solving = client.mate?.solve({});
        await vi.waitFor(() => expect(solveCalls(worker())).toHaveLength(1));
        reply(worker(), {
            type: "mateFinished",
            requestId: solveCalls(worker())[0].requestId,
            outcome: { result: { kind: "noMate" }, nodes: 1, elapsedMs: 0 },
        });
        await solving;
    });

    it("通常探索の送信に失敗しても、実行中の件数に残らない", async () => {
        const { client, worker } = await createReadyClient();
        const post = worker().postMessage.getMockImplementation();
        worker().postMessage.mockImplementationOnce(() => {
            throw new Error("DataCloneError");
        });
        await expect(client.search({})).rejects.toThrow("DataCloneError");
        if (post) worker().postMessage.mockImplementation(post);
        await client.search({});
        reply(worker(), { type: "event", payload: { type: "bestmove", move: "7g7f" } });
        const solving = client.mate?.solve({});
        await vi.waitFor(() => expect(solveCalls(worker())).toHaveLength(1));
        reply(worker(), {
            type: "mateFinished",
            requestId: solveCalls(worker())[0].requestId,
            outcome: { result: { kind: "noMate" }, nodes: 1, elapsedMs: 0 },
        });
        await solving;
    });

    it("stop の後の作り直しで局面を戻し終えてから solveMate を送る", async () => {
        let makeWorker: () => MockWorker = createAckingWorker;
        const client = createWasmEngineClient({
            workerFactory: () => makeWorker() as unknown as Worker,
        });
        await client.init();
        await client.loadPosition("4k4/9/4P4/9/9/9/9/9/4K4 b G 1");
        // 作り直した worker では局面の復元の ack を遅らせる
        const restore: { release?: () => void } = {};
        const order: string[] = [];
        makeWorker = () => {
            const worker = createMockWorker();
            worker.postMessage.mockImplementation(
                (command: { type: string; requestId?: string }) => {
                    order.push(command.type);
                    if (command.type === "solveMate" || !command.requestId) return;
                    const ack = () =>
                        worker.onmessage?.({
                            data: { type: "ack", requestId: command.requestId },
                        } as MessageEvent);
                    if (command.type === "loadPosition") restore.release = ack;
                    else queueMicrotask(ack);
                },
            );
            return worker;
        };
        await client.stop();
        await vi.waitFor(() => expect(restore.release).toBeDefined());
        const solving = client.mate?.solve({});
        solving?.catch(() => {});
        vi.useFakeTimers();
        setTimeout(() => {
            order.push("restoreAck");
            restore.release?.();
        }, 1);
        await vi.advanceTimersToNextTimerAsync();
        await vi.waitFor(() => expect(order).toContain("solveMate"));
        expect(order.filter((event) => event === "restoreAck" || event === "solveMate")).toEqual([
            "restoreAck",
            "solveMate",
        ]);
    });

    it("worker のエラーから single に作り直す途中も、局面を戻し終えてから solveMate を送る", async () => {
        vi.stubGlobal("crossOriginIsolated", true);
        vi.stubGlobal("SharedArrayBuffer", class {});
        vi.stubGlobal("navigator", { hardwareConcurrency: 8 });
        let makeWorker: () => MockWorker = createAckingWorker;
        const created: MockWorker[] = [];
        const client = createWasmEngineClient({
            workerFactory: () => {
                const worker = makeWorker();
                created.push(worker);
                return worker as unknown as Worker;
            },
        });
        await client.init({ threads: 4 });
        await client.loadPosition("4k4/9/4P4/9/9/9/9/9/4K4 b G 1");
        const restore: { release?: () => void } = {};
        const order: string[] = [];
        makeWorker = () => {
            const worker = createMockWorker();
            worker.postMessage.mockImplementation(
                (command: { type: string; requestId?: string }) => {
                    order.push(command.type);
                    if (command.type === "solveMate" || !command.requestId) return;
                    const ack = () =>
                        worker.onmessage?.({
                            data: { type: "ack", requestId: command.requestId },
                        } as MessageEvent);
                    if (command.type === "loadPosition") restore.release = ack;
                    else queueMicrotask(ack);
                },
            );
            return worker;
        };
        created[created.length - 1].onerror?.({ message: "worker failed" } as ErrorEvent);
        await vi.waitFor(() => expect(restore.release).toBeDefined());
        const solving = client.mate?.solve({});
        solving?.catch(() => {});
        vi.useFakeTimers();
        setTimeout(() => {
            order.push("restoreAck");
            restore.release?.();
        }, 1);
        await vi.advanceTimersToNextTimerAsync();
        await vi.waitFor(() => expect(order).toContain("solveMate"));
        expect(order.filter((event) => event === "restoreAck" || event === "solveMate")).toEqual([
            "restoreAck",
            "solveMate",
        ]);
    });

    /** スレッド版で初期化して局面を読み込んだ後、worker のエラーで single への作り直しを始める */
    const startRecovery = async (recovering: () => MockWorker) => {
        vi.stubGlobal("crossOriginIsolated", true);
        vi.stubGlobal("SharedArrayBuffer", class {});
        vi.stubGlobal("navigator", { hardwareConcurrency: 8 });
        let makeWorker: () => MockWorker = createAckingWorker;
        const created: MockWorker[] = [];
        const client = createWasmEngineClient({
            workerFactory: () => {
                const worker = makeWorker();
                created.push(worker);
                return worker as unknown as Worker;
            },
        });
        await client.init({ threads: 4 });
        await client.loadPosition("4k4/9/4P4/9/9/9/9/9/4K4 b G 1");
        makeWorker = recovering;
        created[created.length - 1].onerror?.({ message: "worker failed" } as ErrorEvent);
        return client;
    };

    it("作り直しの途中 (設定の適用の後) に変えた設定も、作り直しの後に送る", async () => {
        const restore: { release?: () => void } = {};
        const sent: { type: string; name?: string }[] = [];
        const client = await startRecovery(() => {
            const worker = createMockWorker();
            worker.postMessage.mockImplementation(
                (command: { type: string; requestId?: string; name?: string }) => {
                    sent.push(command);
                    if (!command.requestId) return;
                    const ack = () =>
                        worker.onmessage?.({
                            data: { type: "ack", requestId: command.requestId },
                        } as MessageEvent);
                    if (command.type === "loadPosition") restore.release = ack;
                    else queueMicrotask(ack);
                },
            );
            return worker;
        });
        await vi.waitFor(() => expect(restore.release).toBeDefined());
        const setting = client.setOption("MultiPV", 3);
        restore.release?.();
        await setting;
        expect(sent.some((c) => c.type === "setOption" && c.name === "MultiPV")).toBe(true);
    });

    it("作り直しに失敗したら、その間に呼んだ solve も失敗する", async () => {
        const client = await startRecovery(() => {
            const worker = createMockWorker();
            worker.postMessage.mockImplementation(
                (command: { type: string; requestId?: string }) => {
                    if (!command.requestId) return;
                    queueMicrotask(() =>
                        worker.onmessage?.({
                            data: {
                                type: "ack",
                                requestId: command.requestId,
                                error: command.type === "init" ? "init failed" : undefined,
                            },
                        } as MessageEvent),
                    );
                },
            );
            return worker;
        });
        await expect(client.mate?.solve({})).rejects.toThrow();
    });
});

describe("研究ノートの簡易 AI の Worker", () => {
    const workers: MockWorker[] = [];
    const page = Object.assign(new EventTarget(), { hidden: false });
    beforeEach(() => {
        vi.useFakeTimers();
        workers.length = 0;
        vi.stubGlobal("document", page);
        vi.stubGlobal("crossOriginIsolated", true);
        vi.stubGlobal("navigator", { hardwareConcurrency: 8 });
        vi.stubGlobal(
            "Worker",
            class {
                postMessage = vi.fn();
                terminate = vi.fn();
                onmessage = null;
                onerror = null;
                constructor() {
                    workers.push(this);
                }
            },
        );
    });
    afterEach(() => {
        page.dispatchEvent(new Event("visibilitychange"));
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });
    function ack(worker: MockWorker, expected: string) {
        const command = worker.postMessage.mock.calls.at(-1)?.[0];
        expect(command.type).toBe(expected);
        worker.onmessage?.({ data: { type: "ack", requestId: command.requestId } } as MessageEvent);
    }
    async function start(threads = 2) {
        const client = createWasmEngineClient({ reuseStudyWorker: true });
        const init = client.init({ threads });
        const worker = workers[workers.length - 1];
        ack(worker, "init");
        await init;
        return client;
    }
    it("破棄の完了後は同じスレッド数で初期化し直し、放置時は終了する", async () => {
        const first = await start();
        await first.dispose();
        ack(workers[0], "dispose");
        const second = await start();
        expect(workers).toHaveLength(1);
        await second.dispose();
        ack(workers[0], "dispose");
        vi.advanceTimersByTime(5000);
        expect(workers[0].terminate).toHaveBeenCalledTimes(1);
    });
    it("破棄の応答待ちやスレッド数が異なる場合は引き継がない", async () => {
        const first = await start();
        await first.dispose();
        const second = await start();
        expect(workers).toHaveLength(2);
        await second.dispose();
        ack(workers[1], "dispose");
        const third = await start(3);
        expect(workers).toHaveLength(3);
        await third.dispose();
    });
    it("評価の尺度を変更した Worker は直ちに終了する", async () => {
        const first = await start();
        const change = first.setOption("FV_SCALE", 16);
        await vi.advanceTimersByTimeAsync(0);
        ack(workers[0], "setOption");
        await change;
        await first.dispose();
        expect(workers[0].terminate).toHaveBeenCalledTimes(1);
    });
});
