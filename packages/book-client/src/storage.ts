import { type DBSchema, type IDBPDatabase, openDB } from "idb";
import type { AddedGroup, RecentBook } from "./types";

const DATABASE = "ramu-book";
const VERSION = 1;

export interface BookRow extends Pick<RecentBook, "id" | "name" | "bytes" | "positions" | "last"> {
    fingerprint: string;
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
    /** 鍵は指紋。同じ中身なら、どの定跡からも使える。 */
    indexes: { key: string; value: Uint8Array };
    additions: { key: string; value: AdditionsRow };
    /** 書き出しの途中の印。 */
    exports: { key: string; value: { id: string } };
}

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
        /** 定跡の記録を全部消し、消す前の行を返す。 */
        async removeBook(id: string) {
            const tx = (await database()).transaction(
                ["books", "indexes", "additions", "exports"],
                "readwrite",
            );
            const books = tx.objectStore("books");
            const row = await books.get(id);
            await Promise.all([
                books.delete(id),
                tx.objectStore("additions").delete(id),
                tx.objectStore("exports").delete(id),
            ]);
            if (row && !(await books.index("fingerprint").getKey(row.fingerprint))) {
                await tx.objectStore("indexes").delete(row.fingerprint);
            }
            await tx.done;
            return row;
        },

        index: async (fingerprint: string) => (await database()).get("indexes", fingerprint),
        async putIndex(fingerprint: string, index: Uint8Array) {
            await (await database()).put("indexes", index, fingerprint);
        },

        additions: async (id: string) => (await database()).get("additions", id),
        allAdditions: async () => (await database()).getAll("additions"),
        /** 定跡の記録が無ければ保存せずに reject する。 */
        async putAdditions(row: AdditionsRow) {
            const tx = (await database()).transaction(["books", "additions"], "readwrite");
            const known = await tx.objectStore("books").getKey(row.id);
            if (known) await tx.objectStore("additions").put(row);
            await tx.done;
            if (!known) throw new Error("No book to keep the additions with");
        },

        unfinishedExports: async () => (await database()).getAllKeys("exports"),
        markExport: async (id: string) => void (await (await database()).put("exports", { id })),
        unmarkExport: async (id: string) => (await database()).delete("exports", id),
    };
}
