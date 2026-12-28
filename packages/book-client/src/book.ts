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
import { revisionOf } from "./fingerprint";
import {
    createHost,
    type Host,
    type RequestOptions,
    type SetupStep,
    type WorkerLike,
} from "./host";
import { type Claim, claimLock, runInTurn } from "./locks";
import type { BookInfo, Checked, Input, Kind, Output } from "./protocol";
import type { BookRow, BookStorage } from "./storage";
import type {
    BookState,
    ExportJob,
    ExportProgress,
    ExportResult,
    OpenBook,
    SeenPlace,
} from "./types";
import { WASM_BYTES } from "./wasm";

/** 並びの崩れた `.db` を、メモリの中で並べ直して開く大きさの上限。 */
const SORT_BYTES = 64 << 20;
const FRONT_CACHE_BYTES = 32 << 20;
const CACHE_BYTES = 16 << 20;
const DEFAULT_SIMILAR = { count: 3, maxPlaces: 8 };
const PROGRESS_MS = 100;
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
    /** `file` の中身の印。 */
    revision: string;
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
    /** 開けた定跡を端末の一覧に残し、次も選び直さずに開けるかを返す。 */
    record(positions: number | null): Promise<boolean>;
    /** 一覧から消された定跡を、もう一度残す。写したファイルは消されているので含めない。 */
    recordAgain(positions: number | null): Promise<void>;
    /** できた索引を、次に開くときのために残す。 */
    saveIndex(index: Uint8Array): Promise<void>;
    /** 端末の中に書き出したファイルを覚え、`keep` で残せるようにする。`settle` は、行き先が決まったら呼ぶ。 */
    trackExport(file: File, path: string, settle: () => Promise<void>): void;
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
const storeLockOf = (revision: string) => `ramu-book-store:${revision}`;

const stemOf = (name: string) => name.replace(/\.(db|ybb)$/i, "");

