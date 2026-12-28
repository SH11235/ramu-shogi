import { describe, expect, it, vi } from "vitest";
import { createHost, type SetupStep } from "./host";
import { createDevice, createWorkers } from "./test-support";
import type { AheadMove, BookProgress, SimilarPosition } from "./types";
import type { BookWasm, ByteSource, WasmBook } from "./wasm";

const LINE = { start: "s", startPly: 0, moves: [] };
const CHECKED = { propagated: true, rows: 4, inside: 2, unscored: 0 };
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
        let checks = 0;
        return {
            free: () => undefined,
            info: () => log("info", { indexed: indexed >= 3 }),
            index_step: () => log("index", { done: ++indexed, total: 3 }),
            save_index: () => new Uint8Array([1]),
            load_index: () => undefined,
            set_added: (steps) => log(`added ${steps}`, []),
            set_values: (values) => void calls.push(`values ${values}`),
            opening: () => {
                const target = new Uint8Array(4);
                source.read(3, target);
                return log("opening", { ...LINE, start: new TextDecoder().decode(target) });
            },
            position: (sfen) => log(`position ${sfen}`, sfen),
            line: () => log("line", null),
            ahead: (_, usi) => log(`ahead ${usi}`, { usi }),
            continuation: (_, usi) => log(`continuation ${usi}`, { usi }),
            parents: () => log("parents", []),
            route: () => log("route", { line: LINE, mirrored: false }),
            with_board: () => log("withBoard", []),
            check_step: () => log("check", ++checks % 3 === 0 ? CHECKED : null),
            set_checked: (checked) => void calls.push(`checked ${checked}`),
            preview: () => log("preview", { status: "skipped", values: [1], steps: [] }),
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
        Placed: function Placed() {
            return {
                free: () => void calls.push("placed free"),
                step: () => {
                    steps += 1;
                    const finished = steps >= 3;
                    const found = finished ? [{ sfen: "found" }] : [];
                    const total = finished ? 0 : 3;
                    return log("placed", { done: steps, total, finished, matched: 7, found });
                },
            };
        } as unknown as BookWasm["Placed"],
        cut: async (_book, _request, sink, pause) => {
            await pause(1);
            sink.write(new TextEncoder().encode("cut "));
            sink.write(new TextEncoder().encode("book"));
            return 2;
        },
        estimate_export: () =>
            JSON.stringify({ method: "full", positions: 1, memoryBytes: 64, bytes: 100 }),
        reserve: (bytes) => void calls.push(`reserve ${bytes}`),
        export_book: (_book, method, sink, progress) => {
            progress("read", 0, 1);
            progress("save", 1, 1);
            sink.write(new Uint8Array(5 << 20).fill(7));
            return JSON.stringify({ method, positions: 1, moves: 2 });
        },
        sort_db: notUsed,
        write_added: notUsed,
        read_added: notUsed,
    };
}

function start(
    overrides?: Partial<WasmBook>,
    device = createDevice(),
    { wasmBytes, ...wasm }: Partial<BookWasm> & { wasmBytes?: () => number } = {},
) {
    const calls: string[] = [];
    const workers = createWorkers({
        wasm: { ...createStub(calls, overrides), ...wasm },
        wasmBytes,
        storage: device.storage,
        fetch: async (url) => {
            if (url.endsWith("missing")) return new Response(null, { status: 404 });
            const { body } = new Response("downloaded");
            const packed = url.endsWith(".gz")
                ? body?.pipeThrough(new CompressionStream("gzip"))
                : body;
            const bytes = new Uint8Array(await new Response(packed).arrayBuffer());
            // 通信の区切りが、圧縮の印の間に入る。
            const chunked = new ReadableStream({
                start(controller) {
                    controller.enqueue(bytes.slice(0, 1));
                    controller.enqueue(bytes.slice(1));
                    controller.close();
                },
            });
            return new Response(chunked, { headers: { "Content-Length": String(bytes.length) } });
        },
    });
    const setup = (): SetupStep[] => [["open", { file, index: null, cacheBytes: 0 }]];
    const host = createHost({ createWorker: workers.createWorker, setup });
    return { host, calls, workers, device };
}

