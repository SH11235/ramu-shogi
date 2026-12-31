/**
 * 研究ノートのローカル保存層の IndexedDB 実装。
 *
 * オブジェクトストア:
 * - `studies`: ノートの管理情報と一覧用の要約（キー: `id`）。一覧は文書の本体を読まずに出せる。
 * - `docs`: 文書の本体（キー: `id`）。
 * - `pendingOps`: 送信待ちの操作（キー: 自動採番の `seq`、索引: `studyId`）。
 * - `viewStates`: ノートごとの表示の状態（キー: `id`。同期しない。版 2 で追加）。
 *
 * 複数タブからの書き込みは、IndexedDB の読み書きトランザクションが直列化する。
 */

import type { StudyBookReading, StudyOp, StudyStorageOperation } from "@shogi/app-core";
import {
    matchesStudyImport,
    type PendingStudyOp,
    type StoredStudy,
    type StoredStudySummary,
    type StudyImportKey,
    StudyStorageError,
    type StudyStore,
    type StudyStoreSnapshot,
    type StudyViewState,
    splitPendingOpInput,
    studyNotFoundError,
    summarizeStoredStudy,
} from "./store";

export const STUDY_DB_NAME = "ramu-studies";
/** データベースのスキーマの版。ストアや索引を変えたら上げ、`upgrade` に移行を足す。 */
// 旧形式のタブが新しい送信待ちを処理しないよう、版変更で接続を閉じる。
export const STUDY_DB_VERSION = 4;

const STUDIES = "studies";
const DOCS = "docs";
const PENDING = "pendingOps";
const VIEW_STATES = "viewStates";
const READINGS = "bookReadings";
const MARKS = "bookMarks";

/** `studies` ストアの行。文書の本体は `docs` に分ける。 */
type StudyRow = Omit<StoredStudy, "doc" | "createBoundary"> & {
    summary: Pick<
        StoredStudySummary,
        "title" | "origin" | "meta" | "nodeCount" | "layerCount" | "resultCount"
    > &
        // `preview` を足す前に書いた行には無い。一覧を読むときに文書から求めて書き足す。
        Partial<Pick<StoredStudySummary, "preview">>;
};

type DocRow = Pick<StoredStudy, "id" | "doc" | "createBoundary">;

interface ViewStateRow {
    id: string;
    state: StudyViewState;
}

interface PendingRow {
    seq?: number;
    studyId: string;
    op: StudyOp;
    commentBase?: string;
    commentLocal?: string;
    commentAppend?: string;
}

interface IndexedDbStudyStoreOptions {
    /** 既定は `globalThis.indexedDB`。 */
    indexedDB?: IDBFactory;
    /** 既定は `ramu-studies`。 */
    dbName?: string;
}

/** スキーマを作る・移行する。版を上げたら、古い版からの手順をここに足す。 */
function upgrade(db: IDBDatabase, oldVersion: number): void {
    if (oldVersion < 1) {
        const studies = db.createObjectStore(STUDIES, { keyPath: "id" });
        studies.createIndex("originKey", "originKey", { unique: false });
        db.createObjectStore(DOCS, { keyPath: "id" });
        const pending = db.createObjectStore(PENDING, { keyPath: "seq", autoIncrement: true });
        pending.createIndex("studyId", "studyId", { unique: false });
    }
    if (oldVersion < 2) {
        db.createObjectStore(VIEW_STATES, { keyPath: "id" });
    }
    if (oldVersion < 4) {
        db.createObjectStore(READINGS, { autoIncrement: true }).createIndex("studyId", "studyId");
        db.createObjectStore(MARKS, { keyPath: ["studyId", "mark", "node"] }).createIndex(
            "studyId",
            "studyId",
        );
    }
}

const toStorageError = (error: unknown, operation: StudyStorageOperation): StudyStorageError => {
    if (error instanceof StudyStorageError) return error;
    const name = error instanceof Error || error instanceof DOMException ? error.name : "";
    const detail = error instanceof Error ? error.message : undefined;
    const diagnostic = `IndexedDB ${operation} failed${detail ? `: ${detail}` : ""}`;
    if (name === "QuotaExceededError") {
        return new StudyStorageError({ code: "storageQuotaExceeded" }, diagnostic, {
            cause: error,
        });
    }
    if (
        name === "SecurityError" ||
        name === "InvalidStateError" ||
        name === "VersionError" ||
        name === "UnknownError"
    ) {
        return new StudyStorageError(
            { code: "storageUnavailable", operation, detail },
            diagnostic,
            {
                cause: error,
            },
        );
    }
    return new StudyStorageError({ code: "storageFailed", operation, detail }, diagnostic, {
        cause: error,
    });
};

