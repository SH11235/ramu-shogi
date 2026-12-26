import type { WorkerLike } from "./host";
import { createSession } from "./session";
import type { BookWasm, WasmBook } from "./wasm";

const domError = (name: string) => new DOMException(name, name);

/** 端末の中 (OPFS) の代わり。`books/` の 1 段だけを持つ。 */
export function createDevice({ quota = Number.POSITIVE_INFINITY, opfs = true } = {}) {
    const files = new Map<string, Uint8Array<ArrayBuffer>>();
    /** `writing` が済むまで、ファイルを書き始めるのを待たせる。 */
    const gate: { writing?: Promise<unknown> } = {};
    const used = () => [...files.values()].reduce((sum, bytes) => sum + bytes.length, 0);

    function fileHandle(name: string) {
        return {
            kind: "file",
            name,
            getFile: async () => {
                const bytes = files.get(name);
                if (!bytes) throw domError("NotFoundError");
                return new File([bytes], name);
            },
            createSyncAccessHandle: async () => {
                await gate.writing;
                return {
                    truncate: (size: number) =>
                        files.set(name, (files.get(name) ?? empty()).slice(0, size)),
                    write(bytes: Uint8Array, { at }: { at: number }) {
                        if (used() + bytes.length > quota) throw domError("QuotaExceededError");
                        const grown = new Uint8Array(
                            Math.max(files.get(name)?.length ?? 0, at + bytes.length),
                        );
                        grown.set(files.get(name) ?? empty());
                        grown.set(bytes, at);
                        files.set(name, grown);
                        return bytes.length;
                    },
                    flush() {},
                    close() {},
                };
            },
        };
    }
    const empty = () => new Uint8Array(0);
    const books = {
        async getFileHandle(name: string, { create = false } = {}) {
            if (!files.has(name) && !create) throw domError("NotFoundError");
            if (!files.has(name)) files.set(name, empty());
            return fileHandle(name);
        },
        async removeEntry(name: string) {
            if (!files.delete(name)) throw domError("NotFoundError");
        },
        async *keys() {
            yield* [...files.keys()];
        },
    };
    const root = { getDirectoryHandle: async () => books };
    const storage = {
        ...(opfs && {
            getDirectory: async () => root as unknown as FileSystemDirectoryHandle,
        }),
        estimate: async () => ({ quota, usage: used() }),
        persist: async () => true,
    };
    return { files, storage, gate };
}

/** Web Locks の代わり。同じものを渡した相手が、同じブラウザの別のタブになる。 */
export function createLocks(): LockManager {
    type Mode = NonNullable<LockOptions["mode"]>;
    interface Waiting {
        name: string;
        mode: Mode;
        grant(): void;
    }
    const held = new Set<{ name: string; mode: Mode }>();
    const queue: Waiting[] = [];
    const free = (name: string, mode: Mode) =>
        ![...held].some(
            (lock) => lock.name === name && (mode === "exclusive" || lock.mode === "exclusive"),
        );
    function pump() {
        const next = queue.findIndex(({ name, mode }) => free(name, mode));
        if (next < 0) return;
        const [waiting] = queue.splice(next, 1);
        waiting?.grant();
        pump();
    }
    async function hold(name: string, mode: Mode, callback: LockGrantedCallback<unknown>) {
        const lock = { name, mode };
        held.add(lock);
        try {
            return await callback(lock);
        } finally {
            held.delete(lock);
            pump();
        }
    }
    const request = (
        name: string,
        options: LockOptions | LockGrantedCallback<unknown>,
        given?: LockGrantedCallback<unknown>,
    ) => {
        const callback = given ?? (options as LockGrantedCallback<unknown>);
        const { mode = "exclusive", ifAvailable, signal } = given ? (options as LockOptions) : {};
        if (free(name, mode)) return hold(name, mode, callback);
        if (ifAvailable) return Promise.resolve(callback(null));
        return new Promise((resolve, reject) => {
            const waiting = { name, mode, grant: () => resolve(hold(name, mode, callback)) };
            queue.push(waiting);
            signal?.addEventListener("abort", () => {
                const at = queue.indexOf(waiting);
                if (at < 0) return;
                queue.splice(at, 1);
                reject(signal.reason);
            });
        });
    };
    return {
        request: request as LockManager["request"],
        query: async () => ({
            held: [...held],
            pending: queue.map(({ name, mode }) => ({ name, mode })),
        }),
    };
}