const aheadRequest = (moves: string[]) => ({ moves, line: LINE });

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

    it("上に並ぶ手の先を読んでいる間も、次の局面を先に引ける", async () => {
        let above = 0;
        const { host, calls } = start({
            ahead(_, usi) {
                calls.push(`ahead ${usi}`);
                return JSON.stringify(++above < 5 ? null : { usi });
            },
            continuation(_, usi) {
                calls.push(`continuation ${usi}`);
                return JSON.stringify(++above < 8 ? null : { usi });
            },
        });
        const found: AheadMove[] = [];
        const asking = host.request("ahead", aheadRequest(["last"]), {
            onItem: (move) => found.push(move),
        });
        await vi.waitFor(() => expect(above).toBeGreaterThan(0), { interval: 0 });
        await host.request("position", { sfen: "next" });
        expect(found).toEqual([]);
        await asking;
        expect(found).toEqual([{ usi: "last" }]);
        expect(calls.filter((name) => name === "ahead last")).toHaveLength(5);
        const opened = await host.request("continuation", { line: LINE, move: "last" });
        expect(opened).toEqual({ usi: "last" });
        expect(calls.filter((name) => name === "continuation last")).toHaveLength(3);
    });

    it("索引・伝播済みかの判定・似た局面・親探しの順に、後のものほど先になる", async () => {
        const { host, calls } = start();
        const found: SimilarPosition[] = [];
        const order: string[] = [];
        const done = (name: string) => () => void order.push(name);
        await Promise.all([
            host.request("buildIndex", null).then(done("index")),
            host.request("check", null).then(done("check")),
            host
                .request(
                    "similar",
                    { query: { sfen: "s" }, count: 3, maxPlaces: 8 },
                    { onItem: (position) => found.push(position) },
                )
                .then(done("similar")),
            host.request("parents", { sfen: "s" }).then(done("parents")),
        ]);
        expect(order).toEqual(["parents", "similar", "check", "index"]);
        expect(found).toHaveLength(3);
        expect(calls.filter((name) => name === "similar free")).toHaveLength(1);
    });

    it("伝播済みかを調べている間も、引いた局面と親探しに先に答える", async () => {
        let steps = 0;
        const { host } = start({
            check_step() {
                // 続けて進めてよい時間を、1 歩で使い切る。
                const end = performance.now() + 11;
                while (performance.now() < end);
                return JSON.stringify(++steps < 50 ? null : CHECKED);
            },
        });
        const checking = host.request("check", null);
        await vi.waitFor(() => expect(steps).toBeGreaterThan(0));
        await host.request("position", { sfen: "next" });
        await host.request("parents", { sfen: "s" });
        expect(steps).toBeLessThan(50);
        await expect(checking).resolves.toEqual(CHECKED);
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

describe("置いた駒を含む局面", () => {
    it("探し終えてから 1 度に渡し、Wasm の側を片付ける", async () => {
        const { host, calls } = start();
        const progress: BookProgress[] = [];
        const result = await host.request(
            "placed",
            { board: "b" },
            { onProgress: (step) => progress.push(step) },
        );
        expect(result).toEqual({ matched: 7, positions: [{ sfen: "found" }] });
        expect(progress).toEqual([{ done: 1, total: 3 }]);
        expect(calls.filter((name) => name === "placed")).toHaveLength(3);
        expect(calls.filter((name) => name === "placed free")).toHaveLength(1);
    });

    it("途中でやめても、Wasm の側を片付ける", async () => {
        const { host, calls } = start();
        const controller = new AbortController();
        await host
            .request(
                "placed",
                { board: "b" },
                { signal: controller.signal, onProgress: () => controller.abort() },
            )
            .catch(() => undefined);
        await host.request("info", null);
        expect(calls).toContain("placed free");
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
        const found: number[] = [];
        const { positions, file: written } = await host.request(
            "cut",
            { request, through: [], name: "a-cut.db" },
            { onProgress: ({ done }) => found.push(done) },
        );
        expect([positions, found]).toEqual([2, [1]]);
        expect(written.name).toBe("a-cut.db");
        await expect(written.text()).resolves.toBe("cut book");
    });

    it("切り出しがメモリを使いすぎたら止める", async () => {
        const request = {
            line: LINE,
            ply: 0,
            margins: { sente: null, gote: null },
            maxPlies: null,
        };
        const { host, workers } = start({}, createDevice(), { wasmBytes: () => 2 ** 30 });
        const result = host.request("cut", { request, through: [], name: "a-cut.db" });
        await expect(result).rejects.toMatchObject({ code: "tooLarge" });
        expect(workers.started()).toBe(1);
    });

    it("影響する所だけで解けなければ、メモリを確かめ直して全体を解く", async () => {
        const cost = { positions: 1, bytes: 100 };
        const partial = { ...cost, method: "partial", memoryBytes: 64 };
        const export_book: BookWasm["export_book"] = (_book, method, sink, progress) => {
            progress("read", 0, 1);
            if (method === "partial") return "null";
            sink.write(new Uint8Array(3));
            return JSON.stringify({ method, positions: 1, moves: 2 });
        };
        const run = (memoryBytes: number) => {
            const full = { ...cost, method: "full", memoryBytes };
            const { host, calls } = start({}, createDevice(), {
                estimate_export: (_book, all) => JSON.stringify(all ? full : partial),
                export_book,
            });
            const methods: string[] = [];
            const result = host.request(
                "export",
                { steps: [], path: "out" },
                { onProgress: ({ method }) => methods.push(method) },
            );
            return { result, calls, methods };
        };
        const { result, calls, methods } = run(128);
        await expect(result).resolves.toMatchObject({ method: "full" });
        expect(methods).toEqual(["partial", "full"]);
        expect(calls).toEqual(["added []", "values ", "reserve 64", "reserve 128"]);
        await expect(run(2 ** 33).result).rejects.toMatchObject({
            code: "tooLarge",
            needed: { method: "full", memoryBytes: 2 ** 33, storageBytes: 100 },
        });
    });

    it.each(["reserve", "export_book"] as const)(
        "全体を解くためのメモリが足りなければ、全体を解くのに要る量を伝える (%s)",
        async (failing) => {
            const fail = () => {
                throw JSON.stringify({ code: "tooLittleMemory", message: "x" });
            };
            const { host } = start({}, createDevice(), {
                estimate_export: (_book, full) =>
                    JSON.stringify({
                        method: full ? "full" : "partial",
                        positions: 1,
                        memoryBytes: full ? 128 : 64,
                        bytes: 100,
                    }),
                reserve: (bytes) => failing === "reserve" && bytes === 128 && fail(),
                export_book: (_book, method) => (method === "partial" ? "null" : fail()),
            });
            await expect(host.request("export", { steps: [], path: "out" })).rejects.toMatchObject({
                code: "tooLittleMemory",
                needed: { method: "full", memoryBytes: 128, storageBytes: 100 },
            });
        },
    );

    it("メモリを確保してから、端末の中のファイルへ書き出す", async () => {
        const { host, calls, device } = start();
        const phases: string[] = [];
        const result = await host.request(
            "export",
            { steps: [], path: "out" },
            { onProgress: ({ phase }) => phases.push(phase) },
        );
        expect(phases).toEqual(["read", "save"]);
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
