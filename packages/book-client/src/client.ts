import { countMoves, createId, stampOf } from "./additions";
import { exportLockOf, fileLockOf, type OpenedBook, openBook, type RunTool } from "./book";
import { createBookError, isBookError, rethrow } from "./errors";
import { createFiles, type DeviceStorage } from "./files";
import { fingerprintOf, revisionOf } from "./fingerprint";
import { createHost, type WorkerLike } from "./host";
import { runInTurn, runWhenFree } from "./locks";
import { type BookRow, createStorage } from "./storage";
import type { AddedGroup, BookClient, BookSource, ExportResult, RecentBook } from "./types";

export interface BookEnv {
    createWorker: () => WorkerLike;
    locks: LockManager | undefined;
    storage: Partial<DeviceStorage> | undefined;
}

type OpenOptions = NonNullable<Parameters<BookClient["open"]>[1]>;

/** DOM の型の定義は、許可の口を持たない。 */
type PermittedHandle = FileSystemFileHandle &
    Partial<
        Record<
            "queryPermission" | "requestPermission",
            (descriptor: { mode: "read" }) => Promise<PermissionState>
        >
    >;

interface Located {
    file: File;
    name: string;
    modifiedAt: BookRow["modifiedAt"];
    handle: FileSystemFileHandle | null;
    /** 端末の中のファイルを読んでいるときの名前。 */
    stored: string | null;
    /** `stored` は、いま取得して置いたもの。 */
    downloaded?: true;
    /** 記録にはあるが、読めなかった写しの名前。 */
    missing?: string | null;
    url: string | null;
}

/** 端末の中に書き出したファイル。 */
interface Exported {
    path: string;
    /** 残すときの定跡の印。 */
    id: string;
    /** 行き先が決まった。書き出しの途中の印を外す。 */
    settle(): Promise<void>;
    /** 残す仕事。続いている間と、残し終えた後は、捨てる要求でファイルを消さない。 */
    keeping?: Promise<RecentBook>;
}

const SAMPLE_ID = "sample";
/** 端末の中のファイルを使っているタブが、1 つでもある間は持たれているロック。 */
const FILES_LOCK = "ramu-book-files";
const openLockOf = (fingerprint: string) => `ramu-book-open:${fingerprint}`;
const READ = { mode: "read" } as const;

const browserEnv = (): BookEnv => ({
    createWorker: () => new Worker(new URL("./worker.ts", import.meta.url), { type: "module" }),
    locks: globalThis.navigator?.locks,
    storage: globalThis.navigator?.storage,
});

/** 端末に写したファイルの名前と、足した手のまとまりと、見ていた所の印。 */
function seenStamp({ stored, last, earlier = [] }: BookRow, groups: AddedGroup[]) {
    const places = [last, ...earlier].flatMap((at) => (at?.id ? `${at.id}@${at.seenAt}` : []));
    return [stored ?? "", stampOf(groups), ...places.sort()].join(" ");
}
const storedIn = ({ stamp }: Pick<RecentBook, "stamp">) => stamp.split(" ", 1)[0] || null;

const summaryOf = (row: BookRow, groups: AddedGroup[]) => ({
    id: row.id,
    name: row.name,
    bytes: row.bytes,
    positions: row.positions,
    openedAt: row.openedAt,
    last: row.last,
    earlier: row.earlier ?? [],
    stored: row.stored !== null,
    addedMoves: countMoves(groups),
    stamp: seenStamp(row, groups),
});

const isReopenable = ({ stored, handle, url }: BookRow) => Boolean(stored || handle || url);

function nameOf(url: string) {
    const path = new URL(url).pathname;
    return decodeURIComponent(path.slice(path.lastIndexOf("/") + 1));
}

async function readHandle(handle: PermittedHandle): Promise<File> {
    try {
        const granted =
            !handle.requestPermission || (await handle.requestPermission(READ)) === "granted";
        if (!granted) throw createBookError("permission");
        return await handle.getFile();
    } catch (error) {
        return rethrow(error);
    }
}

async function accessOf({ stored, url, handle }: BookRow): Promise<RecentBook["access"]> {
    if (stored || url) return "ready";
    if (!handle) return "choose";
    const permitted: PermittedHandle = handle;
    const permission = await permitted.queryPermission?.(READ).catch(() => "denied");
    if (permission === "granted") return "ready";
    return permission === "prompt" ? "ask" : "choose";
}

