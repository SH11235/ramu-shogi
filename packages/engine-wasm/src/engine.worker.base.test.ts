import { NNUE_MAX_SIZE_BYTES } from "@shogi/app-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createEngineWorker } from "./engine.worker.base";
import { loadNnueSnapshot } from "./nnue/indexed-db";

vi.mock("./nnue/indexed-db", () => ({ loadNnueSnapshot: vi.fn() }));

function setup(useDirectWrite = true, defaultWasmModule: Uint8Array | string = new Uint8Array()) {
    const postMessage = vi.fn();
    const scope: { onmessage?: (msg: { data: unknown }) => void; postMessage: typeof postMessage } =
        { postMessage };
    vi.stubGlobal("self", scope);
    const memory = new WebAssembly.Memory({ initial: 1 });
    const allocNnueBuffer = vi.fn(() => 8);
    const loadModelFromPtr = vi.fn();
    const freeNnueBuffer = vi.fn();
    const loadModel = vi.fn();
    const setEventHandler = vi.fn();
    const runSearch = vi.fn();

    const initWasm = vi.fn(async () => (useDirectWrite ? { memory } : undefined));
    createEngineWorker({
        initWasm,
        defaultWasmModule,
        applyMoves: vi.fn(),
        disposeEngine: vi.fn(),
        initEngine: vi.fn(),
        configureLayerStacks: vi.fn(),
        loadModel,
        allocNnueBuffer,
        loadModelFromPtr,
        freeNnueBuffer,
        loadPosition: vi.fn(),
        runSearch,
        setEventHandler,
        setOption: vi.fn(),
        stopEngine: vi.fn(),
    });

    let nextLoadId = 0;
    async function load(
        source:
            | { type: "bytes"; bytes: Uint8Array }
            | { type: "url"; url: string }
            | { type: "idb"; id: string },
        layerStacks?: { bucketMode: "kingrank9" },
    ) {
        if (!scope.onmessage) throw new Error("Expected worker message handler");
        const requestId = `model-${++nextLoadId}`;
        scope.onmessage({ data: { type: "loadNnue", requestId, source, layerStacks } });
        const ack = await vi.waitFor(() => {
            const message = postMessage.mock.calls.find(
                ([event]) => event.type === "ack" && event.requestId === requestId,
            );
            if (!message) throw new Error("Expected worker acknowledgement");
            return message[0];
        });
        return ack;
    }

    return {
        scope,
        runSearch,
        initWasm,
        allocNnueBuffer,
        freeNnueBuffer,
        load,
        loadModel,
        loadModelFromPtr,
        postMessage,
        setEventHandler,
    };
}

const bytes = new Uint8Array([1, 2, 3]);
const urlSource = { type: "url", url: "https://example.test/model.nnue" } as const;

function mockStream(contentLength: number, body: BodyInit = bytes) {
    const response = new Response(body, { headers: { "content-length": String(contentLength) } });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response));
    return response;
}

afterEach(() => vi.unstubAllGlobals());

it("標準モジュールを次のWorkerに渡し、記録時だけ元のURLを読み直す", async () => {
    const bytes = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]);
    const source = "/engine.wasm";
    const fetchBytes = vi.fn(
        async () => new Response(bytes, { headers: { "Content-Type": "application/wasm" } }),
    );
    vi.stubGlobal("fetch", fetchBytes);
    const first = setup(true, source);
    first.scope.onmessage?.({ data: { type: "init", requestId: "first", defaultModule: true } });
    await vi.waitFor(() =>
        expect(first.postMessage).toHaveBeenCalledWith({ type: "ack", requestId: "first" }),
    );
    const module = first.postMessage.mock.calls.find(
        ([event]) => event.type === "compiledDefault",
    )?.[0].module;
    expect(module).toBeInstanceOf(WebAssembly.Module);
    const next = setup(true, source);
    next.scope.onmessage?.({ data: { type: "init", requestId: "next", defaultModule: module } });
    await vi.waitFor(() =>
        expect(next.postMessage).toHaveBeenCalledWith({ type: "ack", requestId: "next" }),
    );
    expect(next.initWasm).toHaveBeenCalledWith({ module_or_path: module });
    expect(fetchBytes).toHaveBeenCalledTimes(1);
    next.scope.onmessage?.({ data: { type: "bookEngineInfo", requestId: "book" } });
    await vi.waitFor(() =>
        expect(fetchBytes).toHaveBeenCalledWith(source, { cache: "force-cache" }),
    );
});

