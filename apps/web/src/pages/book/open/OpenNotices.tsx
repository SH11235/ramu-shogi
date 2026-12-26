import { formatFileSize } from "@shogi/app-core";
import { type BookProgress, isBookError } from "@shogi/book-client";
import { t } from "@shogi/i18n";
import { BookNotice } from "@shogi/ui/components/book/BookNotice";
import { useEffect, useEffectEvent, useState } from "react";
import { useBookViewer } from "../viewer/context";
import type { AfterOpen } from "./afterOpen";

/** 知らせたもの。ブラウザの戻る・進むで同じ定跡へ戻ったときに、もう一度出さない。 */
const told = new WeakSet<AfterOpen>();

/**
 * 定跡を開いた後の、押すか × で閉じるまで残る知らせ。前の足した手の引き継ぎと、
 * ブラウザに残すかを 1 つずつ尋ねる。`hidden` は、ほかの知らせを出している間。
 */
export function OpenNotices({ hidden }: { hidden: boolean }) {
    const { book, after, view, actions } = useBookViewer();
    const { different, inherit, offersStore, given } = after;
    const [asksInherit, setAsksInherit] = useState(inherit !== null && !told.has(after));
    const [asksStore, setAsksStore] = useState(offersStore && !told.has(after));
    const [seen] = useState(view);
    // 見始めたら、残すかの問いは欄に重ねておかない。同じ操作は、前に開いた定跡の行にもある。
    if (asksStore && (view.line !== seen.line || view.ply !== seen.ply)) setAsksStore(false);
    /** 写している割合。閉じても写すのは続ける。 */
    const [storing, setStoring] = useState<number | null>(null);

    const tell = useEffectEvent(() => {
        // 引き継ぎを尋ねるときは、その知らせの中に書く。
        if (different && !inherit) actions.notify({ message: t("bookPage.open.differentFile") });
        if (given?.message) actions.notify({ message: given.message });
        if (given?.image) actions.openImage(given.image);
    });
    useEffect(() => {
        if (told.has(after)) return;
        told.add(after);
        tell();
    }, [after]);

    const tellFailure = (message: string, retry: () => Promise<void>) =>
        actions.notify({
            message,
            action: { label: t("bookPage.open.retry"), onSelect: () => void retry() },
            persistent: true,
        });

    async function bringOver(from: string) {
        try {
            await book.additions.inherit(from);
        } catch {
            tellFailure(t("bookPage.open.inheritFailed"), () => bringOver(from));
        }
    }

    async function store() {
        setStoring(0);
        const onProgress = ({ done, total }: BookProgress) =>
            setStoring((shown) =>
                shown === null || total === 0 ? shown : Math.floor((100 * done) / total),
            );
        try {
            await book.store(onProgress);
        } catch (error) {
            const full = isBookError(error) && error.code === "tooLittleStorage";
            tellFailure(
                t(full ? "bookPage.open.failure.storage" : "bookPage.open.storeFailed"),
                store,
            );
        }
        setStoring(null);
    }

    if (hidden) return null;
    if (inherit && asksInherit) {
        return (
            <BookNotice
                key="inherit"
                message={t("bookPage.open.differentFile")}
                action={{
                    label: t("bookPage.open.inherit", { n: inherit.moves }),
                    onSelect: () => void bringOver(inherit.from),
                }}
                persistent
                onDismiss={() => setAsksInherit(false)}
            />
        );
    }
    if (asksStore) {
        return (
            <BookNotice
                key="store"
                message=""
                action={{
                    label: t("bookPage.open.storeNow", { size: formatFileSize(book.bytes) }),
                    onSelect: () => void store(),
                }}
                persistent
                onDismiss={() => setAsksStore(false)}
            />
        );
    }
    if (storing === null) return null;
    return (
        <BookNotice
            key="storing"
            message={t("bookPage.open.storing", { n: storing })}
            persistent
            onDismiss={() => setStoring(null)}
        />
    );
}
