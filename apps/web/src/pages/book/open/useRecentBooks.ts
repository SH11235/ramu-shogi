import {
    type BookClient,
    type BookProgress,
    isBookError,
    type RecentBook,
} from "@shogi/book-client";
import { t } from "@shogi/i18n";
import { useEffect, useState } from "react";
import { saveFailureOf, saveFailureText } from "../export/saveFailure";
import { chooseDestination } from "../export/saveFile";
import type { PickedFile } from "./pickFile";
import { bookFileName } from "./text";

/** 開かずに行う、ブラウザに残す・ファイルに保存する仕事の進みと結果。 */
interface RowWork {
    id: string;
    of: "store" | "save";
    /** 行っている間だけ。 */
    progress: BookProgress | null;
    state: "running" | "done" | "failed";
    /** 失敗した理由か、保存した結果。 */
    text: string;
}

/** 前に開いた定跡の一覧と、開かずにできる操作。`revision` が変わったら読み直す。 */
export function useRecentBooks(client: BookClient, revision: unknown) {
    const [books, setBooks] = useState<RecentBook[] | null>(null);
    const [work, setWork] = useState<RowWork | null>(null);

    useEffect(() => {
        let current = true;
        void client.recent().then((found) => {
            if (current) setBooks(found);
        });
        return () => {
            current = false;
        };
    }, [client, revision]);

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

    /** `picked` は、選び直してもらったファイル。 */
    async function store({ id }: RecentBook, picked?: PickedFile) {
        const now: RowWork = { id, of: "store", progress: null, state: "running", text: "" };
        const fail = (text: string) => setWork({ ...now, state: "failed", text });
        setWork(now);
        try {
            const book = await client.open({ kind: "recent", id, ...picked });
            try {
                if (book.id === id) {
                    await book.store((progress) => setWork({ ...now, progress }));
                    setWork(null);
                } else fail(t("bookPage.open.differentFile"));
            } finally {
                book.close();
            }
        } catch (error) {
            const full = isBookError(error) && error.code === "tooLittleStorage";
            fail(t(full ? "bookPage.open.failure.storage" : "bookPage.open.storeFailed"));
        }
        setBooks(await client.recent());
    }

    /** ブラウザに残した定跡を、ファイルとして取り出す。 */
    async function save(book: RecentBook) {
        const { id, bytes: total } = book;
        const now: RowWork = { id, of: "save", progress: null, state: "running", text: "" };
        const destination = await chooseDestination(bookFileName(book));
        if (!destination) return;
        setWork(now);
        let file: File | null = null;
        try {
            file = await client.storedFile(id);
            await destination.write(file, {
                onProgress: (percent) =>
                    setWork({ ...now, progress: { done: (percent / 100) * total, total } }),
            });
            // ダウンロードで渡したときは、保存できたか分からない。
            const saved = destination.handle ? "saved" : "downloadStarted";
            setWork({ ...now, state: "done", text: t(`bookPage.export.${saved}`) });
        } catch (error) {
            await destination.discard();
            const failure = await saveFailureOf(error, file);
            const text = saveFailureText(failure === "lost" ? "other" : failure, total);
            setWork({ ...now, state: "failed", text });
        }
    }

    return {
        books,
        work,
        store,
        save,
        removeStored,
        forget,
    };
}
