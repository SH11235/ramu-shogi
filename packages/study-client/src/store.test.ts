import "fake-indexeddb/auto";
import { type StudyBookReading, type StudyOp, summarizeStudyPreview } from "@shogi/app-core";
import { IDBFactory } from "fake-indexeddb";
import { describe, expect, it } from "vitest";
import { createIndexedDbStudyStore, STUDY_DB_NAME, STUDY_DB_VERSION } from "./indexeddb-store";
import {
    createMemoryStudyStore,
    STUDY_RECORD_VERSION,
    type StoredStudy,
    StudyStorageError,
    type StudyStore,
} from "./store";
import { createTestDocument, TEST_STUDY_ID } from "./sync-test-support";

const stored = (overrides: Partial<StoredStudy> = {}): StoredStudy => ({
    recordVersion: STUDY_RECORD_VERSION,
    id: TEST_STUDY_ID,
    owner: null,
    doc: createTestDocument(),
    serverRevision: null,
    inflight: null,
    remote: { state: "ok" },
    mergedInto: null,
    deleting: false,
    originKey: null,
    createdAt: 1000,
    updatedAt: 1000,
    lastSyncedAt: null,
    ...overrides,
});

const comment = (value: string): StudyOp => ({
    type: "setComment",
    nodeId: createTestDocument().tree.rootId,
    value,
});

const implementations: Array<{ name: string; create: () => StudyStore }> = [
    { name: "メモリ", create: () => createMemoryStudyStore() },
    {
        name: "IndexedDB",
        create: () => createIndexedDbStudyStore({ indexedDB: new IDBFactory() }),
    },
];

