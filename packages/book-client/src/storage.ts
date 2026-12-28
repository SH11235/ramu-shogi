import { type DBSchema, type IDBPDatabase, type IDBPTransaction, openDB } from "idb";
import type { AddedGroup, BookLine, RecentBook, SeenPlace } from "./types";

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
    earlier?: SeenPlace[];
}

/** 前に見ていた、印のある所を残す数。 */
const EARLIER = 20;

const isSameLine = (a: BookLine, b: BookLine) =>
    a.start === b.start && a.startPly === b.startPly && a.moves.join() === b.moves.join();

/** `last` より前の所。同じ棋譜を渡し直したときは、前の分を残さない。 */
function earlierOf({ last, earlier = [] }: BookRow, now: SeenPlace): SeenPlace[] {
    const kept = [...(last?.id ? [last] : []), ...earlier].filter(
        ({ id, line }) => id !== now.id && !(now.id && isSameLine(line, now.line)),
    );
    return kept.slice(0, EARLIER);
}

export interface AdditionsRow {
    id: string;
    groups: AddedGroup[];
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

    /** 今の行を読み直して書き換え、前の行と書いた行を返す。間に入ったほかの書き込みを失わない。 */
    async function rewriteBook<Next extends BookRow | null>(
        id: string,
        change: (now: BookRow | undefined) => Next,
    ) {
        const tx = (await database()).transaction("books", "readwrite");
        const before = await tx.store.get(id);
        const after = change(before);
        await Promise.all([after && tx.store.put(after), tx.done]);
        return { before, after };
    }

    return {
        book: async (id: string) => (await database()).get("books", id),
        books: async () => (await database()).getAll("books"),
        async booksWith(fingerprint: string) {
            return (await database()).getAllFromIndex("books", "fingerprint", fingerprint);
        },
        /** `rowFrom` が今の行から作った行を書く。 */
        putBook: (id: string, rowFrom: (now: BookRow | undefined) => BookRow) =>
            rewriteBook(id, rowFrom).catch(() =>
                // ハンドルを保存できないブラウザがある。
                rewriteBook(id, (now) => ({ ...rowFrom(now), handle: null })),
            ),
        /**
         * 記録がある定跡だけを書き換え、書いたかを返す。一覧から消した後の書き込みで、行を作り直さない。
         * 今の行を `agrees` が断れば書かない。
         */
        async patchBook(
            id: string,
            patch: Partial<Omit<BookRow, "id">>,
            agrees: (now: BookRow) => boolean = () => true,
        ) {
            const { after } = await rewriteBook(id, (now) =>
                now && agrees(now) ? { ...now, ...patch } : null,
            );
            return after !== null;
        },
        async rememberPlace(id: string, place: SeenPlace) {
            const last = { ...place, seenAt: Date.now() };
            await rewriteBook(id, (now) =>
                now ? { ...now, last, earlier: earlierOf(now, place) } : null,
            );
        },
        async forgetPlaces(id: string, gone: readonly SeenPlace[]) {
            // 時刻まで比べる。消すと決めた後に見始めた所は残す。
            const isGone = (place: SeenPlace) =>
                gone.some(({ id, seenAt }) => id === place.id && seenAt === place.seenAt);
            await rewriteBook(id, (now) => {
                if (!now) return null;
                const seen = [...(now.last ? [now.last] : []), ...(now.earlier ?? [])];
                const [last = null, ...earlier] = seen.filter((place) => !isGone(place));
                return { ...now, last, earlier };
            });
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
