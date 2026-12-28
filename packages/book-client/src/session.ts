import { type BookFailure, toBookFailure } from "./errors";
import { createOutput } from "./output";
import type {
    Checked,
    Input,
    Item,
    Kind,
    Message,
    Output,
    Progress,
    Reply,
    Request,
} from "./protocol";
import type {
    AheadMove,
    BookErrorCode,
    BookProgress,
    PlacedPosition,
    SimilarPosition,
} from "./types";
import { type BookWasm, type ByteSource, WASM_BYTES, type WasmBook, type WasmSearch } from "./wasm";

export interface SessionEnv {
    /** Wasm を使えるようになるまで待つ。 */
    ready: Promise<unknown>;
    /** Wasm が確保しているメモリ。 */
    wasmBytes(): number;
    read(file: Blob, start: number, end: number): ArrayBuffer;
    /** 届いている要求を受け取れるように譲る。 */
    pause(): Promise<void>;
    directory(): Promise<FileSystemDirectoryHandle>;
    freeBytes(): Promise<number>;
    fetch(url: string): Promise<Response>;
}

interface Emit<K extends Kind> {
    item(item: Item<K>): void;
    progress(progress: Progress<K>): void;
}

type Steps<T> = Generator<void, T> | AsyncGenerator<void, T>;
type Handlers = {
    [K in Kind]: (
        input: Input<K>,
        emit: Emit<K>,
    ) => Output<K> | Promise<Output<K>> | Steps<Output<K>>;
};

interface Task {
    id: number;
    kind: Kind;
    rank: number;
    steps?: Steps<unknown>;
    start(): unknown;
}

/** 大きいものから先に進める。中身を替えるものは、後から届いた要求が古い中身を見ないように最優先。 */
const RANKS: Record<Kind, number> = {
    open: 9,
    replaceFile: 9,
    loadIndex: 9,
    added: 9,
    values: 9,
    checked: 9,
    info: 8,
    opening: 8,
    position: 8,
    line: 8,
    writeAdded: 7,
    readAdded: 7,
    parents: 7,
    withBoard: 7,
    route: 7,
    continuation: 7,
    ahead: 6,
    similar: 5,
    placed: 5,
    preview: 4,
    // 足した手の値と書き出しは、これが済むのを待つ。
    check: 4,
    buildIndex: 3,
    cut: 1,
    estimate: 1,
    export: 1,
    copy: 1,
    sort: 1,
};

const STEP_MS = 10;
const PROGRESS_MS = 100;
const COPY_BYTES = 8 << 20;
/**
 * 切り出しを止めるメモリの量。使う量は局面の数より手の数で決まる。
 * 見つけた局面の表が倍に広がると 1 度に 600MB ほど増えるので、最大で 1.5GB ほどになる。
 */
const CUT_BYTES = 900 << 20;

const SHORTAGES = new Set<BookErrorCode>(["tooLarge", "tooLittleMemory", "tooLittleStorage"]);

const isSteps = (value: unknown): value is Steps<unknown> =>
    typeof value === "object" && value !== null && "next" in value;

/** 一歩が `STEP_MS` ほどになるように、読む量を前の一歩から決める。 */
function createPace() {
    let bytes = 1 << 20;
    return <T>(step: (maxBytes: number) => T): T => {
        const started = performance.now();
        const result = step(bytes);
        const scale = STEP_MS / Math.max(performance.now() - started, 0.1);
        bytes = Math.round(
            Math.min(16 << 20, Math.max(64 << 10, bytes * Math.min(2, Math.max(0.25, scale)))),
        );
        return result;
    };
}

function createThrottle<T extends BookProgress & { phase?: string }>(send: (progress: T) => void) {
    let last = Number.NEGATIVE_INFINITY;
    let phase: string | undefined;
    return (progress: T) => {
        const now = performance.now();
        const done = progress.total > 0 && progress.done >= progress.total;
        if (now - last < PROGRESS_MS && progress.phase === phase && !done) return;
        last = now;
        phase = progress.phase;
        send(progress);
    };
}

