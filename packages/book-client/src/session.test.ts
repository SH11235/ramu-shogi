import { describe, expect, it } from "vitest";
import { createHost, type SetupStep } from "./host";
import { createDevice, createWorkers } from "./test-support";
import type { AheadMove, BookProgress, SimilarPosition } from "./types";
import type { BookWasm, ByteSource, WasmBook } from "./wasm";

const LINE = { start: "s", startPly: 0, moves: [] };
const file = new File(["0123456789"], "a.db");

const notUsed = () => {
    throw new Error("Not used");
};

/** 呼ばれた順を `calls` に残す、中身の無い Wasm。 */
function createStub(calls: string[], overrides: Partial<WasmBook> = {}): BookWasm {
    const log = (name: string, result: unknown) => {
        calls.push(name);
        return JSON.stringify(result);
    };
    function createBook(source: ByteSource): WasmBook {
        let indexed = 0;
        return {
            free: () => undefined,
            info: () => log("info", { indexed: indexed >= 3 }),
            index_step: () => log("index", { done: ++indexed, total: 3 }),
            save_index: () => new Uint8Array([1]),
            load_index: () => undefined,
            set_added: (steps) => void calls.push(`added ${steps}`),
            set_values: (values) => void calls.push(`values ${values}`),
            opening: () => {
                const target = new Uint8Array(4);
                source.read(3, target);
                return log("opening", { ...LINE, start: new TextDecoder().decode(target) });
            },
            position: (sfen) => log(`position ${sfen}`, sfen),
            line: () => log("line", null),
            ahead: (_, usi) => log(`ahead ${usi}`, { usi }),
            parents: () => log("parents", []),
            with_board: () => log("withBoard", []),
            propagated: () => log("propagated", { propagated: true }),
            preview: () => log("preview", { status: "skipped", values: [1], connected: [] }),
            ...overrides,
        };
    }
    let steps = 0;
    return {
        Book: function Book(source: ByteSource) {
            return createBook(source);
        } as unknown as BookWasm["Book"],
        Similar: function Similar() {
            return {
                free: () => void calls.push("similar free"),
                step: () => {
                    steps += 1;
                    const found = [{ sfen: `found ${steps}` }];
                    return log("similar", { done: steps, total: 3, finished: steps >= 3, found });
                },
            };
        } as unknown as BookWasm["Similar"],
        cut: (_book, _request, _max, sink) => {
            sink?.write(new TextEncoder().encode("cut "));
            sink?.write(new TextEncoder().encode("book"));
            return JSON.stringify({ positions: 2, bytes: 8 });
        },
        estimate_export: () =>
            JSON.stringify({ method: "full", positions: 1, memoryBytes: 64, bytes: 100 }),
        reserve: (bytes) => void calls.push(`reserve ${bytes}`),
        export_book: (_book, method, _draw, sink, progress) => {
            progress("merge", 0, 1);
            progress("save", 1, 1);
            sink.write(new Uint8Array(5 << 20).fill(7));
            return JSON.stringify({ method, positions: 1, moves: 2 });
        },
        sort_db: notUsed,
        write_added: notUsed,
        read_added: notUsed,
    };
}

function start(overrides?: Partial<WasmBook>, device = createDevice()) {
    const calls: string[] = [];
    const workers = createWorkers({
        wasm: createStub(calls, overrides),
        storage: device.storage,
        fetch: async (url) => {
            if (url.endsWith("missing")) return new Response(null, { status: 404 });
            const { body } = new Response("downloaded");
            const packed = url.endsWith(".gz")
                ? body?.pipeThrough(new CompressionStream("gzip"))
                : body;
            const bytes = await new Response(packed).arrayBuffer();
            return new Response(bytes, { headers: { "Content-Length": String(bytes.byteLength) } });
        },
    });
    const setup = (): SetupStep[] => [["open", { file, index: null, cacheBytes: 0 }]];
    const host = createHost({ createWorker: workers.createWorker, setup });
    return { host, calls, workers, device };
}

const aheadRequest = (moves: string[]) => ({ sfen: "s", moves, line: LINE, ply: 0 });

