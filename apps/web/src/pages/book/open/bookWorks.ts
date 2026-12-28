import {
    type BookClient,
    type BookProgress,
    isBookError,
    type OpenBook,
    type RecentBook,
} from "@shogi/book-client";
import { t } from "@shogi/i18n";
import { saveFailureOf, saveFailureText } from "../export/saveFailure";
import { chooseDestination } from "../export/saveFile";
import type { PickedFile } from "./pickFile";
import { bookFileName } from "./text";

interface RunningWork {
    state: "running";
    progress: BookProgress | null;
    /** やり直しているなら、その前の失敗。 */
    failed: BookWorkFailure | null;
}

/** 定跡をブラウザに残す・ファイルに保存する仕事の、進みと結果。 */
export type BookWork = { of: "store" | "save" } & (
    | RunningWork
    | { state: "done"; text: string }
    | BookWorkFailure
);

export interface BookWorkFailure {
    state: "failed";
    text: string;
    /** やり直せば、うまくいくことがある。 */
    retryable: boolean;
}

/** `ブラウザに残しています 25%`。 */
export function workText({ of, progress }: BookWork & RunningWork): string {
    const n = progress?.total ? Math.floor((100 * progress.done) / progress.total) : 0;
    return of === "store" ? t("bookPage.open.storing", { n }) : t("bookPage.open.saving", { n });
}

type Report = (progress: BookProgress) => void;
/** 済んだこと・失敗を書くならその中身。書くことが無ければ null。 */
type Outcome = { state: "done"; text: string } | BookWorkFailure | null;

const failed = (text: string, retryable = true): BookWorkFailure => ({
    state: "failed",
    text,
    retryable,
});

async function storeBook(book: OpenBook, report: Report): Promise<BookWorkFailure | null> {
    try {
        await book.store(report);
        return null;
    } catch (error) {
        return storeFailure(error);
    }
}

function storeFailure(error: unknown): BookWorkFailure {
    const code = isBookError(error) ? error.code : null;
    if (code === "replaced") return failed(t("bookPage.open.failure.replaced"), false);
    const full = code === "tooLittleStorage";
    return failed(t(full ? "bookPage.open.failure.storage" : "bookPage.open.storeFailed"));
}

function createBookWorks(client: BookClient) {
    let works: ReadonlyMap<string, BookWork> = new Map();
    const listeners = new Set<() => void>();

    function set(id: string, work: BookWork | null) {
        const next = new Map(works);
        if (work) next.set(id, work);
        else next.delete(id);
        works = next;
        for (const listener of [...listeners]) listener();
    }

    /** 1 つの定跡に、同時に 1 つだけ行う。 */
    async function run<T extends Outcome>(
        id: string,
        of: BookWork["of"],
        task: (report: Report) => Promise<T>,
    ): Promise<T | null> {
        const before = works.get(id);
        if (before?.state === "running") return null;
        const failed = before?.state === "failed" ? before : null;
        const report = (progress: BookProgress | null) =>
            set(id, { of, state: "running", progress, failed });
        report(null);
        const outcome = await task(report);
        set(id, outcome && { of, ...outcome });
        return outcome;
    }

    return {
        get: () => works,
        subscribe(listener: () => void) {
            listeners.add(listener);
            return () => void listeners.delete(listener);
        },

        /** 開いている定跡をブラウザに残す。 */
        store: (book: OpenBook) => run(book.id, "store", (report) => storeBook(book, report)),

        /** 開かずにブラウザに残す。`picked` は、選び直してもらったファイル。 */
        storeRecent: ({ id }: RecentBook, picked?: PickedFile) =>
            run(id, "store", async (report) => {
                try {
                    const book = await client.open({ kind: "recent", id, ...picked });
                    try {
                        if (book.id !== id) return failed(t("bookPage.open.differentFile"));
                        const failure = await storeBook(book, report);
                        return failure ?? { state: "done", text: t("bookPage.open.stored") };
                    } finally {
                        book.close();
                    }
                } catch (error) {
                    return storeFailure(error);
                }
            }),

        /** ブラウザに残した定跡を、ファイルとして取り出す。 */
        save: (book: RecentBook) =>
            run(book.id, "save", async (report) => {
                const { id, bytes: total } = book;
                let file: File | null = null;
                try {
                    file = await client.storedFile(id);
                    const destination = await chooseDestination(bookFileName(book));
                    if (!destination) return null;
                    try {
                        await destination.write(file, (percent) =>
                            report({ done: (percent / 100) * total, total }),
                        );
                    } catch (error) {
                        await destination.discard();
                        throw error;
                    }
                    // ダウンロードで渡したときは、保存できたか分からない。
                    const saved = destination.handle ? "saved" : "downloadStarted";
                    return { state: "done", text: t(`bookPage.export.${saved}`) };
                } catch (error) {
                    const failure = await saveFailureOf(error, file);
                    return failed(saveFailureText(failure === "lost" ? "other" : failure, total));
                }
            }),

        /** 見終えた結果をしまう。 */
        clearResults() {
            for (const [id, { state }] of works) if (state !== "running") set(id, null);
        },
    };
}

/** 画面を移っても仕事は続くので、進みと結果は画面の外に置く。 */
const created = new WeakMap<BookClient, ReturnType<typeof createBookWorks>>();

export function bookWorksOf(client: BookClient) {
    const works = created.get(client) ?? createBookWorks(client);
    created.set(client, works);
    return works;
}