/** Worker の中身。1 つの定跡を持ち、届いた要求を優先の順に少しずつ進める。 */
export function createSession<Book extends WasmBook>(
    wasm: BookWasm<Book>,
    env: SessionEnv,
    post: (reply: Reply) => void,
) {
    const tasks: Task[] = [];
    let running = false;
    let file: File | undefined;
    let current: Book | undefined;

    const source: ByteSource = {
        size: () => file?.size ?? 0,
        read(offset, target) {
            const end = offset + target.length;
            if (!file || end > file.size) throw { code: "truncated" } satisfies BookFailure;
            const bytes = env.read(file, offset, end);
            if (bytes.byteLength < target.length) throw { code: "gone" } satisfies BookFailure;
            target.set(new Uint8Array(bytes));
        },
    };

    function book() {
        if (!current) throw new Error("No book");
        return current;
    }

    interface Chunk {
        bytes: Uint8Array;
        /** 受け取った量。圧縮して届いたファイルは、展開する前の量。 */
        done: number;
        total: number;
    }

    async function* download(url: string): AsyncGenerator<Chunk> {
        const failed = (): never => {
            throw { code: "network" } satisfies BookFailure;
        };
        const response = await env.fetch(url).catch(failed);
        if (!response.ok || !response.body) return failed();
        // 圧縮して届くときの Content-Length は、展開した後の大きさではない。
        const total = response.headers.has("Content-Encoding")
            ? 0
            : Number(response.headers.get("Content-Length") ?? 0);
        const body = response.body.getReader();
        // 圧縮されているかは先頭の 2 バイトで分かるが、通信の区切りはその間にも入る。
        const head: Uint8Array<ArrayBuffer>[] = [];
        let received = 0;
        while (received < 2) {
            const { done, value } = await body.read().catch(failed);
            if (done) break;
            head.push(value);
            received += value.length;
        }
        const file = new ReadableStream<Uint8Array<ArrayBuffer>>({
            start(controller) {
                for (const chunk of head) controller.enqueue(chunk);
            },
            async pull(controller) {
                const { done, value } = await body.read();
                if (done) return controller.close();
                received += value.length;
                controller.enqueue(value);
            },
            cancel: (reason) => body.cancel(reason),
        });
        const [first, second] = head.flatMap((chunk) => [...chunk.subarray(0, 2)]);
        const gzipped = first === 0x1f && second === 0x8b;
        const reader = (
            gzipped ? file.pipeThrough(new DecompressionStream("gzip")) : file
        ).getReader();
        try {
            for (;;) {
                const { done, value } = await reader.read().catch(failed);
                if (done) return;
                yield { bytes: value, done: received, total };
            }
        } finally {
            await reader.cancel().catch(() => {});
        }
    }

    function* slices(from: File): Generator<Chunk> {
        for (let at = 0; at < from.size; at += COPY_BYTES) {
            const end = Math.min(from.size, at + COPY_BYTES);
            const bytes = new Uint8Array(env.read(from, at, end));
            yield { bytes, done: end, total: from.size };
        }
    }

    /** メモリか空きの足りない失敗に、要った量を添える。始める前の見積もりとは、解く範囲が違うことがある。 */
    function withNeeds(error: unknown, { method, memoryBytes, bytes }: Output<"estimate">) {
        const failure = toBookFailure(error);
        const needed = { method, memoryBytes, storageBytes: bytes };
        return SHORTAGES.has(failure.code) ? { ...failure, needed } : error;
    }

    /** 書き出せる大きさかを確かめ、要るメモリを確保する。`full` なら、必ず全体を解く。 */
    async function reserveExport(full: boolean) {
        const cost: Output<"estimate"> = JSON.parse(wasm.estimate_export(book(), full));
        try {
            if (cost.memoryBytes > WASM_BYTES) throw { code: "tooLarge" } satisfies BookFailure;
            if (cost.bytes > (await env.freeBytes())) {
                throw { code: "tooLittleStorage" } satisfies BookFailure;
            }
            wasm.reserve(cost.memoryBytes);
        } catch (error) {
            throw withNeeds(error, cost);
        }
        return cost;
    }

    /** `null` でないものが返るまで、少しずつ進める。 */
    function* settled<T>(step: () => string): Generator<void, T> {
        for (;;) {
            const found: T | null = JSON.parse(step());
            if (found) return found;
            yield;
        }
    }

    /** 探しものを終わりまで進める。 */
    function* steps<Step>(search: WasmSearch, progress: (progress: BookProgress) => void) {
        const pace = createPace();
        const report = createThrottle(progress);
        try {
            for (;;) {
                const step: Step & BookProgress & { finished: boolean } = JSON.parse(
                    pace((bytes) => search.step(book(), bytes)),
                );
                if (step.total > 0) report({ done: step.done, total: step.total });
                yield step;
                if (step.finished) return;
            }
        } finally {
            search.free();
        }
    }

    const indexPace = createPace();

    const handlers: Handlers = {
        open({ file: opened, index, cacheBytes }) {
            file = opened;
            current?.free();
            current = undefined;
            const created = new wasm.Book(source, cacheBytes);
            current = created;
            if (!index) return null;
            try {
                created.load_index(index);
            } catch (error) {
                // 別の版が作った索引などは断られる。索引の無いまま開き、作り直してもらう。
                if (toBookFailure(error).code === "crashed") throw error;
            }
            return null;
        },
        replaceFile({ file: replaced }) {
            file = replaced;
            current?.set_checked("null");
            return null;
        },
        loadIndex({ index }) {
            book().load_index(index);
            return null;
        },
        checked({ checked }) {
            book().set_checked(JSON.stringify(checked));
            return null;
        },
        added({ steps }) {
            const used = JSON.parse(book().set_added(JSON.stringify(steps)));
            book().set_values("");
            return { used };
        },
        values({ values }) {
            book().set_values(values);
            return null;
        },
        info: () => JSON.parse(book().info()),
        opening: () => JSON.parse(book().opening()),
        position: ({ sfen }) => JSON.parse(book().position(sfen)),
        line: ({ line, extend }) => JSON.parse(book().line(JSON.stringify(line), extend)),
        *ahead({ moves, ...request }, emit) {
            const query = JSON.stringify(request);
            for (const usi of moves) {
                emit.item(yield* settled<AheadMove>(() => book().ahead(query, usi)));
                yield;
            }
            return null;
        },
        continuation({ move, ...request }) {
            const query = JSON.stringify(request);
            return settled<AheadMove>(() => book().continuation(query, move));
        },
        parents: ({ sfen }) => JSON.parse(book().parents(sfen)),
        withBoard: ({ board }) => JSON.parse(book().with_board(board)),
        *similar({ query, count, maxPlaces }, emit) {
            const search = new wasm.Similar(book(), JSON.stringify(query), count, maxPlaces);
            for (const step of steps<{ found: SimilarPosition[] }>(search, emit.progress)) {
                for (const found of step.found) emit.item(found);
                yield;
            }
            return null;
        },
        *placed({ board }, emit) {
            const search = new wasm.Placed(board);
            const all = steps<{ matched: number; found: PlacedPosition[] }>(search, emit.progress);
            let result: Output<"placed"> = { matched: 0, positions: [] };
            for (const { matched, found } of all) {
                result = { matched, positions: found };
                yield;
            }
            return result;
        },
        route: ({ sfen }) => JSON.parse(book().route(sfen)),
        preview({ limit }) {
            const { values, ...result } = JSON.parse(book().preview(limit));
            return {
                ...result,
                values: typeof values === "string" ? values : JSON.stringify(values ?? ""),
            };
        },
        buildIndex() {
            const progress: BookProgress = JSON.parse(
                indexPace((bytes) => book().index_step(bytes)),
            );
            if (progress.done < progress.total) return { ...progress, built: null };
            const index = book().save_index() ?? null;
            return { ...progress, built: { info: JSON.parse(book().info()), index } };
        },
        *check() {
            for (;;) {
                const started = performance.now();
                do {
                    const checked: Checked | null = JSON.parse(book().check_step());
                    if (checked) return checked;
                } while (performance.now() - started < STEP_MS);
                yield;
            }
        },

        async cut({ request, through, name }, emit) {
            const output = await createOutput(env.directory, null, name);
            const report = createThrottle(emit.progress);
            const query = JSON.stringify({ ...request, through });
            const positions = await wasm.cut(book(), query, output, async (found) => {
                if (env.wasmBytes() > CUT_BYTES) throw { code: "tooLarge" } satisfies BookFailure;
                report({ done: found, total: 0 });
                // 読み終えた切れ端は、譲るまでブラウザに溜まり続ける。
                await env.pause();
            });
            return { file: await output.finish(), positions };
        },
        estimate: () => JSON.parse(wasm.estimate_export(book(), false)),
        async export({ steps, path }, emit) {
            const started = performance.now();
            book().set_added(JSON.stringify(steps));
            book().set_values("");
            const cost = await reserveExport(false);
            const output = await createOutput(env.directory, path, path);
            function solve(cost: Output<"estimate">) {
                const { method } = cost;
                const report = createThrottle(emit.progress);
                try {
                    return JSON.parse(
                        wasm.export_book(book(), method, output, (phase, done, total) =>
                            report({ phase, method, done, total }),
                        ),
                    );
                } catch (error) {
                    throw withNeeds(error, cost);
                }
            }
            try {
                const summary = solve(cost) ?? solve(await reserveExport(true));
                const written = await output.finish();
                return {
                    ...summary,
                    file: written,
                    seconds: (performance.now() - started) / 1000,
                };
            } finally {
                await output.close();
            }
        },

        async *copy({ from, path, name }, emit) {
            const output = await createOutput(env.directory, path, name);
            const report = createThrottle(emit.progress);
            try {
                for await (const { bytes, done, total } of typeof from === "string"
                    ? download(from)
                    : slices(from)) {
                    output.write(bytes);
                    report({ done, total });
                    yield;
                }
                return await output.finish();
            } finally {
                await output.close();
            }
        },
        sort({ file: unsorted }) {
            const bytes = new Uint8Array(env.read(unsorted, 0, unsorted.size));
            return new File([new Uint8Array(wasm.sort_db(bytes))], unsorted.name);
        },
        writeAdded: ({ steps }) => new Uint8Array(wasm.write_added(book(), JSON.stringify(steps))),
        readAdded: ({ bytes }) => JSON.parse(wasm.read_added(book(), bytes)),
    };

    function createTask<K extends Kind>(id: number, kind: K, input: Input<K>): Task {
        const emit: Emit<K> = {
            item: (item) => post({ id, type: "item", item }),
            progress: (progress) => post({ id, type: "progress", progress }),
        };
        return { id, kind, rank: RANKS[kind], start: () => handlers[kind](input, emit) };
    }
    const taskOf = ({ id, kind, input }: Request) => createTask(id, kind, input as Input<Kind>);

    function remove(task: Task) {
        const at = tasks.indexOf(task);
        if (at >= 0) tasks.splice(at, 1);
        return at >= 0;
    }

    async function advance(task: Task) {
        try {
            await env.ready;
            if (!task.steps) {
                const started = task.start();
                if (!isSteps(started)) {
                    const output = await started;
                    if (remove(task)) post({ id: task.id, type: "done", output });
                    return;
                }
                task.steps = started;
            }
            const { done, value } = await task.steps.next();
            if (done && remove(task)) post({ id: task.id, type: "done", output: value });
        } catch (error) {
            const failure = toBookFailure(error);
            // Wasm が落ちた後は、取り消された要求でも Worker を作り直してもらう。
            if (remove(task) || failure.code === "crashed") {
                post({ id: task.id, type: "error", failure });
            }
        }
    }

    async function run() {
        running = true;
        for (;;) {
            await env.pause();
            const next = tasks.reduce<Task | undefined>(
                (best, task) => (best && best.rank >= task.rank ? best : task),
                undefined,
            );
            if (!next) break;
            await advance(next);
        }
        running = false;
    }

    function receive(message: Message) {
        if (message.kind === "cancel") {
            const task = tasks.find(({ id }) => id === message.id);
            if (!task) return;
            remove(task);
            void task.steps?.return(undefined);
            return;
        }
        tasks.push(taskOf(message));
        if (!running) void run();
    }

    return { receive };
}