it("コンパイルした応答を最初の記録要求でだけハッシュ化し、適用した条件を返す", async () => {
    const response = new Response(new TextEncoder().encode("abc"));
    const source = new Response(new TextEncoder().encode("abc"));
    const clone = vi.spyOn(response, "clone");
    const readBytes = vi.spyOn(source, "arrayBuffer");
    const fetchBytes = vi.fn().mockResolvedValueOnce(response).mockResolvedValueOnce(source);
    vi.stubGlobal("fetch", fetchBytes);
    const worker = setup();
    const send = async (type: string, requestId: string, args: object = {}) => {
        worker.scope.onmessage?.({ data: { type, requestId, ...args } });
        await vi.waitFor(() =>
            expect(worker.postMessage).toHaveBeenCalledWith({ type: "ack", requestId }),
        );
    };
    await send("init", "run", { wasmModule: "/engine.wasm", opts: { threads: 1, ttSizeMb: 32 } });
    expect(worker.initWasm).toHaveBeenCalledWith({ module_or_path: response });
    expect(fetchBytes).toHaveBeenCalledTimes(1);
    expect(clone).not.toHaveBeenCalled();
    expect(readBytes).not.toHaveBeenCalled();
    await send("setOption", "set", { name: "MultiPV", value: 3 });
    await send("bookEngineInfo", "first");
    await send("bookEngineInfo", "second");
    expect(worker.postMessage).toHaveBeenCalledWith({
        type: "bookEngineInfo",
        sha256: "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
        options: { Threads: "1", MaterialLevel: "9", MultiPV: "3", USI_Hash: "32" },
    });
    expect(fetchBytes).toHaveBeenCalledTimes(2);
    expect(fetchBytes).toHaveBeenLastCalledWith("/engine.wasm", { cache: "force-cache" });
    expect(readBytes).toHaveBeenCalledTimes(1);
});

