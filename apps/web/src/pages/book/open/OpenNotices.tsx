import { formatFileSize } from "@shogi/app-core";
import { t } from "@shogi/i18n";
import { BookNotice } from "@shogi/ui/components/book/BookNotice";
import { useEffect, useEffectEvent, useState, useSyncExternalStore } from "react";
import { saveFailureOf, saveFailureText } from "../export/saveFailure";
import { chooseDestination, type Destination } from "../export/saveFile";
import { useBookViewer } from "../viewer/context";
import type { AfterOpen } from "./afterOpen";
import { bookWorksOf, workText } from "./bookWorks";

/** 知らせたもの。ブラウザの戻る・進むで同じ定跡へ戻ったときに、もう一度出さない。 */
const told = new WeakSet<AfterOpen>();

/**
 * 定跡を開いた後の、押すか × で閉じるまで残る知らせ。元の定跡に残った手、前の足した手の引き継ぎ、
 * 残せなかった切り出しの保存、ブラウザに残すかを 1 つずつ出す。`hidden` は、ほかの知らせか欄を出している間。
 */
export function OpenNotices({ hidden }: { hidden: boolean }) {
    const { client, book, after, view, failure, actions } = useBookViewer();
    const { different, inherit, left, unstored, offersStore, given } = after;
    const [showsLeft, setShowsLeft] = useState(left !== null && !told.has(after));
    const [asksInherit, setAsksInherit] = useState(inherit !== null && !told.has(after));
    const [asksSave, setAsksSave] = useState(unstored !== null && !told.has(after));
    const [asksStore, setAsksStore] = useState(offersStore && !told.has(after));
    const [seen] = useState(view);
    // 見始めたら、残すかの問いは欄に重ねておかない。同じ操作は、前に開いた定跡の行にもある。
    const moved = view.line !== seen.line || view.ply !== seen.ply;
    if (asksStore && (moved || failure !== null)) setAsksStore(false);
    const works = bookWorksOf(client);
    const work = useSyncExternalStore(works.subscribe, works.get).get(book.id);
    /** 閉じても、写すのは続ける。 */
    const [hidesStoring, setHidesStoring] = useState(false);

    const tell = useEffectEvent(() => {
        // 引き継ぎを尋ねるときは、その知らせの中に書く。
        if (different && !inherit) actions.notify({ message: t("bookPage.open.differentFile") });
        if (given?.message) actions.notify({ message: given.message, persistent: true });
        if (given?.image) actions.openImage(given.image);
    });
    useEffect(() => {
        if (told.has(after)) return;
        told.add(after);
        tell();
    }, [after]);

    const tellFailure = (message: string, retry?: () => Promise<void>) =>
        actions.notify({
            message,
            ...(retry && {
                action: { label: t("bookPage.open.retry"), onSelect: () => void retry() },
            }),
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
        setHidesStoring(false);
        const failed = await works.store(book);
        if (failed) tellFailure(failed.text, failed.retryable ? store : undefined);
    }

    async function save(file: File): Promise<void> {
        let destination: Destination | null = null;
        try {
            destination = await chooseDestination(file.name);
            if (!destination) return setAsksSave(true);
            await destination.write(file);
        } catch (error) {
            await destination?.discard();
            const reason = saveFailureText(await saveFailureOf(error, file), file.size);
            return tellFailure(reason, () => save(file));
        }
        const { handle } = destination;
        actions.notify({
            message: handle
                ? t("bookPage.export.savedAs", { name: handle.name })
                : t("bookPage.export.downloadStarted"),
        });
    }

    if (hidden) return null;
    if (left && showsLeft) {
        return (
            <BookNotice
                key="left"
                message={t("bookPage.open.leftBehind", { n: left.moves })}
                action={{
                    label: t("bookPage.open.toOriginal"),
                    onSelect: () => actions.returnTo(left.from),
                }}
                persistent
                onDismiss={() => setShowsLeft(false)}
            />
        );
    }
    if (inherit && asksInherit) {
        return (
            <BookNotice
                key="inherit"
                message={different ? t("bookPage.open.differentFile") : ""}
                action={{
                    label: t("bookPage.open.inherit", { n: inherit.moves }),
                    onSelect: () => void bringOver(inherit.from),
                }}
                persistent
                onDismiss={() => setAsksInherit(false)}
            />
        );
    }
    if (unstored && asksSave) {
        return (
            <BookNotice
                key="save"
                message={t("bookPage.open.storeFailed")}
                action={{
                    label: t("bookPage.open.saveFile"),
                    onSelect: () => void save(unstored),
                }}
                persistent
                onDismiss={() => setAsksSave(false)}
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
    if (work?.of !== "store" || work.state !== "running" || hidesStoring) return null;
    return (
        <BookNotice
            key="storing"
            message={workText(work)}
            persistent
            onDismiss={() => setHidesStoring(true)}
        />
    );
}
