import {
    type AdditionsParts,
    createAdditions,
    createId,
    NO_ADDITIONS,
    type Overlay,
    stampOf,
} from "./additions";
import { createAbortError, createBookError, isBookError } from "./errors";
import type { Files } from "./files";
import {
    createHost,
    type Host,
    type RequestOptions,
    type SetupStep,
    type WorkerLike,
} from "./host";
import { type Claim, claimLock } from "./locks";
import type { BookInfo, Input, Kind, Output } from "./protocol";
import type { BookStorage } from "./storage";
import type {
    BookLine,
    BookState,
    CutRequest,
    ExportJob,
    ExportProgress,
    ExportResult,
    OpenBook,
} from "./types";

/** 並びの崩れた `.db` を、メモリの中で並べ直して開く大きさの上限。 */
const SORT_BYTES = 64 << 20;
const MAX_CUT_POSITIONS = 2_000_000;
const FRONT_CACHE_BYTES = 32 << 20;
const CACHE_BYTES = 16 << 20;
const DEFAULT_SIMILAR = { count: 3, maxPlaces: 8 };
const PROGRESS_MS = 100;
/** Wasm が指せるメモリの上限。 */
const WASM_BYTES = 4 * 2 ** 30;
/** PC の Chromium で測った、書き出すファイルの大きさあたりの速さ。 */
const EXPORT_BYTES_PER_SECOND = { partial: 28e6, full: 6e6 };

export type RunTool = <K extends Kind>(
    kind: K,
    input: Input<K>,
    options?: RequestOptions<K>,
) => Promise<Output<K>>;

export interface BookParts {
    id: string;
    name: string;
    file: File;
    /** `file` が端末の中のものなら、その名前。 */
    stored: string | null;
    index: Uint8Array | null;
    reopenable: boolean;
    createWorker: () => WorkerLike;
    /** 定跡を開かずに済む仕事を、1 回きりの Worker で行う。 */
    runTool: RunTool;
    storage: BookStorage;
    files: Files;
    locks: LockManager | undefined;
    groupsOf: AdditionsParts["groupsOf"];
    /** 開けた定跡を、端末の一覧に残す。 */
    record(positions: number | null): Promise<void>;
    /** 一覧から消された定跡を、もう一度残す。写したファイルは消されているので含めない。 */
    recordAgain(positions: number | null): Promise<void>;
    /** できた索引を、次に開くときのために残す。 */
    saveIndex(index: Uint8Array): Promise<void>;
    /** 端末の中に書き出したファイルを覚え、`keep` で残せるようにする。 */
    trackExport(file: File, path: string): void;
    /** 端末の中の古いファイルを片付け終わるまで待つ。 */
    swept: Promise<void>;
    /** 閉じ始めた。`closed` は、保存が終わって、ほかのタブに譲り終わったとき。 */
    onClose(closed: Promise<void>): void;
}

export type OpenedBook = OpenBook & {
    groups: ReturnType<typeof createAdditions>["groups"];
    closed: Promise<void>;
};

export const exportLockOf = (id: string) => `ramu-book-export:${id}`;
/** 端末の中のファイルを読んでいる定跡が、1 つでもある間は持たれているロック。 */
export const fileLockOf = (path: string) => `ramu-book-file:${path}`;

const stemOf = (name: string) => name.replace(/\.(db|ybb)$/i, "");