async function readBookMarks(tx: IDBTransaction, studyId: string) {
    const marks = await requestToPromise<{ node: string; mark: string }[]>(
        tx.objectStore(MARKS).index("studyId").getAll(studyId),
    );
    return {
        human_ok: marks.filter((row) => row.mark === "human_ok").map((row) => row.node),
        tree_requests: marks.filter((row) => row.mark === "tree_requests").map((row) => row.node),
    };
}

const requestToPromise = <T>(request: IDBRequest<T>): Promise<T> =>
    new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });

const transactionDone = (transaction: IDBTransaction): Promise<void> =>
    new Promise((resolve, reject) => {
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () =>
            reject(transaction.error ?? new DOMException("transaction aborted", "AbortError"));
    });

const toRow = (study: StoredStudy): { row: StudyRow; doc: DocRow } => {
    const { doc, createBoundary, ...rest } = study;
    const summary = summarizeStoredStudy(study, 0);
    return {
        row: {
            ...rest,
            summary: {
                title: summary.title,
                origin: summary.origin,
                meta: summary.meta,
                nodeCount: summary.nodeCount,
                layerCount: summary.layerCount,
                resultCount: summary.resultCount,
                preview: summary.preview,
            },
        },
        doc: { id: study.id, doc, createBoundary },
    };
};

const fromRow = (row: StudyRow, doc: DocRow): StoredStudy => {
    const { summary: _summary, ...rest } = row;
    return { ...rest, ...doc };
};

interface FilledPreview {
    preview: StoredStudySummary["preview"];
    /** 求めたときに読んだ行の更新時刻とサーバーのリビジョン。 */
    updatedAt: number;
    serverRevision: number | null;
}

/** 一覧の手掛かりが無い行か、最初の手を持たない頃に書いた行。 */
const lacksPreview = (preview: StudyRow["summary"]["preview"]): boolean =>
    preview === undefined || (preview !== null && !("firstMoves" in preview));

/**
 * 要約に `preview` の無い行へ、一覧を読んだときに求めた値を書き足す。次からの一覧で文書を読まずに済む。
 * 書き足しは省いてよい処理なので、失敗しても次の一覧で求め直すだけにする。
 */
async function fillPreviews(
    db: IDBDatabase,
    previews: ReadonlyMap<string, FilledPreview>,
): Promise<void> {
    try {
        const transaction = db.transaction([STUDIES], "readwrite");
        const done = transactionDone(transaction);
        // 要求の失敗で先に抜けても、トランザクションの失敗を未処理の reject にしない。
        done.catch(() => undefined);
        const studies = transaction.objectStore(STUDIES);
        await Promise.all(
            [...previews].map(async ([id, seen]) => {
                const row = await requestToPromise<StudyRow | undefined>(studies.get(id));
                // 読んでから書き直された行には書かない。`preview` を持たない旧版のタブが
                // 書き直した行もあるので、更新時刻とリビジョンが読んだときと同じ行だけに書く
                // （サーバーの文書に合わせ直す書き込みは、更新時刻を進めずにリビジョンを変える）。
                if (
                    !row ||
                    !lacksPreview(row.summary.preview) ||
                    row.updatedAt !== seen.updatedAt ||
                    row.serverRevision !== seen.serverRevision
                ) {
                    return;
                }
                await requestToPromise(
                    studies.put({ ...row, summary: { ...row.summary, preview: seen.preview } }),
                );
            }),
        );
        await done;
    } catch {
        // 次の一覧で求め直す。
    }
}

/**
 * IndexedDB の保存層を作る。
 *
 * データベースは最初の読み書きで開く。IndexedDB が使えない・開けない場合、各メソッドは
 * `StudyStorageError`（`code: "unavailable"`）で失敗する。容量不足は `quota_exceeded`。
 */