export function createBookClient(env: Partial<BookEnv> = {}): BookClient {
    const { createWorker, locks, storage: device } = { ...browserEnv(), ...env };
    const storage = createStorage();
    const files = createFiles(device);
    const opened = new Map<string, Set<OpenedBook>>();
    /** 閉じた定跡の後始末。足した手と最後に見ていた手順を書き終え、足す権利を手放すまで。 */
    const closing = new Set<Promise<void>>();
    const exported = new WeakMap<File, Exported>();
    /** 端末の中に置けないときの見本。 */
    let sample: { url: string; file: File } | undefined;

    /** どの定跡のものでもないファイルを消す。ほかのタブが書いている途中かもしれない間は消さない。 */
    async function sweep() {
        if (!locks) return;
        await locks.request(FILES_LOCK, { ifAvailable: true }, async (lock) => {
            if (!lock) return;
            const rows = await storage.books();
            await files.sweep(new Set(rows.flatMap(({ stored }) => stored ?? [])));
        });
    }

    /** 片付けた後は、このタブが使っていることを、閉じるまで示し続ける。 */
    const swept = (async () => {
        await sweep().catch(() => undefined);
        if (!locks) return;
        await new Promise<void>((resolve) => {
            const using = locks.request(FILES_LOCK, { mode: "shared" }, () => {
                resolve();
                return new Promise(() => {});
            });
            using.catch(() => resolve());
        });
    })();

    /** 端末の中のファイルを、読んでいるタブが無くなってから消す。それまでに閉じれば、次の片付けが消す。 */
    const discard = (path: string) =>
        runWhenFree(locks, fileLockOf(path), () => files.remove(path));

    const runTool: RunTool = async (kind, input, options) => {
        const host = createHost({ createWorker, serial: true });
        try {
            return await host.request(kind, input, options);
        } finally {
            host.close();
        }
    };

    async function locateSample(url: string, options: OpenOptions): Promise<Located> {
        const row = await storage.book(SAMPLE_ID).catch(() => undefined);
        const found = { name: nameOf(url), modifiedAt: null, handle: null, url };
        if (row?.url === url && row.stored) {
            const file = await files.open(row.stored);
            if (file?.size === row.bytes) return { ...found, file, stored: row.stored };
        }
        const inMemory = { stored: null, missing: row?.stored };
        if (sample?.url === url) return { ...found, ...inMemory, file: sample.file };
        await swept;
        const copy = (path: string | null) =>
            runTool("copy", { from: url, path, name: found.name }, options);
        if (await files.available()) {
            const path = createId();
            try {
                return { ...found, file: await copy(path), stored: path, downloaded: true };
            } catch (error) {
                void files.remove(path);
                // 空きが足りなくても、メモリには載る大きさなので開ける。
                if (!isBookError(error) || error.code !== "tooLittleStorage") throw error;
            }
        }
        const file = await copy(null);
        sample = { url, file };
        return { ...found, ...inMemory, file };
    }

    const locatePicked = (file: File, handle: FileSystemFileHandle | null): Located => ({
        file,
        name: file.name,
        modifiedAt: file.lastModified,
        handle,
        stored: null,
        url: null,
    });

    async function locateRecent(id: string, options: OpenOptions): Promise<Located> {
        const row = await storage.book(id).catch(() => undefined);
        if (!row) throw createBookError("gone");
        const { name, modifiedAt, handle, stored, url } = row;
        const file = stored ? await files.open(stored) : null;
        if (file) return { file, name, modifiedAt, handle, stored, url };
        if (url) return locateSample(url, options);
        if (!handle) throw createBookError("permission");
        return { ...locatePicked(await readHandle(handle), handle), missing: stored };
    }

    async function locate(source: BookSource, options: OpenOptions): Promise<Located> {
        if (source.kind === "sample") {
            const { href } = new URL(source.url, globalThis.location?.href);
            return locateSample(href, options);
        }
        if (source.kind === "recent" && !source.file) return locateRecent(source.id, options);
        if (!source.file) throw createBookError("gone");
        return locatePicked(source.file, source.handle ?? null);
    }

    /**
     * 同じ定跡を前に開いていれば、その記録。
     * 大きな定跡では、数手の値だけを替えて書き出したものも同じ指紋になるので、更新時刻か名前も合わせる。
     */
    async function known(
        source: BookSource,
        { url, name }: Located,
        fingerprint: string,
        revision: string,
    ) {
        if (url) return storage.book(SAMPLE_ID);
        const rows = (await storage.booksWith(fingerprint)).filter(({ id }) => id !== SAMPLE_ID);
        const asked = source.kind === "recent" ? source.id : null;
        return (
            rows.find(({ id }) => id === asked) ??
            rows.find((row) => revisionOf(row) === revision) ??
            // 端末の中にしか無い定跡を、名前だけで選んだファイルと入れ替えない。
            rows.find((row) => row.modifiedAt !== null && row.name === name)
        );
    }

    async function groupsOf(id: string) {
        await Promise.all(closing);
        const writer = [...(opened.get(id) ?? [])].find((book) => book.getState().writable);
        return writer?.groups() ?? (await storage.additions(id).catch(rethrow))?.groups ?? [];
    }

    async function openLocated(
        source: BookSource,
        located: Located,
        fingerprint: string,
        signal: AbortSignal | undefined,
    ): Promise<OpenedBook> {
        const { file, name, modifiedAt, url } = located;
        const bytes = file.size;
        const revision = revisionOf({ bytes, fingerprint, modifiedAt });
        const before = await known(source, located, fingerprint, revision).catch(() => undefined);
        const id = url ? SAMPLE_ID : (before?.id ?? createId());
        const same = before !== undefined && revisionOf(before) === revision;
        const index = same ? await storage.index(id, revision).catch(() => null) : null;
        const picked = source.kind !== "sample" && source.file !== undefined;

        /** 今の行に、開いた中身を重ねる。前と違う中身なら、足した手と見ていた手順だけを引き継ぐ。 */
        function rowFrom(now: BookRow | undefined, positions: number | null): BookRow {
            const latest = now ?? before;
            const current = latest && revisionOf(latest) === revision ? latest : null;
            const kept = now && current?.stored !== located.missing ? current?.stored : null;
            return {
                id,
                name,
                bytes,
                fingerprint,
                modifiedAt,
                positions: positions ?? current?.positions ?? null,
                openedAt: Date.now(),
                last: latest?.last ?? null,
                earlier: latest?.earlier,
                // 選び直したのは、前のハンドルでは読めなかったから。
                handle:
                    located.handle ??
                    (source.kind === "recent" && picked ? null : (current?.handle ?? null)),
                stored: (located.downloaded ? located.stored : kept) ?? null,
                url: url ?? latest?.url ?? null,
            };
        }

        async function record(positions: number | null) {
            const row = await storage.putBook(id, (now) => rowFrom(now, positions));
            const replaced = row.before?.stored;
            if (replaced && replaced !== row.after.stored) void discard(replaced);
            // 中身の替わったファイルを指すハンドルを、前の定跡に残さない。
            if (source.kind === "recent" && !picked && source.id !== id) {
                await storage.patchBook(source.id, { handle: null });
            }
            return isReopenable(row.after);
        }

        async function recordAgain(positions: number | null) {
            await storage.putBook(id, (now) => now ?? { ...rowFrom(now, positions), stored: null });
        }

        const books = opened.get(id) ?? new Set();
        opened.set(id, books);
        try {
            const book = await openBook(
                {
                    id,
                    name,
                    revision,
                    file,
                    stored: located.stored,
                    index,
                    reopenable: isReopenable(rowFrom(before, null)),
                    createWorker,
                    runTool,
                    storage,
                    files,
                    locks,
                    groupsOf,
                    swept,
                    record,
                    recordAgain,
                    saveIndex: (built) => storage.putIndex(id, revision, built),
                    trackExport: (result, path, settle) =>
                        exported.set(result, { path, id: createId(), settle }),
                    onClose(closed) {
                        closing.add(closed);
                        void closed.then(() => closing.delete(closed));
                        for (const other of books) if (other.closed === closed) books.delete(other);
                    },
                },
                signal,
            );
            books.add(book);
            return book;
        } catch (error) {
            if (located.downloaded && located.stored) void files.remove(located.stored);
            throw error;
        }
    }

    const open: BookClient["open"] = async (source, options = {}) => {
        const { signal } = options;
        signal?.throwIfAborted();
        await Promise.all(closing);
        const located = await locate(source, options);
        const fingerprint = await fingerprintOf(located.file).catch(rethrow);
        // 同時に初めて開いた 2 つのタブが、別々の定跡として記録しないようにする。
        const work = () => openLocated(source, located, fingerprint, signal);
        return runInTurn(locks, openLockOf(fingerprint), work, signal);
    };

    const recent: BookClient["recent"] = async () => {
        await Promise.all(closing);
        // 端末の記録が使えないブラウザでは、前に開いた定跡は無いものとする。
        const [rows, additions, marked] = await Promise.all([
            storage.books().catch(() => []),
            storage.allAdditions().catch(() => []),
            storage.unfinishedExports().catch((): string[] => []),
        ]);
        // 書き出しはロックを取ってから印を付けるので、印の後に見れば、続いているものが分かる。
        const lockState = await locks?.query().catch(() => undefined);
        const groups = new Map(additions.map((row) => [row.id, row.groups]));
        const running = new Set(lockState?.held?.map(({ name }) => name));
        const books = rows.map(
            async (row): Promise<RecentBook> => ({
                ...summaryOf(row, groups.get(row.id) ?? []),
                access: await accessOf(row),
                unfinishedExport: marked.includes(row.id) && !running.has(exportLockOf(row.id)),
            }),
        );
        return (await Promise.all(books)).sort((a, b) => b.openedAt - a.openedAt);
    };

    const recentOf = async (id: string) => (await recent()).find((book) => book.id === id) ?? null;

    /** 書き出したファイルを、一覧から開ける定跡にする。 */
    async function register(
        { id, path, settle }: Exported,
        { file, positions }: ExportResult,
        name: string,
    ): Promise<RecentBook> {
        if (!(await files.open(path))) throw createBookError("gone");
        const row: BookRow = {
            id,
            name,
            bytes: file.size,
            fingerprint: await fingerprintOf(file).catch(rethrow),
            modifiedAt: null,
            positions,
            openedAt: Date.now(),
            last: null,
            handle: null,
            stored: path,
            url: null,
        };
        await storage
            .putBook(id, () => row)
            .catch(() => {
                throw createBookError("notSaved");
            });
        await settle();
        void files.persist();
        return { ...summaryOf(row, []), access: "ready", unfinishedExport: false };
    }

    return {
        open,
        recent,

        async forget(id, seen) {
            await Promise.all(closing);
            const removed = await storage
                .removeBook(id, (row, groups) => seenStamp(row, groups) === seen.stamp)
                .catch(rethrow);
            if (!removed) return recentOf(id);
            if (removed.stored) await discard(removed.stored);
            return null;
        },

        forgetPlaces: (id, places) => storage.forgetPlaces(id, places).catch(rethrow),

        async removeStored(id, seen) {
            const path = storedIn(seen);
            const removed =
                path !== null &&
                (await storage
                    .patchBook(id, { stored: null }, ({ stored }) => stored === path)
                    .catch(rethrow));
            if (removed) await discard(path);
            const left = removed ? null : await recentOf(id);
            return left?.stored ? left : null;
        },

        async storedFile(id) {
            const row = await storage.book(id).catch(rethrow);
            const file = row?.stored ? await files.open(row.stored).catch(rethrow) : null;
            if (!file) throw createBookError("gone");
            return file;
        },

        dismissUnfinishedExport: (id) => storage.unmarkExport(id).catch(rethrow),

        settleExport: ({ file }) => void exported.get(file)?.settle(),

        async keep(result, name) {
            const written = exported.get(result.file);
            if (!written) throw createBookError("gone");
            written.keeping = register(written, result, name);
            return written.keeping;
        },

        async discardExport({ file }) {
            const written = exported.get(file);
            if (!written) return;
            if (written.keeping) {
                const kept = await written.keeping.then(
                    () => true,
                    () => false,
                );
                if (kept) return;
            }
            exported.delete(file);
            await written.settle();
            await files.remove(written.path);
        },
    };
}
