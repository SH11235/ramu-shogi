import { NNUE_MAX_SIZE_BYTES } from "@shogi/app-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createEngineWorker } from "./engine.worker.base";

function setup() {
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

    const initWasm = vi.fn(async () => ({ memory }));
    createEngineWorker({
        initWasm,
        defaultWasmModule: new Uint8Array(),
        applyMoves: vi.fn(),
        disposeEngine: vi.fn(),
        initEngine: vi.fn(),
        configureLayerStacks: vi.fn(),
        loadModel,
        allocNnueBuffer,
        loadModelFromPtr,
        freeNnueBuffer,
        loadPosition: vi.fn(),
        runSearch: vi.fn(),
        setEventHandler,
        setOption: vi.fn(),
        stopEngine: vi.fn(),
    });

    async function load(
        source: { type: "bytes"; bytes: Uint8Array } | { type: "url"; url: string },
    ) {
        if (!scope.onmessage) throw new Error("Expected worker message handler");
        scope.onmessage({ data: { type: "loadNnue", requestId: "model", source } });
        const ack = await vi.waitFor(() => {
            const message = postMessage.mock.calls.find(([event]) => event.type === "ack");
            if (!message) throw new Error("Expected worker acknowledgement");
            return message[0];
        });
        return ack;
    }

    return {
        scope,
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

function mockStream(contentLength: number) {
    const response = new Response(bytes, { headers: { "content-length": String(contentLength) } });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response));
    return response;
}

afterEach(() => vi.unstubAllGlobals());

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
    it("reports allocation failure without loading, freeing or locking the stream", async () => {
        const response = mockStream(bytes.length);
        const worker = setup();
        worker.allocNnueBuffer.mockReturnValue(0);

        await expect(worker.load(urlSource)).resolves.toMatchObject({
            error: "Error: Failed to allocate NNUE buffer",
        });
        expect(worker.loadModelFromPtr).not.toHaveBeenCalled();
        expect(worker.loadModel).not.toHaveBeenCalled();
        expect(worker.freeNnueBuffer).not.toHaveBeenCalled();
        expect(response.body?.locked).toBe(false);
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