describe("worker NNUE direct write", () => {
    it("cancels an unread download after allocation failure without waiting for cancellation", async () => {
        let rejectCancellation!: (error: Error) => void;
        const pendingCancellation = new Promise<void>((_, reject) => {
            rejectCancellation = reject;
        });
        const cancel = vi.fn(() => pendingCancellation);
        const response = mockStream(bytes.length, new ReadableStream({ cancel }));
        const worker = setup();
        worker.allocNnueBuffer.mockReturnValueOnce(0);

        await expect(worker.load(urlSource)).resolves.toMatchObject({
            error: "Error: Failed to allocate NNUE buffer",
        });
        expect(worker.loadModelFromPtr).not.toHaveBeenCalled();
        expect(worker.loadModel).not.toHaveBeenCalled();
        expect(worker.freeNnueBuffer).not.toHaveBeenCalled();
        expect(response.body?.locked).toBe(false);
        expect(cancel).toHaveBeenCalledTimes(1);

        rejectCancellation(new Error("Late cancellation failure"));
        const cancelOnRetry = vi.fn();
        mockStream(
            bytes.length,
            new ReadableStream<Uint8Array>({
                start(controller) {
                    controller.enqueue(bytes);
                    controller.close();
                },
                cancel: cancelOnRetry,
            }),
        );
        await expect(worker.load(urlSource)).resolves.toEqual({
            type: "ack",
            requestId: "model-2",
        });
        expect(worker.loadModelFromPtr).toHaveBeenCalledExactlyOnceWith(8, bytes.length);
        expect(cancelOnRetry).not.toHaveBeenCalled();
    });

    it.each([true, false])(
        "cancels the download after a buffer overflow (direct write: %s)",
        async (useDirectWrite) => {
            const cancel = vi.fn();
            const stream = new ReadableStream<Uint8Array>({
                start: (controller) => controller.enqueue(bytes),
                cancel,
            });
            const response = mockStream(2, stream);
            const worker = setup(useDirectWrite);

            await expect(worker.load(urlSource)).resolves.toMatchObject({
                error: "Error: Stream exceeds buffer: 3/2",
            });
            expect(worker.loadModelFromPtr).not.toHaveBeenCalled();
            if (useDirectWrite) {
                expect(worker.freeNnueBuffer).toHaveBeenCalledExactlyOnceWith(8, 2);
            } else {
                expect(worker.freeNnueBuffer).not.toHaveBeenCalled();
            }
            expect(cancel).toHaveBeenCalledTimes(1);
            expect(response.body?.locked).toBe(false);
        },
    );

    it("preserves an already errored download's original error", async () => {
        const upstreamError = new Error("Download failed");
        const stream = new ReadableStream<Uint8Array>({
            start: (controller) => controller.error(upstreamError),
        });
        const response = mockStream(bytes.length, stream);
        const worker = setup();

        await expect(worker.load(urlSource)).resolves.toMatchObject({
            error: "Error: Download failed",
        });
        expect(worker.loadModelFromPtr).not.toHaveBeenCalled();
        expect(worker.freeNnueBuffer).toHaveBeenCalledExactlyOnceWith(8, bytes.length);
        expect(response.body?.locked).toBe(false);
    });

    it("does not disturb an existing reader when a download body is already locked", async () => {
        const response = mockStream(bytes.length);
        const reader = response.body?.getReader();
        const worker = setup();
        worker.allocNnueBuffer.mockReturnValueOnce(0);

        try {
            await expect(worker.load(urlSource)).resolves.toMatchObject({
                error: "Error: Failed to allocate NNUE buffer",
            });
            expect(response.body?.locked).toBe(true);
            await expect(reader?.read()).resolves.toMatchObject({ value: bytes, done: false });
            expect(worker.loadModelFromPtr).not.toHaveBeenCalled();
            expect(worker.freeNnueBuffer).not.toHaveBeenCalled();
        } finally {
            reader?.releaseLock();
        }
    });

    it.each(["bytes", "url"] as const)(
        "reports a %s model error without freeing twice",
        async (type) => {
            const worker = setup();
            worker.loadModelFromPtr.mockImplementation(() => {
                throw new Error("Invalid model");
            });
            mockStream(bytes.length);

            await expect(
                worker.load(type === "bytes" ? { type, bytes } : urlSource),
            ).resolves.toMatchObject({ error: "Error: Invalid model" });
            expect(worker.loadModelFromPtr).toHaveBeenCalledWith(8, bytes.length);
            expect(worker.freeNnueBuffer).not.toHaveBeenCalled();
            expect(worker.postMessage).not.toHaveBeenCalledWith(
                expect.objectContaining({ type: "nnueLoaded" }),
            );
        },
    );

    it("frees a buffer when the stream ends before the model can be loaded", async () => {
        const total = bytes.length + 1;
        const response = mockStream(total);
        const worker = setup();

        await expect(worker.load(urlSource)).resolves.toMatchObject({
            error: `Error: Incomplete stream: ${bytes.length}/${total} bytes`,
        });
        expect(worker.loadModelFromPtr).not.toHaveBeenCalled();
        expect(worker.freeNnueBuffer).toHaveBeenCalledExactlyOnceWith(8, total);
        expect(response.body?.locked).toBe(false);
    });

    it("passes a model above the direct-write limit to load_model without allocating", async () => {
        const worker = setup();
        const large = {
            length: NNUE_MAX_SIZE_BYTES + 1,
        } as unknown as Uint8Array;

        await expect(worker.load({ type: "bytes", bytes: large })).resolves.toMatchObject({
            type: "ack",
        });
        expect(worker.allocNnueBuffer).not.toHaveBeenCalled();
        expect(worker.loadModel).toHaveBeenCalledExactlyOnceWith(large);
    });
});

