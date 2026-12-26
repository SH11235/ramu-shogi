import { type DBSchema, type IDBPDatabase, type IDBPTransaction, openDB } from "idb";
import type { AddedGroup, RecentBook } from "./types";

const DATABASE = "ramu-book";
const VERSION = 1;

export interface BookRow extends Pick<RecentBook, "id" | "name" | "bytes" | "positions" | "last"> {
    fingerprint: string;
    /** 元のファイルの更新時刻。端末の中の写しのものではない。元のファイルが無ければ null。 */
    modifiedAt: number | null;
    openedAt: number;
    handle: FileSystemFileHandle | null;
    /** 端末の中に写したファイルの名前。 */
    stored: string | null;
    /** 見本の定跡の取得元。 */
    url: string | null;
}

export interface AdditionsRow {
    id: string;
    groups: AddedGroup[];
    savedToFileAt: number | null;
}

interface Schema extends DBSchema {
    books: { key: string; value: BookRow; indexes: { fingerprint: string } };
    /** 鍵は定跡の印。`revision` は、索引を作ったときの中身の印。 */
    indexes: { key: string; value: { revision: string; bytes: Uint8Array } };
    additions: { key: string; value: AdditionsRow };
    /** 書き出しの途中の印。 */
    exports: { key: string; value: { id: string } };
}

type WithBook = IDBPTransaction<Schema, ("books" | "indexes" | "additions")[], "readwrite">;

export type BookStorage = ReturnType<typeof createStorage>;

/** 端末の中の記録。どれも、IndexedDB が使えなければ reject する。 */
export function createStorage() {
    let connection: Promise<IDBPDatabase<Schema>> | undefined;

    function database() {
        connection ??= openDB<Schema>(DATABASE, VERSION, {
            upgrade(db) {
                db.createObjectStore("books", { keyPath: "id" }).createIndex(
                    "fingerprint",
                    "fingerprint",
                );
                db.createObjectStore("indexes");
                db.createObjectStore("additions", { keyPath: "id" });
                db.createObjectStore("exports", { keyPath: "id" });
            },
            // ほかのタブが版を上げるのを妨げない。
            blocking(_current, _blocked, event) {
                (event.target as IDBDatabase).close();
                connection = undefined;
            },
            terminated() {
                connection = undefined;
            },
        }).catch((error) => {
            connection = undefined;
            throw error;
        });
        return connection;
    }

    /** 定跡の記録があるときだけ書き、書いたかを返す。一覧から消した定跡のものを、後から残さない。 */
    async function putWithBook(id: string, put: (tx: WithBook) => Promise<unknown>) {
        const tx = (await database()).transaction(["books", "indexes", "additions"], "readwrite");
        const known = await tx.objectStore("books").getKey(id);
        if (known) await put(tx);
        await tx.done;
        return known !== undefined;
    }

    return {
        book: async (id: string) => (await database()).get("books", id),
        books: async () => (await database()).getAll("books"),
        async booksWith(fingerprint: string) {
            return (await database()).getAllFromIndex("books", "fingerprint", fingerprint);
        },
        async putBook(row: BookRow) {
            const db = await database();
            try {
                await db.put("books", row);
            } catch (error) {
                // ハンドルを保存できないブラウザがある。
                if (!row.handle) throw error;
                await db.put("books", { ...row, handle: null });
            }
        },
        /** 記録がある定跡だけを書き換える。一覧から消した後の書き込みで、行を作り直さない。 */
        async patchBook(id: string, patch: Partial<Omit<BookRow, "id">>) {
            const tx = (await database()).transaction("books", "readwrite");
            const row = await tx.store.get(id);
            if (row) await tx.store.put({ ...row, ...patch });
            await tx.done;
            return row !== undefined;
        },
        /** 定跡の記録を全部消し、端末に写してあったファイルの名前を返す。`agrees` が断れば、消さずに null。 */
        async removeBook(id: string, agrees: (row: BookRow, groups: AddedGroup[]) => boolean) {
            const tx = (await database()).transaction(
                ["books", "indexes", "additions", "exports"],
                "readwrite",
            );
            const row = await tx.objectStore("books").get(id);
            const added = await tx.objectStore("additions").get(id);
            const agreed = !row || agrees(row, added?.groups ?? []);
            if (agreed) {
                await Promise.all(
                    Array.from(tx.objectStoreNames, (name) => tx.objectStore(name).delete(id)),
                );
            }
            await tx.done;
            return agreed ? { stored: row?.stored ?? null } : null;
        },

        /** `revision` の中身から作った索引。 */
        async index(id: string, revision: string) {
            const found = await (await database()).get("indexes", id);
            return found?.revision === revision ? found.bytes : null;
        },
        async putIndex(id: string, revision: string, bytes: Uint8Array) {
            await putWithBook(id, (tx) => tx.objectStore("indexes").put({ revision, bytes }, id));
        },

        additions: async (id: string) => (await database()).get("additions", id),
        allAdditions: async () => (await database()).getAll("additions"),
        putAdditions: (row: AdditionsRow) =>
            putWithBook(row.id, (tx) => tx.objectStore("additions").put(row)),

        unfinishedExports: async () => (await database()).getAllKeys("exports"),
        markExport: async (id: string) => void (await (await database()).put("exports", { id })),
        unmarkExport: async (id: string) => (await database()).delete("exports", id),
    };
}
