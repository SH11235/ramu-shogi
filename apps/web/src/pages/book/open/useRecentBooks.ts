import type { BookClient, RecentBook, SeenPlace } from "@shogi/book-client";
import { useEffect, useState, useSyncExternalStore } from "react";
import { bookWorksOf } from "./bookWorks";
import { listedView } from "./text";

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

    /** 見ていた所 1 つだけを消す。 */
    async function forgetPlace(book: RecentBook, { id }: SeenPlace) {
        const isLast = book.last?.id === id;
        // 最後の所を消すと、前の所が代わりに出てくる。並べていない所は、出さずに一緒に消す。
        const gone = book.earlier.filter(
            (place) => place.id === id || (isLast && !listedView(place, book)),
        );
        const places = book.last && isLast ? [book.last, ...gone] : gone;
        await client.forgetPlaces(book.id, places).catch(() => undefined);
        setBooks(await client.recent());
    }

    return {
        books,
        works,
        store: storeRecent,
        save,
        clearResults,
        removeStored,
        forget,
        forgetPlace,
    };
}