describe("worker info throttling", () => {
    async function synchronousSearch(width: number) {
        const { scope, load, runSearch, postMessage, setEventHandler } = setup();
        await load({ type: "bytes", bytes });
        const emit = setEventHandler.mock.calls[0]?.[0];
        let now = 0;
        vi.stubGlobal("performance", { now: () => now });
        const packets = () =>
            postMessage.mock.calls.filter(([m]) => m.type === "events").map(([m]) => m.payload);
        const line = (depth: number, multipv: number) =>
            emit({ type: "info", depth, multipv, scoreCp: 10, pv: ["7g7f"] });
        scope.onmessage?.({ data: { type: "init", opts: { multiPv: width } } });
        const search = async (body: () => void) => {
            runSearch.mockImplementationOnce(body);
            scope.onmessage?.({ data: { type: "search" } });
            await vi.waitFor(() => expect(runSearch).toHaveBeenCalled());
            runSearch.mockClear();
        };
        return {
            search,
            packets,
            emit,
            line,
            tick: () => {
                now += 50;
            },
        };
    }

    it.each([1, 5, 20])(
        "publishes the whole synchronous depth before another callback (MultiPV %i)",
        async (width) => {
            const { search, packets, line, tick } = await synchronousSearch(width);
            let inside: number[][] = [];
            await search(() => {
                for (let depth = 12; depth <= 13; depth++) {
                    line(depth, 1);
                    for (let i = 2; i <= width; i++) line(depth, i);
                    tick();
                }
                inside = packets().map((batch) =>
                    batch.map((info: { multipv: number }) => info.multipv),
                );
            });
            const expected = Array.from({ length: width }, (_, i) => i + 1);
            expect(inside[0]).toEqual([1]);
            expect(inside.flat()).toEqual([...expected, ...expected]);
            expect(inside.length).toBeLessThanOrEqual(width === 1 ? 2 : 3);
        },
    );

    it("learns a shorter legal list, accepts growth and forgets it on restart", async () => {
        const { search, packets, line, tick, emit } = await synchronousSearch(5);
        const counts: number[] = [];
        await search(() => {
            for (const depth of [10, 11, 12, 13]) {
                tick();
                line(depth, 1);
                line(depth, 2);
                counts.push(packets().length);
                if (depth >= 12) for (let i = 3; i <= 5; i++) line(depth, i);
                counts.push(packets().length);
            }
            emit({ type: "bestmove", move: "7g7f" });
        });
        expect(counts).toEqual([1, 1, 2, 2, 3, 4, 4, 5]);
        const before = packets().length;
        await search(() => {
            line(13, 1);
            for (let i = 2; i <= 4; i++) line(13, i);
            emit({ type: "info", depth: 13, multipv: 5, currMove: "5g5f" });
            emit({ type: "info", depth: 13, multipv: 5, nodes: 123 });
            counts.push(packets().length - before);
            tick();
            emit({ type: "info", depth: 13, nodes: 456 });
            counts.push(packets().length - before);
            line(13, 5);
            emit({ type: "bestmove", move: "7g7f" });
        });
        expect(counts.slice(-2)).toEqual([1, 2]);
        expect(packets().at(-1)).toMatchObject([{ type: "bestmove" }]);
        expect(packets().at(-2)).toMatchObject([{ multipv: 5 }]);
    });

    it("falls back on elapsed time and flushes partial results before bestmove", async () => {
        const { search, packets, line, tick, emit } = await synchronousSearch(5);
        const snapshots: number[] = [];
        await search(() => {
            for (let i = 1; i <= 5; i++) line(12, i);
            tick();
            line(13, 1);
            snapshots.push(packets().length);
            tick();
            line(13, 2);
            snapshots.push(packets().length);
            line(13, 4);
            line(13, 5);
            snapshots.push(packets().length);
            emit({ type: "bestmove", move: "7g7f" });
        });
        expect(snapshots).toEqual([2, 3, 3]);
        expect(packets().slice(-3)).toMatchObject([
            [{ multipv: 1 }, { multipv: 2 }],
            [{ multipv: 4 }, { multipv: 5 }],
            [{ type: "bestmove" }],
        ]);
    });

    it("does not send a previous search's pending rows after restart", async () => {
        const { search, packets, line, emit } = await synchronousSearch(5);
        await search(() => {
            line(12, 1);
            line(12, 2);
        });
        await search(() => {
            line(13, 1);
            emit({ type: "bestmove", move: "7g7f" });
        });
        expect(packets()).toMatchObject([
            [{ depth: 12, multipv: 1 }],
            [{ depth: 13, multipv: 1 }],
            [{ type: "bestmove" }],
        ]);
    });

    it("publishes complete depths even within 50ms and holds interleaved progress", async () => {
        const { search, packets, line, tick, emit } = await synchronousSearch(5);
        const snapshots: number[] = [];
        await search(() => {
            for (let i = 1; i <= 5; i++) line(11, i);
            tick();
            line(12, 1);
            emit({ type: "info", depth: 12, nodes: 111 });
            emit({ type: "info", depth: 12, multipv: 5, currMove: "5g5f" });
            snapshots.push(packets().length);
            for (let i = 2; i <= 5; i++) line(12, i);
            snapshots.push(packets().length);
            for (let i = 1; i <= 5; i++) line(13, i);
            snapshots.push(packets().length);
        });
        expect(snapshots).toEqual([2, 3, 4]);
        expect(packets().at(-1)).toMatchObject(
            [1, 2, 3, 4, 5].map((multipv) => ({ depth: 13, multipv })),
        );
    });

    it("keeps candidate lines when progress and current-move infos arrive in the same interval", async () => {
        const { load, postMessage, setEventHandler } = setup();
        await load({ type: "bytes", bytes });
        const handler = setEventHandler.mock.calls[0]?.[0];
        if (!handler) throw new Error("Expected event handler");
        handler({ type: "info", depth: 20, scoreCp: 30, multipv: 1, pv: ["7g7f"] });
        handler({ type: "info", depth: 21, scoreCp: 10, multipv: 2, pv: ["2g2f"] });
        handler({ type: "info", depth: 21, nodes: 12_000_000, nps: 900_000, timeMs: 13_000 });
        handler({ type: "info", depth: 21, multipv: 1, currMove: "5g5f", currMoveNumber: 3 });
        // 読み終えた段の 1 本目は、同じ間引きの間に次の段の 1 本目が届いても残す。
        handler({ type: "info", depth: 21, scoreCp: 35, multipv: 1, pv: ["2g2f"] });
        handler({ type: "info", depth: 22, scoreCp: 40, multipv: 1, pv: ["2g2f"] });
        handler({ type: "bestmove", move: "7g7f" });
        const events = postMessage.mock.calls
            .filter(([message]) => message.type === "events")
            .flatMap(([message]) => message.payload);
        expect(events).toContainEqual(expect.objectContaining({ multipv: 2, pv: ["2g2f"] }));
        expect(events).toContainEqual(expect.objectContaining({ nodes: 12_000_000 }));
        expect(events).toContainEqual(expect.objectContaining({ currMove: "5g5f" }));
        expect(events.at(-1)).toMatchObject({ type: "bestmove" });
        // 届いた順に送る（新しい局面数のあとに、それより前に届いた本が来ない）。
        const indexOf = (match: (event: Record<string, unknown>) => boolean) =>
            events.findIndex(match);
        expect(events).toContainEqual(expect.objectContaining({ depth: 21, multipv: 1 }));
        expect(events).toContainEqual(expect.objectContaining({ depth: 22, multipv: 1 }));
        expect(indexOf((event) => event.multipv === 2)).toBeLessThan(
            indexOf((event) => event.nodes === 12_000_000),
        );
    });
});

