import type { BookClient, RecentBook } from "@shogi/book-client";
import { useEffect, useState, useSyncExternalStore } from "react";
import { bookWorksOf } from "./bookWorks";

/** 前に開いた定跡の一覧と、開かずにできる操作。`revision` が変わったら読み直す。 */
export function useRecentBooks(client: BookClient, revision: unknown) {
    const { get, subscribe, storeRecent, save, clearResults } = bookWorksOf(client);
    const works = useSyncExternalStore(subscribe, get);
    const [books, setBooks] = useState<RecentBook[] | null>(null);
    const running = [...works].flatMap(([id, { state }]) => (state === "running" ? id : []));
    const runningKey = running.join(" ");

    useEffect(() => {
        let current = true;
        void client.recent().then((found) => {
            if (current) setBooks(found);
        });
        return () => {
            current = false;
        };
    }, [client, revision, runningKey]);

    /** 見えていたものと違うファイルなら、消さずに今の記録を返す。 */
    async function removeStored(book: RecentBook) {
        const left = await client.removeStored(book.id, book).catch(() => null);
        setBooks(await client.recent());
        return left;
    }

    /** 見えていたものから中身が変わっていれば、消さずに今の記録を返す。 */
    async function forget(book: RecentBook) {
        const left = await client.forget(book.id, book).catch(() => null);
        setBooks(await client.recent());
        return left;
    }

    return { books, works, store: storeRecent, save, clearResults, removeStored, forget };
}