export async function openBook(parts: BookParts, signal?: AbortSignal): Promise<OpenedBook> {
    const { id, name, createWorker, runTool, storage, files, locks } = parts;
    let { file, index, reopenable } = parts;
    /** 並べ直した写しを読んでいるか。 */
    let sorted = false;
    let sorting: Promise<boolean> | undefined;
    let info: BookInfo;
    /** 閉じるまで持ち続けるロック。 */
    const claims: Claim[] = [];
    let state: BookState = {
        positions: null,
        indexing: null,
        propagated: null,
        writable: false,
        additions: NO_ADDITIONS,
        failure: null,
    };
    const listeners = new Set<() => void>();
    const lifetime = new AbortController();
    let finishClosing = () => {};
    const closed = new Promise<void>((resolve) => {
        finishClosing = resolve;
    });

    function update(patch: Partial<BookState>) {
        if (lifetime.signal.aborted) return;
        state = { ...state, ...patch };
        for (const listener of [...listeners]) listener();
    }

    // ---- Worker ----

    const setup = (cacheBytes: number) => (): SetupStep[] => {
        const { steps, values } = additions.overlay();
        const opening: SetupStep[] = [["open", { file, index, cacheBytes }]];
        if (steps.length > 0) opening.push(["added", { steps }], ["values", { values }]);
        return opening;
    };
    const front = createHost({ createWorker, setup: setup(FRONT_CACHE_BYTES) });
    const back = createHost({ createWorker, setup: setup(CACHE_BYTES) });
    const job = createHost({ createWorker, setup: setup(CACHE_BYTES), serial: true });
    // 書き出しは分の単位で続くので、その間の切り出しを待たせないように Worker を分ける。
    const exporter = createHost({ createWorker, setup: setup(CACHE_BYTES), serial: true });
    const hosts = [front, back, job, exporter];

    const tell = (...step: SetupStep) => {
        for (const host of hosts) host.update(...step);
    };

    function sort(): Promise<boolean> {
        sorting ??= (async () => {
            if (file.size > SORT_BYTES) return false;
            file = await runTool("sort", { file }, { signal: lifetime.signal });
            index = null;
            sorted = true;
            for (const host of hosts) host.restart();
            return true;
        })();
        return sorting;
    }

    async function ask<K extends Kind>(
        host: Host,
        kind: K,
        input: Input<K>,
        options?: RequestOptions<K>,
    ): Promise<Output<K>> {
        const before = file;
        try {
            return await host.request(kind, input, options);
        } catch (error) {
            const code = isBookError(error) ? error.code : null;
            if (code === "unsorted") {
                const replaced = await sort().catch(() => false);
                options?.signal?.throwIfAborted();
                lifetime.signal.throwIfAborted();
                // 断られたのが並べ直した写しなら、もう一度試しても変わらない。
                if (replaced && before !== file) return ask(host, kind, input, options);
                update({ failure: code });
            }
            if (code === "gone" || code === "permission") update({ failure: code });
            throw error;
        }
    }

    // ---- 足した手 ----

    const additions = createAdditions({
        fileName: `${stemOf(name)}-added.db`,
        ask: (role, kind, input, options) =>
            ask(role === "front" ? front : back, kind, input, options),
        broadcast({ steps, values }: Overlay, changed) {
            if (changed.steps) tell("added", { steps });
            else tell("values", { values });
        },
        load: () => storage.additions(id),
        async save(row) {
            const save = () => storage.putAdditions({ id, ...row });
            if (await save()) return;
            // 開いている間に一覧から消された。続けて足したのだから、定跡ごと残し直す。
            await parts.recordAgain(state.positions);
            if (!(await save())) throw createBookError("notSaved");
        },
        groupsOf: parts.groupsOf,
        isWritable: () => state.writable && !lifetime.signal.aborted,
        publish: (added) => update({ additions: added }),
    });

    // ---- 開いた後に裏で調べること ----

    async function buildIndex() {
        let shown = 0;
        let crashed = false;
        for (;;) {
            // 索引作りと重なると、局面を引くための読み取りが倍ほど遅くなるので、引いていない間に進める。
            await front.idle();
            try {
                const { built, ...indexing } = await ask(back, "buildIndex", null, {
                    signal: lifetime.signal,
                    retry: false,
                });
                if (built) return built;
                if (performance.now() - shown < PROGRESS_MS) continue;
                shown = performance.now();
                update({ indexing });
            } catch (error) {
                // 落ちると最初から作り直しになる。一歩ごとにやり直しを許すと、同じ所で落ち続けて終わらない。
                if (crashed || !isBookError(error) || error.code !== "crashed") throw error;
                crashed = true;
            }
        }
    }

    async function survey() {
        try {
            if (!info.indexed) {
                update({ indexing: { done: 0, total: file.size } });
                ({ info, index } = await buildIndex());
                if (index) {
                    // 裏の役は、自分で作ったものをもう持っている。
                    for (const host of [front, job, exporter]) host.update("loadIndex", { index });
                    // 並べ直した写しの索引は、元のファイルには合わない。
                    if (!sorted) await parts.saveIndex(index).catch(() => undefined);
                }
                update({ indexing: null, positions: info.positions });
                await storage.patchBook(id, { positions: info.positions }).catch(() => undefined);
            }
            const sampled = await ask(back, "propagated", null, { signal: lifetime.signal });
            update({ propagated: sampled.propagated });
        } catch (error) {
            const failure = isBookError(error) ? error.code : state.failure;
            update({ indexing: null, failure });
        }
    }

    // ---- 端末の中のファイル ----

    /** `signal` か、定跡を閉じたときに中止する。 */
    function linkSignal(signal?: AbortSignal) {
        const controller = new AbortController();
        const sources = signal ? [signal, lifetime.signal] : [lifetime.signal];
        const cancels = sources.map((source) => {
            const abort = () => controller.abort(source.reason);
            if (source.aborted) abort();
            source.addEventListener("abort", abort, { once: true });
            return () => source.removeEventListener("abort", abort);
        });
        return {
            signal: controller.signal,
            unlink: () => {
                for (const cancel of cancels) cancel();
            },
        };
    }

    /** 端末の中のファイルを、閉じるまで消されないようにする。 */
    async function hold(path: string) {
        claims.push(await claimLock(locks, fileLockOf(path), () => undefined, "shared"));
    }

    /** 端末の中に写したものへ、読む先を替える。 */
    function moveTo(copy: File) {
        reopenable = true;
        if (sorted) return;
        file = copy;
        tell("replaceFile", { file });
    }

    async function storeOnce(...[onProgress, signal]: Parameters<OpenBook["store"]>) {
        const stored = (await storage.book(id).catch(() => undefined))?.stored;
        if (stored) {
            await hold(stored);
            const copy = await files.open(stored).catch(() => null);
            if (copy) return moveTo(copy);
        }
        if (!(await files.available())) throw createBookError("noOpfs");
        await parts.swept;
        const from = parts.file;
        if (from.size > (await files.free())) throw createBookError("tooLittleStorage");
        const path = createId();
        const link = linkSignal(signal);
        await hold(path);
        try {
            const copy = await runTool(
                "copy",
                { from, path, name },
                { signal: link.signal, onProgress },
            );
            const kept = await storage.patchBook(id, { stored: path }).catch(() => false);
            if (!kept) throw createBookError("notSaved");
            void files.persist();
            moveTo(copy);
        } catch (error) {
            void files.remove(path);
            throw error;
        } finally {
            link.unlink();
        }
    }

    let storing: Promise<void> = Promise.resolve();
    /** 1 つずつ行う。重なった 2 つめは、先のものが写したファイルを使う。 */
    const store: OpenBook["store"] = (...given) => {
        const run = () => storeOnce(...given);
        storing = storing.then(run, run);
        return storing;
    };

    async function runExport(
        signal: AbortSignal,
        onProgress: (progress: ExportProgress) => void,
        groups: ReturnType<typeof additions.groups>,
    ): Promise<ExportResult> {
        if (!(await files.available())) throw createBookError("noOpfs");
        await parts.swept;
        // 書き出しに使えるメモリを増やす。止めた Worker は、次の要求で起きる。
        // 作りかけの索引は裏の役だけが持つので、できるまでは止めない。
        if (!state.indexing) back.rest();
        job.rest();
        const path = createId();
        // 途中の印は定跡に 1 つなので、重なった書き出しでは、ロックを持つものだけが付け外しする。
        let marked = false;
        function mark() {
            marked = true;
            void storage.markExport(id).catch(() => undefined);
        }
        const running = await claimLock(locks, exportLockOf(id), mark);
        if (running.held) mark();
        try {
            const { file: written, ...summary } = await ask(
                exporter,
                "export",
                { steps: groups.flatMap(({ steps }) => steps), path },
                // 分の単位の計算なので、メモリが足りずに落ちたものを黙ってやり直さない。
                { signal, onProgress, retry: false },
            );
            const result = new File([written], `${stemOf(name)}-merged.${info.format}`);
            parts.trackExport(result, path);
            return { ...summary, file: result, stamp: stampOf(groups) };
        } catch (error) {
            void files.remove(path);
            throw error;
        } finally {
            exporter.rest();
            if (marked) await storage.unmarkExport(id).catch(() => undefined);
            void running.release();
        }
    }

    function startExport(): ExportJob {
        const controller = new AbortController();
        const progressListeners = new Set<(progress: ExportProgress) => void>();
        const link = linkSignal(controller.signal);
        const result = runExport(
            link.signal,
            (progress) => {
                for (const listener of [...progressListeners]) listener(progress);
            },
            additions.groups(),
        ).finally(link.unlink);
        // 画面が結果を待ち始める前に失敗しても、扱われない例外にしない。
        result.catch(() => undefined);
        return {
            result,
            onProgress(listener) {
                progressListeners.add(listener);
                return () => progressListeners.delete(listener);
            },
            cancel: () => controller.abort(createAbortError()),
        };
    }

    // ---- 手を足す権利 ----

    let adding: Claim | null = null;
    let turn: Promise<void> = Promise.resolve();

    async function claimAdding() {
        adding = await claimLock(locks, `ramu-book:${id}`, () => {
            // 先のタブが閉じる前に足した分を読み直してから、足せるようにする。
            void additions.reload().then(() => update({ writable: true }));
        });
        update({ writable: adding.held });
        await additions.reload();
    }

    function setShown(shown: boolean) {
        turn = turn.then(async () => {
            if (lifetime.signal.aborted || shown === (adding !== null)) return;
            if (shown) return claimAdding();
            // 端末に保存できていない手は、このタブにしか無い。
            if (!state.additions.saved) return;
            update({ writable: false });
            await additions.idle();
            const given = adding;
            adding = null;
            await given?.release();
        });
    }

    // ---- 最後に見ていた手順 ----

    let last: { line: BookLine; ply: number } | null = null;
    let remembering: Promise<void> = Promise.resolve();

    /** 続けて手を送る間は、書き終わるたびに最新のものだけを書く。 */
    async function writeLast() {
        while (last) {
            const next = last;
            await storage.patchBook(id, { last: next }).catch(() => undefined);
            if (last === next) last = null;
        }
    }

    const releaseClaims = () =>
        turn.then(() => Promise.all([...claims, adding].map((claim) => claim?.release())));

    function close() {
        if (lifetime.signal.aborted) return;
        lifetime.abort(createAbortError());
        listeners.clear();
        additions.close();
        for (const host of hosts) host.close();
        void Promise.allSettled([additions.idle(), remembering, storing])
            .then(releaseClaims)
            .then(finishClosing);
        parts.onClose(closed);
    }

    try {
        const abort = () => close();
        signal?.addEventListener("abort", abort, { once: true });
        try {
            if (parts.stored) await hold(parts.stored);
            info = await ask(front, "info", null, { signal });
            update({ positions: info.positions });
            await parts.record(info.positions).catch(() => undefined);
            await claimAdding();
            signal?.throwIfAborted();
        } finally {
            signal?.removeEventListener("abort", abort);
        }
    } catch (error) {
        close();
        await releaseClaims();
        throw error;
    }
    void survey();

    // ---- 定跡の全体を使う仕事 ----

    /** 使ったメモリを返すために、終わるたびに Worker を休ませる。 */
    const work = <K extends Kind>(kind: K, input: Input<K>, options: RequestOptions<K>) =>
        ask(job, kind, input, options).finally(job.rest);

    async function cut(request: CutRequest, name: string | null, signal?: AbortSignal) {
        // 値の決まっていない手があるうちに切り出すと、最善の選び方も書く値も違ってしまう。
        const stopped = new Promise<void>((resolve) => {
            signal?.addEventListener("abort", () => resolve(), { once: true });
        });
        await Promise.race([additions.settle(), stopped]);
        const input = { request, name, maxPositions: MAX_CUT_POSITIONS };
        // 分の単位になる計算なので、メモリが足りずに落ちたものを黙ってやり直さない。
        return work("cut", input, { signal, retry: false });
    }

    return {
        id,
        name,
        format: info.format,
        bytes: parts.file.size,
        get reopenable() {
            return reopenable;
        },
        getState: () => state,
        subscribe(listener) {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },

        opening: () => ask(front, "opening", null),
        position: (sfen, signal) => ask(front, "position", { sfen }, { signal }),
        line: (line, { extend = 0, signal } = {}) =>
            ask(front, "line", { line, extend }, { signal }),
        ahead: async (request, onMove, signal) => {
            await ask(front, "ahead", request, { signal, onItem: onMove });
        },
        parents: (sfen, signal) => ask(back, "parents", { sfen }, { signal }),
        similar: async (query, onFound, { signal, onProgress, ...options } = {}) => {
            const input = { query, ...DEFAULT_SIMILAR, ...options };
            await ask(back, "similar", input, { signal, onProgress, onItem: onFound });
        },
        withBoard: (board, signal) => ask(back, "withBoard", { board }, { signal }),

        additions: additions.api,

        cutSize: async (request, signal) => (await cut(request, null, signal)).size,
        async cut(request, signal) {
            const { file: written } = await cut(
                request,
                `${stemOf(name)}-cut.${info.format}`,
                signal,
            );
            if (!written) throw createBookError("crashed");
            return written;
        },

        async estimateExport(signal) {
            const available = await files.available();
            const cost = await work("estimate", null, { signal });
            const roomy = cost.bytes <= (await files.free());
            const { method, positions, memoryBytes } = cost;
            return {
                method,
                positions,
                memoryBytes,
                storageBytes: cost.bytes,
                seconds: cost.bytes / EXPORT_BYTES_PER_SECOND[method],
                blocked: !available
                    ? "noOpfs"
                    : memoryBytes > WASM_BYTES
                      ? "tooLarge"
                      : roomy
                        ? null
                        : "tooLittleStorage",
            };
        },
        startExport,

        remember(line, ply) {
            const idle = last === null;
            last = { line, ply };
            if (idle) remembering = writeLast();
        },
        store,
        setShown,
        close,

        groups: additions.groups,
        closed,
    };
}