/** `File` を番号に置き換える。Node では、写したものを同期で読めないため。 */
function createFilePost() {
    const contents = new Map<File, Uint8Array>();
    const files: File[] = [];
    const map = (value: unknown, replace: (value: object) => unknown): unknown => {
        if (typeof value !== "object" || value === null || ArrayBuffer.isView(value)) return value;
        const replaced = replace(value);
        if (replaced !== undefined) return replaced;
        if (Array.isArray(value)) return value.map((item) => map(item, replace));
        return Object.fromEntries(
            Object.entries(value).map(([key, item]) => [key, map(item, replace)]),
        );
    };
    return {
        contents,
        async pack(message: unknown) {
            const found: File[] = [];
            const packed = map(message, (value) => {
                if (!(value instanceof File)) return undefined;
                found.push(value);
                return { $file: files.push(value) - 1 };
            });
            for (const file of found) {
                if (contents.has(file)) continue;
                contents.set(file, new Uint8Array(await file.arrayBuffer()));
            }
            return packed;
        },
        unpack: (message: unknown) =>
            map(message, (value) => ("$file" in value ? files[Number(value.$file)] : undefined)),
    };
}

export interface FakeWorkers {
    createWorker: () => WorkerLike;
    /** 起こした数と、いま起きている数。 */
    started: () => number;
    alive: () => number;
    /** 動かされた・書き換えられたファイル。 */
    gone: Set<File>;
}

/** Worker の代わりに、同じスレッドの `MessageChannel` の上で中身を動かす。 */
export function createWorkers<Book extends WasmBook>({
    wasm,
    storage = createDevice().storage,
    fetch = async () => new Response(null, { status: 404 }),
    wasmBytes = () => 0,
}: {
    wasm: BookWasm<Book>;
    storage?: ReturnType<typeof createDevice>["storage"];
    fetch?: (url: string) => Promise<Response>;
    wasmBytes?: () => number;
}): FakeWorkers {
    const post = createFilePost();
    const gone = new Set<File>();
    const alive = new Set<WorkerLike>();
    let started = 0;

    function createWorker(): WorkerLike {
        started += 1;
        const { port1, port2 } = new MessageChannel();
        let sending: Promise<unknown> = Promise.resolve();
        let replying: Promise<unknown> = Promise.resolve();
        const worker: WorkerLike = {
            onmessage: null,
            onerror: null,
            onmessageerror: null,
            postMessage(message: unknown) {
                sending = sending.then(async () => {
                    const packed = await post.pack(message);
                    if (alive.has(worker)) port1.postMessage(packed);
                });
            },
            terminate() {
                alive.delete(worker);
                port1.close();
                port2.close();
            },
        };
        alive.add(worker);
        const session = createSession(
            wasm,
            {
                ready: Promise.resolve(),
                wasmBytes,
                read(file, start, end) {
                    if (gone.has(file as File)) throw domError("NotReadableError");
                    const bytes = post.contents.get(file as File);
                    if (!bytes) throw new Error("Unknown file");
                    return bytes.slice(start, end).buffer as ArrayBuffer;
                },
                pause: () => new Promise((resolve) => setTimeout(resolve)),
                directory: async () => {
                    if (!storage.getDirectory) throw domError("SecurityError");
                    return storage.getDirectory();
                },
                freeBytes: async () => {
                    const { quota, usage } = await storage.estimate();
                    return quota - usage;
                },
                fetch,
            },
            (reply) => {
                replying = replying.then(async () => {
                    const packed = await post.pack(reply);
                    if (alive.has(worker)) port2.postMessage(packed);
                });
            },
        );
        port2.onmessage = ({ data }) => session.receive(post.unpack(data) as never);
        port1.onmessage = ({ data }) =>
            worker.onmessage?.call(
                worker as Worker,
                new MessageEvent("message", { data: post.unpack(data) }),
            );
        return worker;
    }
    return { createWorker, started: () => started, alive: () => alive.size, gone };
}