describe.each(implementations)("保存層（$name）", ({ create }) => {
    it("並行して付けた印を保ち、研究ノートを消したら記録用の印も消す", async () => {
        const store = create();
        await store.transact(TEST_STUDY_ID, () => ({ study: stored(), result: undefined }));
        const reading: StudyBookReading = {
            node: "a",
            read_at: "2026-12-02T00:00:00.000Z",
            condition: {
                engine: { kind: "wasm", name: "試験", version: "1", sha256: "a".repeat(64) },
                eval_sha256: null,
                usi_options: {},
                stop: "time",
                nodes_limit: null,
                time_limit_ms: null,
                multipv: 1,
                threads: 1,
                hash_mb: 64,
                draw_value_black: -2,
                draw_value_white: -2,
            },
            result: {
                completion: "aborted",
                nodes: 4,
                time_ms: 2,
                depth: 1,
                seldepth: 2,
                bestmove: null,
                multipv: [],
            },
        };
        await Promise.all([
            store.appendBookReading?.(TEST_STUDY_ID, reading),
            store.appendBookReading?.(TEST_STUDY_ID, reading),
            store.setBookMark?.(TEST_STUDY_ID, "a", "human_ok", true),
            store.setBookMark?.(TEST_STUDY_ID, "a", "tree_requests", true),
        ]);
        expect(await store.readBookRecords?.(TEST_STUDY_ID)).toEqual({
            readings: [reading, reading],
            human_ok: ["a"],
            tree_requests: ["a"],
        });
        expect((await store.read(TEST_STUDY_ID)).pending).toEqual([]);
        await store.appendBookReading?.(TEST_STUDY_ID, reading, "continued");
        const resumed = { ...reading, result: { ...reading.result, nodes: 15, time_ms: 10 } };
        await store.appendBookReading?.(TEST_STUDY_ID, resumed, "continued");
        expect((await store.readBookRecords?.(TEST_STUDY_ID))?.readings).toEqual([
            reading,
            reading,
            resumed,
        ]);
        await store.transact(TEST_STUDY_ID, () => ({ study: null, result: undefined }));
        expect(await store.readBookRecords?.(TEST_STUDY_ID)).toEqual({
            readings: [],
            human_ok: [],
            tree_requests: [],
        });
        await expect(
            store.setBookMark?.(TEST_STUDY_ID, "a", "tree_requests", true),
        ).rejects.toMatchObject({ studyIssue: { code: "studyNotFound" } });
        store.close();
    });

    it("無いノートは null と空の送信待ちを返す", async () => {
        const store = create();
        expect(await store.read("missing")).toEqual({ study: null, pending: [] });
        expect(await store.list()).toEqual([]);
    });

    it("文書の更新と送信待ちへの追加を 1 つのトランザクションで行う", async () => {
        const store = create();
        const result = await store.transact(TEST_STUDY_ID, (snapshot) => {
            expect(snapshot).toEqual({ study: null, pending: [] });
            return { study: stored(), appendOps: [comment("a"), comment("b")], result: "created" };
        });
        expect(result).toEqual({
            result: "created",
            study: stored(),
            pendingCount: 2,
            changed: true,
        });

        const snapshot = await store.read(TEST_STUDY_ID);
        expect(snapshot.study).toEqual(stored());
        expect(snapshot.pending.map((item) => item.op)).toEqual([comment("a"), comment("b")]);
        expect(snapshot.pending[0].seq).toBeLessThan(snapshot.pending[1].seq);
    });

    it("mutate が例外を投げたら何も書かない", async () => {
        const store = create();
        await store.transact(TEST_STUDY_ID, () => ({ study: stored(), result: undefined }));
        await expect(
            store.transact(TEST_STUDY_ID, () => {
                throw new Error("abort");
            }),
        ).rejects.toThrow("abort");
        const snapshot = await store.read(TEST_STUDY_ID);
        expect(snapshot.study?.updatedAt).toBe(1000);
        expect(snapshot.pending).toEqual([]);
    });

    it("コミット結果には mutate が同期的に返した文書と結果を使う", async () => {
        const store = create();
        const commit = await store.transact(TEST_STUDY_ID, () => {
            const write = { study: stored(), result: "created" };
            queueMicrotask(() => {
                write.study.updatedAt = 2000;
                write.study.doc.title = "書き換え";
                write.result = "changed";
            });
            return write;
        });
        expect(commit).toEqual({
            result: "created",
            study: stored(),
            pendingCount: 0,
            changed: true,
        });
        expect((await store.read(TEST_STUDY_ID)).study).toEqual(commit.study);
    });

    it("操作の追加後に元の配列が空になっても changed を返す", async () => {
        const store = create();
        await store.transact(TEST_STUDY_ID, () => ({ study: stored(), result: undefined }));
        const commit = await store.transact(TEST_STUDY_ID, () => {
            const appendOps = [comment("a")];
            queueMicrotask(() => {
                appendOps.length = 0;
            });
            return { appendOps, result: undefined };
        });
        expect(commit).toEqual({
            result: undefined,
            study: stored(),
            pendingCount: 1,
            changed: true,
        });
        expect((await store.read(TEST_STUDY_ID)).pending.map((item) => item.op)).toEqual([
            comment("a"),
        ]);
    });

    it("保存できない値（複製できない値）を含む書き込みは、全体が失敗する", async () => {
        const store = create();
        await store.transact(TEST_STUDY_ID, () => ({ study: stored(), result: undefined }));
        const broken: StudyOp = {
            type: "setComment",
            nodeId: createTestDocument().tree.rootId,
            value: (() => "x") as unknown as string,
        };
        await expect(
            store.transact(TEST_STUDY_ID, (snapshot) => ({
                study: { ...(snapshot.study as StoredStudy), updatedAt: 2000 },
                appendOps: [comment("ok"), broken],
                result: undefined,
            })),
        ).rejects.toBeDefined();
        const snapshot = await store.read(TEST_STUDY_ID);
        expect(snapshot.study?.updatedAt).toBe(1000);
        expect(snapshot.pending).toEqual([]);
    });

    it("連番は単調に増え、removeOpsUpTo でその連番以下だけを消す", async () => {
        const store = create();
        await store.transact(TEST_STUDY_ID, () => ({
            study: stored(),
            appendOps: [comment("1"), comment("2"), comment("3")],
            result: undefined,
        }));
        const before = (await store.read(TEST_STUDY_ID)).pending;
        const commit = await store.transact(TEST_STUDY_ID, (snapshot) => ({
            removeOpsUpTo: snapshot.pending[1].seq,
            appendOps: [comment("4")],
            result: undefined,
        }));
        const after = (await store.read(TEST_STUDY_ID)).pending;
        expect(after.map((item) => item.op)).toEqual([comment("3"), comment("4")]);
        expect(after[1].seq).toBeGreaterThan(before[2].seq);
        expect(commit).toEqual({
            result: undefined,
            study: stored(),
            pendingCount: after.length,
            changed: true,
        });

        const noOp = await store.transact(TEST_STUDY_ID, () => ({
            appendOps: [],
            result: "unchanged",
        }));
        expect(noOp).toEqual({ ...commit, result: "unchanged", changed: false });
    });

    it("送信待ちはノートごとに分かれる", async () => {
        const store = create();
        await store.transact("a", () => ({
            study: stored({ id: "a" }),
            appendOps: [comment("a1")],
            result: undefined,
        }));
        await store.transact("b", () => ({
            study: stored({ id: "b" }),
            appendOps: [comment("b1"), comment("b2")],
            result: undefined,
        }));
        expect((await store.read("a")).pending.map((item) => item.op)).toEqual([comment("a1")]);
        expect((await store.read("b")).pending).toHaveLength(2);
    });

    it("study: null でノートと送信待ちを消す", async () => {
        const store = create();
        await store.transact(TEST_STUDY_ID, () => ({
            study: stored(),
            appendOps: [comment("a")],
            result: undefined,
        }));
        const commit = await store.transact(TEST_STUDY_ID, () => ({
            study: null,
            appendOps: [comment("ignored")],
            result: undefined,
        }));
        expect(commit).toEqual({ result: undefined, study: null, pendingCount: 0, changed: true });
        expect(await store.read(TEST_STUDY_ID)).toEqual({ study: null, pending: [] });
        expect(await store.list()).toEqual([]);
    });

    it("一覧は要約を更新が新しい順に返す", async () => {
        const store = create();
        await store.transact("old", () => ({
            study: stored({ id: "old", updatedAt: 1000 }),
            result: undefined,
        }));
        await store.transact("new", () => ({
            study: stored({
                id: "new",
                owner: "user-1",
                serverRevision: 3,
                updatedAt: 2000,
                lastSyncedAt: 1500,
                originKey: "origin-key",
            }),
            appendOps: [comment("a"), comment("b")],
            result: undefined,
        }));
        const list = await store.list();
        expect(list.map((item) => item.id)).toEqual(["new", "old"]);
        expect(list[0]).toEqual({
            id: "new",
            owner: "user-1",
            title: "RAMU 対 Panda",
            origin: { kind: "paste", ref: null },
            meta: {},
            originKey: "origin-key",
            nodeCount: 3,
            layerCount: 0,
            resultCount: 0,
            preview: summarizeStudyPreview(createTestDocument()),
            serverRevision: 3,
            remote: { state: "ok" },
            mergedInto: null,
            deleting: false,
            pendingCount: 2,
            createdAt: 1000,
            updatedAt: 2000,
            lastSyncedAt: 1500,
        });
    });

    it("元棋譜のキーでノートを探せる", async () => {
        const store = create();
        await store.transact("a", () => ({
            study: stored({ id: "a", originKey: "key-1", updatedAt: 1000 }),
            result: undefined,
        }));
        await store.transact("b", () => ({
            study: stored({ id: "b", originKey: "key-1", updatedAt: 2000 }),
            result: undefined,
        }));
        await store.transact("c", () => ({
            study: stored({ id: "c", originKey: null }),
            result: undefined,
        }));
        expect(await store.findByOriginKey("key-1")).toEqual(["b", "a"]);
        expect(await store.findByOriginKey("key-2")).toEqual([]);
    });

    it("読んだ値を書き換えても保存層の中身は変わらない", async () => {
        const store = create();
        await store.transact(TEST_STUDY_ID, () => ({ study: stored(), result: undefined }));
        const first = await store.read(TEST_STUDY_ID);
        (first.study as StoredStudy).doc.title = "書き換え";
        expect((await store.read(TEST_STUDY_ID)).study?.doc.title).toBe("RAMU 対 Panda");
    });
});