export async function openBook(parts: BookParts, signal?: AbortSignal): Promise<OpenedBook> {
    const { id, name, revision, createWorker, runTool, storage, files, locks } = parts;
    let { file, index, reopenable } = parts;
    /** 並べ直した写しを読んでいるか。 */
    let sorted = false;
    let sorting: Promise<boolean> | undefined;
    let info: BookInfo;
    /** 今の `file` を調べた結果。大きな定跡では秒の単位になるので、全部の Worker で使い回す。 */
    let checked: Checked | null = null;
    /** 端末の中のファイルを読むか書く間、持ち続けるロック。 */
    const fileClaims: Claim[] = [];
    let state: BookState = {
        positions: null,
        indexing: null,
        propagated: null,
        unscored: null,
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
        if (checked) opening.push(["checked", { checked }]);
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
            checked = null;
            sorted = true;
            for (const host of hosts) host.restart();
            // 並べ直す前に「定跡に無い」と答えた局面を、引き直してもらう。
            update({ additions: { ...state.additions } });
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

    /** 評価値が伝播済みかの判定が済むまで待つ。まだなら `host` で調べる。 */
    async function check(host: Host, signal?: AbortSignal) {
        while (!checked) {
            const from = file;
            const found = await ask(host, "check", null, { signal });
            // 調べている間に読む先が替わったら、前のファイルの結果かもしれない。
            if (from !== file) continue;
            checked = found;
            tell("checked", { checked });
            update({ propagated: found.propagated, unscored: found.unscored > 0 });
        }
    }

    // ---- 足した手 ----

    const additions = createAdditions({
        fileName: `${stemOf(name)}-added.db`,
        async ask(role, kind, input, options) {
            const host = role === "front" ? front : back;
            if (kind === "preview") await check(host, options?.signal);
            return ask(host, kind, input, options);
        },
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
                const { positions } = info;
                await storage.patchBook(id, { positions }, isCurrent).catch(() => undefined);
            }
            await check(back, lifetime.signal);
        } catch (error) {
            const failure = isBookError(error) ? error.code : state.failure;
            update({ indexing: null, failure });
        }
    }

    // ---- 端末の中のファイル ----

    /** `signal` か、定跡を閉じたときに中止する。 */
    function linkSignal(signal: AbortSignal) {
        const controller = new AbortController();
        const cancels = [signal, lifetime.signal].map((source) => {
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
        fileClaims.push(await claimLock(locks, fileLockOf(path), () => undefined, "shared"));
    }

    /** 端末の中に写したものへ、読む先を替える。 */
    function moveTo(copy: File) {
        reopenable = true;
        if (sorted) return;
        file = copy;
        checked = null;
        tell("replaceFile", { file });
    }

    /** 今の記録が、開いている中身のものか。同じ定跡の別の版を後から開くと、違うものになる。 */
    const isCurrent = (row: BookRow) => revisionOf(row) === revision;

    async function currentRow() {
        const row = await storage.book(id).catch(() => undefined);
        if (row && !isCurrent(row)) throw createBookError("replaced");
        return row;
    }

    async function storeOnce(...[onProgress, signal]: Parameters<OpenBook["store"]>) {
        const stored = (await currentRow())?.stored;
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
        await hold(path);
        try {
            const copy = await runTool("copy", { from, path, name }, { signal, onProgress });
            const kept = await storage
                .patchBook(id, { stored: path }, isCurrent)
                .catch(() => false);
            if (!kept) {
                await currentRow();
                throw createBookError("notSaved");
            }
            void files.persist();
            moveTo(copy);
        } catch (error) {
            void files.remove(path);
            throw error;
        }
    }

    let storing: Promise<void> = Promise.resolve();
    /** 開き直したものやほかのタブも含めて、1 つずつ行う。重なった 2 つめは、先のものが写したファイルを使う。 */
    const store: OpenBook["store"] = async (onProgress, signal) => {
        lifetime.signal.throwIfAborted();
        const work = () => storeOnce(onProgress, signal);
        const run = () => runInTurn(locks, storeLockOf(revision), work, signal);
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
        let settled: Promise<void> | undefined;
        function mark() {
            if (settled) return;
            marked = true;
            void storage.markExport(id).catch(() => undefined);
        }
        const running = await claimLock(locks, exportLockOf(id), mark);
        if (running.held) mark();
        async function unmark() {
            if (marked) await storage.unmarkExport(id).catch(() => undefined);
            await running.release();
        }
        /** 印を外すのは 1 度だけ。2 度目は、次の書き出しの印を外してしまう。 */
        const settle = () => {
            settled ??= unmark();
            return settled;
        };
        try {
            await check(exporter, signal);
            const { file: written, ...summary } = await ask(
                exporter,
                "export",
                { steps: groups.flatMap(({ steps }) => steps), path },
                // 分の単位の計算なので、メモリが足りずに落ちたものを黙ってやり直さない。
                { signal, onProgress, retry: false },
            );
            const result = new File([written], `${stemOf(name)}-merged.${info.format}`);
            parts.trackExport(result, path, settle);
            return { ...summary, file: result, stamp: stampOf(groups) };
        } catch (error) {
            void files.remove(path);
            await settle();
            throw error;
        } finally {
            exporter.rest();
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
            await additions.idle();
            // 端末に保存できていない手は、このタブにしか無い。
            if (!state.additions.saved) return;
            update({ writable: false });
            const given = adding;
            adding = null;
            await given?.release();
        });
    }

    /** 見るだけの間は、ほかのタブで足した手が届かないので、変わっていれば読み直す。 */
    async function catchUp() {
        const row = await storage.additions(id).catch(() => null);
        if (row === null || state.writable) return;
        if (stampOf(row?.groups ?? []) !== stampOf(additions.groups())) await additions.reload();
    }

    // ---- 最後に見ていた手順 ----

    let last: SeenPlace | null = null;
    let remembering: Promise<void> = Promise.resolve();

    /** 続けて手を送る間は、書き終わるたびに最新のものだけを書く。 */
    async function writeLast() {
        while (last) {
            const next = last;
            await storage.rememberPlace(id, next).catch(() => undefined);
            if (last === next) last = null;
        }
    }

    const releaseAdding = () => turn.then(() => adding?.release());
    const releaseFiles = () => Promise.all(fileClaims.map((claim) => claim.release()));

    function close() {
        if (lifetime.signal.aborted) return;
        lifetime.abort(createAbortError());
        listeners.clear();
        additions.close();
        for (const host of hosts) host.close();
        void Promise.allSettled([additions.idle(), remembering])
            .then(releaseAdding)
            .then(finishClosing);
        // 写している途中なら続ける。大きな定跡では分の単位になるので、閉じ終わるのを待たせない。
        void storing.then(releaseFiles, releaseFiles);
        parts.onClose(closed);
    }

    try {
        const abort = () => close();
        signal?.addEventListener("abort", abort, { once: true });
        try {
            if (parts.stored) await hold(parts.stored);
            info = await ask(front, "info", null, { signal });
            update({ positions: info.positions });
            reopenable = await parts.record(info.positions).catch(() => reopenable);
            await claimAdding();
            signal?.throwIfAborted();
        } finally {
            signal?.removeEventListener("abort", abort);
        }
    } catch (error) {
        close();
        await Promise.all([releaseAdding(), releaseFiles()]);
        throw error;
    }
    void survey();

    // ---- 定跡の全体を使う仕事 ----

    /** `job` に頼んだ仕事が終わったら、使ったメモリを返すために Worker を休ませる。 */
    const rested = <T>(work: Promise<T>) => work.finally(job.rest);

    const cut: OpenBook["cut"] = async (request, { signal, onProgress } = {}) => {
        // 値の決まっていない手があるうちに切り出すと、最善の選び方も書く値も違ってしまう。
        const stopped = new Promise<void>((resolve) => {
            signal?.addEventListener("abort", () => resolve(), { once: true });
        });
        await Promise.race([additions.api.settle(), stopped]);
        // 値を替えただけの手は、先をたどらなくても、書く値に入っている。
        const added = state.additions.groups.flatMap(({ line, used, status }) =>
            line && used.some((is, i) => is && !status?.[i]?.before) ? [line] : [],
        );
        // 書き出した定跡では、どれが足した手か分からない。見ている手順だけは、手数の上限の中なら、1 位との差が条件に合わなくても残す。
        const through = [request.line, ...added];
        const input = { request, through, name: `${stemOf(name)}-cut.${info.format}` };
        return rested(
            ask(job, "cut", input, {
                signal,
                onProgress: ({ done }) => onProgress?.(done),
                // 分の単位になる計算なので、メモリが足りずに落ちたものを黙ってやり直さない。
                retry: false,
            }),
        );
    };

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
        continuation: (request, signal) => ask(front, "continuation", request, { signal }),
        parents: (sfen, signal) => ask(back, "parents", { sfen }, { signal }),
        similar: async (query, onFound, { signal, onProgress, ...options } = {}) => {
            const input = { query, ...DEFAULT_SIMILAR, ...options };
            await ask(back, "similar", input, { signal, onProgress, onItem: onFound });
        },
        placed: (board, options) => ask(back, "placed", { board }, options),
        route: (sfen, signal) => ask(back, "route", { sfen }, { signal }),
        withBoard: (board, signal) => ask(back, "withBoard", { board }, { signal }),

        additions: additions.api,

        cut,

        async estimateExport(signal) {
            await catchUp();
            const available = await files.available();
            const cost = await rested(
                check(job, signal).then(() => ask(job, "estimate", null, { signal })),
            );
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

        remember(place) {
            const idle = last === null;
            last = place;
            if (idle) remembering = writeLast();
        },
        store,
        setShown,
        close,

        groups: additions.groups,
        closed,
    };
}