describe("Worker の中の順番", () => {
    it("候補手の先を調べている間に、次の局面を引ける", async () => {
        const { host, calls } = start();
        const moves = ["a", "b", "c", "d", "e", "f"];
        let looked: Promise<unknown> | undefined;
        const found: AheadMove[] = [];
        await host.request("ahead", aheadRequest(moves), {
            onItem(move) {
                found.push(move);
                looked ??= host.request("position", { sfen: "next" });
            },
        });
        await looked;
        expect(found.map(({ usi }) => usi)).toEqual(moves);
        expect(calls.indexOf("position next")).toBeGreaterThan(calls.indexOf("ahead a"));
        expect(calls.indexOf("position next")).toBeLessThan(calls.indexOf("ahead f"));
    });

    it("中止した後の手は調べない", async () => {
        const { host, calls } = start();
        const controller = new AbortController();
        const result = host.request("ahead", aheadRequest(["a", "b", "c", "d", "e", "f"]), {
            signal: controller.signal,
            onItem: () => controller.abort(),
        });
        await expect(result).rejects.toMatchObject({ name: "AbortError" });
        await host.request("position", { sfen: "next" });
        expect(calls).not.toContain("ahead f");
    });

    it("索引より似た局面が、似た局面より親探しが先になる", async () => {
        const { host, calls } = start();
        const found: SimilarPosition[] = [];
        const order: string[] = [];
        const done = (name: string) => () => void order.push(name);
        await Promise.all([
            host.request("buildIndex", null).then(done("index")),
            host.request("propagated", null).then(done("propagated")),
            host
                .request(
                    "similar",
                    { query: { sfen: "s" }, count: 3, maxPlaces: 8 },
                    { onItem: (position) => found.push(position) },
                )
                .then(done("similar")),
            host.request("parents", { sfen: "s" }).then(done("parents")),
        ]);
        expect(order).toEqual(["parents", "similar", "index", "propagated"]);
        expect(found).toHaveLength(3);
        expect(calls.filter((name) => name === "similar free")).toHaveLength(1);
    });

    it("似た局面を途中でやめても、Wasm の側を片付ける", async () => {
        const { host, calls } = start();
        const controller = new AbortController();
        const query = { query: { sfen: "s" }, count: 3, maxPlaces: 8 };
        await host
            .request("similar", query, {
                signal: controller.signal,
                onItem: () => controller.abort(),
            })
            .catch(() => undefined);
        await host.request("info", null);
        expect(calls).toContain("similar free");
    });
});

describe("Worker の中の読み書き", () => {
    it("ファイルを位置で読み、読めなくなったら符号で断る", async () => {
        const { host, workers } = start();
        await expect(host.request("opening", null)).resolves.toMatchObject({ start: "3456" });
        workers.gone.add(file);
        await expect(host.request("opening", null)).rejects.toMatchObject({ code: "gone" });
    });

    it("Wasm の投げた符号と局面を渡し、見分けられないものは起こし直す", async () => {
        const { host, workers } = start({
            preview() {
                throw JSON.stringify({ code: "mutualCheck", message: "x", position: "s" });
            },
            parents() {
                throw new WebAssembly.RuntimeError("unreachable");
            },
        });
        await expect(host.request("preview", { limit: 1 })).rejects.toMatchObject({
            code: "mutualCheck",
            position: "s",
            message: "Book error: mutualCheck",
        });
        expect(workers.started()).toBe(1);
        await expect(host.request("parents", { sfen: "s" })).rejects.toMatchObject({
            code: "crashed",
        });
        expect(workers.started()).toBe(2);
        expect(workers.alive()).toBe(0);
    });

    it("切り出したものをファイルにする", async () => {
        const { host } = start();
        const request = {
            line: LINE,
            ply: 0,
            margins: { sente: 0, gote: 30 },
            maxPlies: null,
        };
        const input = { request, maxPositions: 10, name: "a-cut.db" };
        const { size, file: written } = await host.request("cut", input);
        expect(size).toEqual({ positions: 2, bytes: 8 });
        expect(written?.name).toBe("a-cut.db");
        await expect(written?.text()).resolves.toBe("cut book");
    });

    it("メモリを確保してから、端末の中のファイルへ書き出す", async () => {
        const { host, calls, device } = start();
        const phases: string[] = [];
        const result = await host.request(
            "export",
            { steps: [], path: "out" },
            { onProgress: ({ phase }) => phases.push(phase) },
        );
        expect(phases).toEqual(["merge", "save"]);
        expect(calls).toContain("reserve 64");
        expect(result).toMatchObject({ method: "full", moves: 2 });
        expect(result.file.size).toBe(5 << 20);
        expect(device.files.get("out")?.every((byte) => byte === 7)).toBe(true);
    });

    it("空きが足りなければ、書き出す前と書く途中のどちらでも断る", async () => {
        for (const quota of [50, 1 << 20]) {
            const { host } = start({}, createDevice({ quota }));
            const result = host.request("export", { steps: [], path: "out" });
            await expect(result).rejects.toMatchObject({ code: "tooLittleStorage" });
        }
    });

    it("取得したものとファイルを、端末の中かメモリへ写す", async () => {
        const { host, device } = start();
        const copy = await host.request("copy", { from: file, path: "copy", name: "a.db" });
        await expect(copy.text()).resolves.toBe("0123456789");
        expect(device.files.has("copy")).toBe(true);
        const sample = await host.request("copy", { from: "/x", path: null, name: "x.db" });
        await expect(sample.text()).resolves.toBe("downloaded");
        const progress: BookProgress[] = [];
        const packed = await host.request(
            "copy",
            { from: "/x.gz", path: null, name: "x.db" },
            { onProgress: (at) => progress.push(at) },
        );
        await expect(packed.text()).resolves.toBe("downloaded");
        expect(progress.every(({ done, total }) => done === total && total !== 10)).toBe(true);
        const missing = host.request("copy", { from: "/missing", path: null, name: "x.db" });
        await expect(missing).rejects.toMatchObject({ code: "network" });
    });
});