export function createIndexedDbStudyStore(options: IndexedDbStudyStoreOptions = {}): StudyStore {
    const dbName = options.dbName ?? STUDY_DB_NAME;
    let dbPromise: Promise<IDBDatabase> | null = null;
    let closed = false;

    const open = (): Promise<IDBDatabase> => {
        if (dbPromise) return dbPromise;
        const factory = options.indexedDB ?? (globalThis.indexedDB as IDBFactory | undefined);
        const opening = new Promise<IDBDatabase>((resolve, reject) => {
            if (!factory) {
                reject(
                    new StudyStorageError(
                        { code: "storageUnsupported" },
                        "IndexedDB is not available",
                    ),
                );
                return;
            }
            let request: IDBOpenDBRequest;
            try {
                request = factory.open(dbName, STUDY_DB_VERSION);
            } catch (error) {
                reject(toStorageError(error, "open"));
                return;
            }
            request.onupgradeneeded = (event) => {
                upgrade(request.result, event.oldVersion);
            };
            request.onblocked = () => {
                reject(
                    new StudyStorageError(
                        { code: "storageBlocked" },
                        "IndexedDB upgrade is blocked by another tab",
                    ),
                );
            };
            request.onerror = () => {
                const error = request.error;
                reject(
                    error?.name === "VersionError"
                        ? new StudyStorageError(
                              { code: "storageNewerVersion" },
                              "IndexedDB was created by a newer version",
                              { cause: error },
                          )
                        : toStorageError(error, "open"),
                );
            };
            request.onsuccess = () => {
                const db = request.result;
                // 他のタブが新しい版へ上げようとしたら、邪魔しないよう閉じる。次の操作で開き直す。
                db.onversionchange = () => {
                    db.close();
                    dbPromise = null;
                };
                db.onclose = () => {
                    dbPromise = null;
                };
                if (closed) db.close();
                resolve(db);
            };
        });
        dbPromise = opening;
        opening.catch(() => {
            if (dbPromise === opening) dbPromise = null;
        });
        return opening;
    };

    const readSnapshot = async (
        transaction: IDBTransaction,
        studyId: string,
    ): Promise<StudyStoreSnapshot> => {
        const [row, doc, pendingRows] = await Promise.all([
            requestToPromise<StudyRow | undefined>(transaction.objectStore(STUDIES).get(studyId)),
            requestToPromise<DocRow | undefined>(transaction.objectStore(DOCS).get(studyId)),
            requestToPromise<Array<PendingRow & { seq: number }>>(
                transaction.objectStore(PENDING).index("studyId").getAll(IDBKeyRange.only(studyId)),
            ),
        ]);
        const pending: PendingStudyOp[] = pendingRows
            .map(
                ({ seq, op, commentBase, commentLocal, commentAppend }): PendingStudyOp => ({
                    seq,
                    ...splitPendingOpInput({ op, commentBase, commentLocal, commentAppend }),
                }),
            )
            .sort((a, b) => a.seq - b.seq);
        return { study: row && doc ? fromRow(row, doc) : null, pending };
    };

    const findImport = async (
        transaction: IDBTransaction,
        key: StudyImportKey,
    ): Promise<StoredStudy | null> => {
        const rows = await requestToPromise<StudyRow[]>(transaction.objectStore(STUDIES).getAll());
        const docs = transaction.objectStore(DOCS);
        for (const row of rows) {
            if (!matchesStudyImport(row, key)) continue;
            const doc = await requestToPromise<DocRow | undefined>(docs.get(row.id));
            if (doc) return fromRow(row, doc);
        }
        return null;
    };

    return {
        async read(studyId) {
            try {
                const db = await open();
                const transaction = db.transaction([STUDIES, DOCS, PENDING], "readonly");
                const done = transactionDone(transaction);
                const snapshot = await readSnapshot(transaction, studyId);
                await done;
                return snapshot;
            } catch (error) {
                throw toStorageError(error, "read");
            }
        },

        async transact(studyId, mutate, importKey) {
            let db: IDBDatabase;
            try {
                db = await open();
            } catch (error) {
                throw toStorageError(error, "open");
            }
            let transaction: IDBTransaction;
            try {
                transaction = db.transaction(
                    [STUDIES, DOCS, PENDING, VIEW_STATES, READINGS, MARKS],
                    "readwrite",
                );
            } catch (error) {
                throw toStorageError(error, "beginWrite");
            }
            const done = transactionDone(transaction);
            // 途中で失敗しても done の拒否が未処理にならないようにする（下で await する）。
            done.catch(() => undefined);
            let mutateFailure: { error: unknown } | null = null;
            try {
                const [snapshot, existingImport] = await Promise.all([
                    readSnapshot(transaction, studyId),
                    importKey ? findImport(transaction, importKey) : null,
                ]);
                let write: ReturnType<typeof mutate>;
                try {
                    write = mutate(snapshot, existingImport);
                } catch (error) {
                    // 呼び出し側の判断（対象が無い、上限超過など）による中止。保存層の失敗ではない。
                    mutateFailure = { error };
                    throw error;
                }
                const studies = transaction.objectStore(STUDIES);
                const docs = transaction.objectStore(DOCS);
                const pending = transaction.objectStore(PENDING);
                const { study, result, removeOpsUpTo, appendOps = [] } = write;

                if (study === null) {
                    studies.delete(studyId);
                    docs.delete(studyId);
                    transaction.objectStore(VIEW_STATES).delete(studyId);
                    for (const name of [READINGS, MARKS]) {
                        const store = transaction.objectStore(name);
                        for (const key of await requestToPromise(
                            store.index("studyId").getAllKeys(studyId),
                        )) {
                            store.delete(key);
                        }
                    }
                    for (const item of snapshot.pending) pending.delete(item.seq);
                    await done;
                    return { result, study: null, pendingCount: 0, changed: true };
                }

                if (study !== undefined) {
                    const { row, doc } = toRow(study);
                    studies.put(row);
                    docs.put(doc);
                }
                let pendingCount = snapshot.pending.length;
                if (removeOpsUpTo !== undefined) {
                    for (const item of snapshot.pending) {
                        if (item.seq <= removeOpsUpTo) {
                            pending.delete(item.seq);
                            pendingCount--;
                        }
                    }
                }
                for (const input of appendOps) {
                    const row: PendingRow = { studyId, ...splitPendingOpInput(input) };
                    pending.add(row);
                    pendingCount++;
                }
                const commit = {
                    result,
                    study: structuredClone(study ?? snapshot.study),
                    pendingCount,
                    changed:
                        study !== undefined || removeOpsUpTo !== undefined || appendOps.length > 0,
                };
                await done;
                return commit;
            } catch (error) {
                try {
                    transaction.abort();
                } catch {
                    // 既に終わっている。
                }
                // `mutate` が投げた例外は、何も書かずにそのまま呼び出し側へ返す
                // （`StudySyncError` や `StudyOpError` を保存の失敗に化けさせない）。
                if (mutateFailure) throw mutateFailure.error;
                // トランザクションの失敗理由（容量不足など）があればそちらを優先する。
                throw toStorageError(transaction.error ?? error, "write");
            }
        },

        async list() {
            try {
                const db = await open();
                const transaction = db.transaction([STUDIES, PENDING, DOCS], "readonly");
                const done = transactionDone(transaction);
                const rows = await requestToPromise<StudyRow[]>(
                    transaction.objectStore(STUDIES).getAll(),
                );
                const index = transaction.objectStore(PENDING).index("studyId");
                const docStore = transaction.objectStore(DOCS);
                const [counts, docs] = await Promise.all([
                    Promise.all(
                        rows.map((row) => requestToPromise(index.count(IDBKeyRange.only(row.id)))),
                    ),
                    Promise.all(
                        rows.map((row) =>
                            lacksPreview(row.summary.preview)
                                ? requestToPromise<DocRow | undefined>(docStore.get(row.id))
                                : undefined,
                        ),
                    ),
                ]);
                await done;
                const filled = new Map<string, FilledPreview>();
                const summaries = rows
                    .map((row, i): StoredStudySummary => {
                        const {
                            summary,
                            recordVersion: _version,
                            inflight: _inflight,
                            importDigest: _importDigest,
                            mergePending,
                            ...rest
                        } = row;
                        const doc = docs[i];
                        let preview = summary.preview ?? null;
                        if (lacksPreview(summary.preview) && doc) {
                            preview = summarizeStoredStudy(fromRow(row, doc), 0).preview;
                            filled.set(row.id, {
                                preview,
                                updatedAt: row.updatedAt,
                                serverRevision: row.serverRevision,
                            });
                        }
                        return {
                            ...rest,
                            ...summary,
                            preview,
                            ...(mergePending ? { mergePending: true } : {}),
                            pendingCount: counts[i],
                        };
                    })
                    .sort((a, b) => b.updatedAt - a.updatedAt || (a.id < b.id ? 1 : -1));
                if (filled.size > 0) void fillPreviews(db, filled);
                return summaries;
            } catch (error) {
                throw toStorageError(error, "list");
            }
        },

        async findByOriginKey(originKey) {
            try {
                const db = await open();
                const transaction = db.transaction([STUDIES], "readonly");
                const done = transactionDone(transaction);
                const rows = await requestToPromise<StudyRow[]>(
                    transaction
                        .objectStore(STUDIES)
                        .index("originKey")
                        .getAll(IDBKeyRange.only(originKey)),
                );
                await done;
                return rows.sort((a, b) => b.updatedAt - a.updatedAt).map((row) => row.id);
            } catch (error) {
                throw toStorageError(error, "read");
            }
        },

        async findImport(key) {
            try {
                const db = await open();
                const transaction = db.transaction([STUDIES, DOCS], "readonly");
                const [saved] = await Promise.all([
                    findImport(transaction, key),
                    transactionDone(transaction),
                ]);
                return saved;
            } catch (error) {
                throw toStorageError(error, "read");
            }
        },

        async readBookSummary(studyId) {
            const db = await open();
            const tx = db.transaction([READINGS, MARKS], "readonly");
            const [count, marks] = await Promise.all([
                requestToPromise<number>(tx.objectStore(READINGS).index("studyId").count(studyId)),
                readBookMarks(tx, studyId),
            ]);
            return { count, ...marks };
        },
        async readBookRecords(studyId, includeRunIds) {
            const db = await open();
            const tx = db.transaction([READINGS, MARKS], "readonly");
            const [rows, marks] = await Promise.all([
                requestToPromise<{ reading: StudyBookReading; runId?: string }[]>(
                    tx.objectStore(READINGS).index("studyId").getAll(studyId),
                ),
                readBookMarks(tx, studyId),
            ]);
            return {
                readings: rows.map((row) => row.reading),
                ...(includeRunIds && { runIds: rows.map((row) => row.runId) }),
                ...marks,
            };
        },
        async appendBookReading(studyId, reading, runId) {
            const db = await open();
            const tx = db.transaction([STUDIES, READINGS], "readwrite");
            if (!(await requestToPromise(tx.objectStore(STUDIES).getKey(studyId)))) {
                throw studyNotFoundError(studyId);
            }
            tx.objectStore(READINGS).put(
                { studyId, reading, runId },
                runId === undefined ? undefined : [studyId, runId],
            );
            await transactionDone(tx);
        },
        async setBookMark(studyId, node, mark, enabled) {
            const db = await open();
            const tx = db.transaction([STUDIES, MARKS], "readwrite");
            if (!(await requestToPromise(tx.objectStore(STUDIES).getKey(studyId)))) {
                throw studyNotFoundError(studyId);
            }
            const store = tx.objectStore(MARKS);
            if (enabled) store.put({ studyId, mark, node });
            else store.delete([studyId, mark, node]);
            await transactionDone(tx);
        },
        async readViewState(studyId) {
            try {
                const db = await open();
                const transaction = db.transaction([VIEW_STATES], "readonly");
                const done = transactionDone(transaction);
                const row = await requestToPromise<ViewStateRow | undefined>(
                    transaction.objectStore(VIEW_STATES).get(studyId),
                );
                await done;
                return row?.state ?? null;
            } catch (error) {
                throw toStorageError(error, "read");
            }
        },

        async writeViewState(studyId, state) {
            try {
                const db = await open();
                const transaction = db.transaction([VIEW_STATES], "readwrite");
                const done = transactionDone(transaction);
                const row: ViewStateRow = { id: studyId, state };
                transaction.objectStore(VIEW_STATES).put(row);
                await done;
            } catch (error) {
                throw toStorageError(error, "write");
            }
        },

        close() {
            closed = true;
            const current = dbPromise;
            dbPromise = null;
            void current?.then((db) => db.close()).catch(() => undefined);
        },
    };
}