it("設定復元直後の同一 NNUE は転送を省き、変更や別のコマンドを挟めば再ロードする", async () => {
    const worker = setup();
    const source = { type: "idb", id: "model" } as const;
    const blob = new Blob([bytes]);
    const snapshot = vi.mocked(loadNnueSnapshot);
    snapshot.mockResolvedValue({ blob, hash: "first" });
    await worker.load(source);
    expect(await worker.load(source)).toEqual({ type: "ack", requestId: "model-2" });
    expect(worker.loadModelFromPtr).toHaveBeenCalledTimes(1);
    expect(
        worker.postMessage.mock.calls.filter(([event]) => event.type === "nnueLoaded"),
    ).toHaveLength(2);
    snapshot.mockResolvedValue({ blob, hash: "second" });
    await worker.load(source);
    await worker.load(source, { bucketMode: "kingrank9" });
    expect(worker.loadModelFromPtr).toHaveBeenCalledTimes(3);
    worker.scope.onmessage?.({ data: { type: "init", opts: { threads: 1 } } });
    await worker.load(source, { bucketMode: "kingrank9" });
    expect(worker.loadModelFromPtr).toHaveBeenCalledTimes(4);
    snapshot.mockResolvedValue({ blob, hash: undefined });
    await worker.load(source);
    await worker.load(source);
    expect(worker.loadModelFromPtr).toHaveBeenCalledTimes(6);
});

it("再読込に失敗した場合、直前に成功したモデルも再検証する", async () => {
    const worker = setup();
    const source = { type: "idb", id: "model" } as const;
    const snapshot = vi.mocked(loadNnueSnapshot);
    snapshot.mockResolvedValue({ blob: new Blob([bytes]), hash: "first" });
    await worker.load(source);
    snapshot.mockRejectedValueOnce(new Error("missing"));
    expect((await worker.load(source)).error).toContain("missing");
    await worker.load(source);
    expect(worker.loadModelFromPtr).toHaveBeenCalledTimes(2);
});

it("候補手数などの復元では NNUE を保ち、駒得評価の後は読み直す", async () => {
    const worker = setup();
    const send = (data: object) => worker.scope.onmessage?.({ data });
    const source = { type: "idb", id: "model" } as const;
    vi.mocked(loadNnueSnapshot).mockResolvedValue({ blob: new Blob([bytes]), hash: "first" });
    send({ type: "init", opts: { threads: 1 } });
    await worker.load(source);
    for (const name of ["MultiPV", "USI_Hash", "FV_SCALE"])
        send({ type: "setOption", name, value: 2 });
    await worker.load(source);
    expect(worker.loadModelFromPtr).toHaveBeenCalledTimes(1);
    send({ type: "setOption", name: "MaterialLevel", value: 9 });
    await worker.load(source);
    expect(worker.loadModelFromPtr).toHaveBeenCalledTimes(2);
});