describe("IndexedDB の保存層", () => {
    it.each([
        [
            "局面の無い",
            (summary: Record<string, unknown>) => {
                delete summary.preview;
            },
        ],
        [
            "最初の手の無い",
            (summary: Record<string, unknown>) => {
                summary.preview = { finalSfen: "startpos", plies: 0, openings: [] };
            },
        ],
    ])("要約に%s古い行は、一覧を読むときに文書から求めて書き足す", async (_label, makeOld) => {
        const indexedDB = new IDBFactory();
        const store = createIndexedDbStudyStore({ indexedDB });
        await store.transact(TEST_STUDY_ID, () => ({ study: stored(), result: undefined }));
        store.close();
        const rawRow = async (
            update?: (row: { summary: Record<string, unknown> }) => void,
        ): Promise<{ summary: Record<string, unknown> }> => {
            const db = await new Promise<IDBDatabase>((resolve, reject) => {
                const request = indexedDB.open(STUDY_DB_NAME, STUDY_DB_VERSION);
                request.onsuccess = () => resolve(request.result);
                request.onerror = () => reject(request.error);
            });
            const transaction = db.transaction(["studies"], "readwrite");
            const studies = transaction.objectStore("studies");
            const row = await new Promise<{ summary: Record<string, unknown> }>((resolve) => {
                const request = studies.get(TEST_STUDY_ID);
                request.onsuccess = () => resolve(request.result);
            });
            if (update) {
                update(row);
                studies.put(row);
            }
            await new Promise((resolve) => {
                transaction.oncomplete = resolve;
            });
            db.close();
            return row;
        };
        await rawRow((row) => makeOld(row.summary));

        const reopened = createIndexedDbStudyStore({ indexedDB });
        const expected = summarizeStudyPreview(createTestDocument());
        expect(expected?.plies).toBe(2);
        expect((await reopened.list())[0].preview).toEqual(expected);
        await expect.poll(async () => (await rawRow()).summary.preview).toEqual(expected);
        reopened.close();
    });

    it("別のインスタンス（リロード後・別タブ）から同じ内容を読める", async () => {
        const indexedDB = new IDBFactory();
        const first = createIndexedDbStudyStore({ indexedDB });
        await first.transact(TEST_STUDY_ID, () => ({
            study: stored({ owner: "user-1" }),
            appendOps: [comment("a")],
            result: undefined,
        }));
        first.close();

        const second = createIndexedDbStudyStore({ indexedDB });
        const snapshot = await second.read(TEST_STUDY_ID);
        expect(snapshot.study).toEqual(stored({ owner: "user-1" }));
        expect(snapshot.pending.map((item) => item.op)).toEqual([comment("a")]);
        // 連番は別のインスタンスでも続きから振られる。
        await second.transact(TEST_STUDY_ID, () => ({
            appendOps: [comment("b")],
            result: undefined,
        }));
        const pending = (await second.read(TEST_STUDY_ID)).pending;
        expect(pending[1].seq).toBeGreaterThan(pending[0].seq);
    });

    it("2 つのインスタンスからの同時の書き込みは直列化され、どちらも失われない", async () => {
        const indexedDB = new IDBFactory();
        const a = createIndexedDbStudyStore({ indexedDB });
        const b = createIndexedDbStudyStore({ indexedDB });
        await a.transact(TEST_STUDY_ID, () => ({ study: stored(), result: undefined }));
        const bump = (store: StudyStore, label: string) =>
            store.transact(TEST_STUDY_ID, (snapshot) => ({
                study: {
                    ...(snapshot.study as StoredStudy),
                    updatedAt: (snapshot.study as StoredStudy).updatedAt + 1,
                },
                appendOps: [comment(label)],
                result: undefined,
            }));
        await Promise.all([bump(a, "a1"), bump(b, "b1"), bump(a, "a2"), bump(b, "b2")]);
        const snapshot = await a.read(TEST_STUDY_ID);
        expect(snapshot.study?.updatedAt).toBe(1004);
        expect(snapshot.pending).toHaveLength(4);
    });

    it("スキーマの版でデータベースを作る", async () => {
        const indexedDB = new IDBFactory();
        const store = createIndexedDbStudyStore({ indexedDB });
        await store.list();
        store.close();
        const db = await new Promise<IDBDatabase>((resolve, reject) => {
            const request = indexedDB.open(STUDY_DB_NAME);
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
        expect(db.version).toBe(STUDY_DB_VERSION);
        expect([...db.objectStoreNames].sort()).toEqual([
            "bookMarks",
            "bookReadings",
            "docs",
            "pendingOps",
            "studies",
            "viewStates",
        ]);
        db.close();
    });

    it.each([1, 2, 3])(
        "版 %i のデータベースを、中身を保ったまま現在の版に上げる",
        async (version) => {
            const indexedDB = new IDBFactory();

            const study = stored({ owner: "user-1" });
            const boundary =
                version === 3 ? { createBoundary: { doc: study.doc, lastSeq: 1 } } : {};
            const pending = {
                op: comment("a"),
                ...(version === 3 ? { commentBase: "", commentLocal: "a" } : {}),
            };

            await new Promise<void>((resolve, reject) => {
                const request = indexedDB.open(STUDY_DB_NAME, version);
                request.onupgradeneeded = () => {
                    const db = request.result;
                    if (version >= 2) db.createObjectStore("viewStates", { keyPath: "id" });
                    db.createObjectStore("studies", { keyPath: "id" }).createIndex(
                        "originKey",
                        "originKey",
                        { unique: false },
                    );
                    db.createObjectStore("docs", { keyPath: "id" });
                    db.createObjectStore("pendingOps", {
                        keyPath: "seq",
                        autoIncrement: true,
                    }).createIndex("studyId", "studyId", { unique: false });
                };
                request.onsuccess = () => {
                    const db = request.result;
                    const { doc, ...rest } = study;
                    const transaction = db.transaction([...db.objectStoreNames], "readwrite");
                    if (version >= 2)
                        transaction
                            .objectStore("viewStates")
                            .put({ id: doc.id, state: { selectedLayerId: "old-layer" } });
                    transaction.objectStore("studies").put({
                        ...rest,
                        summary: {
                            title: doc.title,
                            origin: doc.origin,
                            meta: doc.meta,
                            nodeCount: 3,
                            layerCount: 0,
                            resultCount: 0,
                        },
                    });
                    transaction.objectStore("docs").put({ id: doc.id, doc, ...boundary });
                    transaction.objectStore("pendingOps").add({ studyId: doc.id, ...pending });
                    transaction.oncomplete = () => {
                        db.close();
                        resolve();
                    };
                    transaction.onerror = () => reject(transaction.error);
                };
                request.onerror = () => reject(request.error);
            });

            const store = createIndexedDbStudyStore({ indexedDB });
            const snapshot = await store.read(TEST_STUDY_ID);
            expect(snapshot.study).toEqual({ ...study, ...boundary });
            expect(snapshot.pending).toEqual([{ seq: 1, ...pending }]);
            if (version >= 2)
                expect(await store.readViewState?.(TEST_STUDY_ID)).toEqual({
                    selectedLayerId: "old-layer",
                });
            expect(await store.readBookRecords?.(TEST_STUDY_ID)).toEqual({
                readings: [],
                human_ok: [],
                tree_requests: [],
            });
            await store.writeViewState?.(TEST_STUDY_ID, { selectedLayerId: "layer-1" });
            expect(await store.readViewState?.(TEST_STUDY_ID)).toEqual({
                selectedLayerId: "layer-1",
            });
        },
    );

    it("mutate が投げた例外は、保存の失敗に包まずにそのまま返す", async () => {
        const store = createIndexedDbStudyStore({ indexedDB: new IDBFactory() });
        await store.transact(TEST_STUDY_ID, () => ({ study: stored(), result: undefined }));
        class DomainError extends Error {}
        const thrown = new DomainError("対象がありません");
        await expect(
            store.transact(TEST_STUDY_ID, () => {
                throw thrown;
            }),
        ).rejects.toBe(thrown);
        // 何も書かれておらず、続けて普通に書ける。
        await store.transact(TEST_STUDY_ID, (snapshot) => ({
            study: { ...(snapshot.study as StoredStudy), updatedAt: 3000 },
            result: undefined,
        }));
        expect((await store.read(TEST_STUDY_ID)).study?.updatedAt).toBe(3000);
    });

    it("新しい版のアプリが作ったデータベースは開かず、使えないことを伝える", async () => {
        const indexedDB = new IDBFactory();
        await new Promise<void>((resolve, reject) => {
            const request = indexedDB.open(STUDY_DB_NAME, STUDY_DB_VERSION + 1);
            request.onsuccess = () => {
                request.result.close();
                resolve();
            };
            request.onerror = () => reject(request.error);
        });
        const store = createIndexedDbStudyStore({ indexedDB });
        await expect(store.read(TEST_STUDY_ID)).rejects.toMatchObject({
            name: "StudyStorageError",
            code: "unavailable",
        });
    });

    it("IndexedDB が無い環境では unavailable で失敗する", async () => {
        const original = globalThis.indexedDB;
        // @ts-expect-error テストのために IndexedDB の無い環境を模擬する。
        delete globalThis.indexedDB;
        try {
            const store = createIndexedDbStudyStore();
            const error = await store
                .transact(TEST_STUDY_ID, () => ({ study: stored(), result: undefined }))
                .catch((caught: unknown) => caught);
            expect(error).toBeInstanceOf(StudyStorageError);
            expect((error as StudyStorageError).code).toBe("unavailable");
            await expect(store.list()).rejects.toMatchObject({ code: "unavailable" });
        } finally {
            globalThis.indexedDB = original;
        }
    });

    it("容量不足は quota_exceeded、開けない場合は unavailable として伝える", async () => {
        const failing = (name: string): IDBFactory =>
            ({
                open() {
                    throw new DOMException("failed", name);
                },
            }) as unknown as IDBFactory;
        await expect(
            createIndexedDbStudyStore({ indexedDB: failing("QuotaExceededError") }).read("x"),
        ).rejects.toMatchObject({ code: "quota_exceeded" });
        await expect(
            createIndexedDbStudyStore({ indexedDB: failing("SecurityError") }).read("x"),
        ).rejects.toMatchObject({ code: "unavailable" });
    });
});
