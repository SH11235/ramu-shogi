import {
    type BookClient,
    type BookProgress,
    isBookError,
    type RecentBook,
} from "@shogi/book-client";
import { t } from "@shogi/i18n";
import { useEffect, useState } from "react";

/** 前に開いた定跡の一覧と、開かずにできる操作。`revision` が変わったら読み直す。 */
export function useRecentBooks(client: BookClient, revision: unknown) {
    const [books, setBooks] = useState<RecentBook[] | null>(null);
    const [storing, setStoring] = useState<{ id: string; progress: BookProgress | null } | null>(
        null,
    );
    const [storeFailure, setStoreFailure] = useState<{ id: string; text: string } | null>(null);

    useEffect(() => {
        let current = true;
        void client.recent().then((found) => {
            if (current) setBooks(found);
        });
        return () => {
            current = false;
        };
    }, [client, revision]);

    async function change(action: Promise<void>) {
        await action.catch(() => undefined);
        setBooks(await client.recent());
    }

    /** `file` は、選び直してもらったファイル。 */
    async function store({ id }: RecentBook, file?: File) {
        setStoreFailure(null);
        setStoring({ id, progress: null });
        try {
            const book = await client.open({ kind: "recent", id, file });
            try {
                if (book.id === id) await book.store((progress) => setStoring({ id, progress }));
                else setStoreFailure({ id, text: t("bookPage.open.differentFile") });
            } finally {
                book.close();
            }
        } catch (error) {
            const full = isBookError(error) && error.code === "tooLittleStorage";
            setStoreFailure({
                id,
                text: full ? t("bookPage.open.failure.storage") : t("bookPage.open.storeFailed"),
            });
        }
        setStoring(null);
        setBooks(await client.recent());
    }

    return {
        books,
        storing,
        storeFailure,
        store,
        removeStored: (id: string) => change(client.removeStored(id)),
        forget: (id: string) => change(client.forget(id)),
    };
}
