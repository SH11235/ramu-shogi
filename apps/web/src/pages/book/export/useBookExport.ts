import { t } from "@shogi/i18n";
import { useBlocker } from "@tanstack/react-router";
import { useEffect, useEffectEvent, useSyncExternalStore } from "react";
import type { BookViewer } from "../viewer/context";
import { madeText } from "./command";
import { type ExportPhase, exportStoreOf, isOutdated, sameMoves } from "./exportStore";
import { failureView } from "./failure";
import { abandonExport, confirmLeave, isUnsaved, losesExport } from "./leave";

export interface BookExport {
    phase: ExportPhase;
    /** 書き出している間。メモリを空けるため、検討を止める。 */
    running: boolean;
    /** 書き出しの割合。書き出し中だけ。 */
    percent: number | null;
    /** できた定跡を、まだどこにも保存していない。 */
    unsaved: boolean;
    start(): void;
    cancel(): void;
    save(): void;
    /** 書き出した定跡を開く。保存した先から読めなければ、ブラウザに残して開く。 */
    open(): Promise<void>;
}

const IDLE: ExportPhase = { kind: "idle" };

/** URL の、開いている定跡の印。 */
const bookIn = ({ search }: { search: object }) => ("book" in search ? search.book : undefined);

/** 書き出しの状態。欄を閉じて閲覧に戻っても続くように、`BookViewer` に 1 つだけ置く。 */
export function useBookExport({
    client,
    book,
    state,
    view,
    actions,
}: Pick<BookViewer, "client" | "book" | "state" | "view" | "actions">): BookExport {
    const store = exportStoreOf(book, client);
    const latest = useSyncExternalStore(store.subscribe, store.get);
    const { groups } = state.additions;
    // 足した手を変えたら、前の失敗が同じように起きるとは限らない。
    const outdated =
        latest.kind === "failed" && latest.included !== null && !sameMoves(latest.included, groups);
    const phase = outdated ? IDLE : latest;

    const running = phase.kind === "running";
    const busy = losesExport(phase) || state.additions.unkept;

    const showPanel = () => actions.setPanel("added");
    const again = {
        label: t("bookPage.export.again"),
        onSelect() {
            showPanel();
            void store.start();
        },
    };

    const announce = useEffectEvent((settled: ExportPhase) => {
        if (view.panel === "added") return;
        if (settled.kind === "done") {
            // 保存していない間は表題の行か ⋯ に印が残るので、閲覧に重ねたままにしない。
            actions.notify({
                message: madeText(book),
                action: {
                    label: t("bookPage.export.save"),
                    onSelect() {
                        showPanel();
                        void store.save();
                    },
                },
                until: "added",
            });
        }
        if (settled.kind === "failed") {
            const { text, recovery } = failureView(settled.failure);
            actions.notify({
                message: t(text),
                action:
                    recovery === "again"
                        ? again
                        : { label: t("bookPage.export.showAdded"), onSelect: showPanel },
                persistent: true,
                until: "added",
            });
        }
    });
    useEffect(() => store.onSettled((settled) => announce(settled)), [store]);

    const announceUnfinished = useEffectEvent(() => {
        if (latest.kind !== "idle") return;
        store.markUnfinished();
        void client.dismissUnfinishedExport(book.id).catch(() => undefined);
        actions.notify({
            message: t("bookPage.export.failure.unfinished"),
            action: again,
            persistent: true,
            until: "added",
        });
    });
    useEffect(() => {
        let current = true;
        void client.recent().then((books) => {
            const unfinished = books.some(({ id, unfinishedExport }) => {
                return id === book.id && unfinishedExport;
            });
            if (current && unfinished) announceUnfinished();
        });
        return () => {
            current = false;
        };
    }, [client, book]);

    useBlocker({
        shouldBlockFn: async ({ current, next }) => {
            if (current.pathname === next.pathname && bookIn(current) === bookIn(next))
                return false;
            if (!(await confirmLeave(book))) return true;
            abandonExport(book);
            return false;
        },
        enableBeforeUnload: () => busy,
        disabled: !busy,
    });

    return {
        phase,
        running,
        percent: running ? phase.percent : null,
        // 変える前の定跡を、保存するように勧めない。
        unsaved: isUnsaved(phase) && !(phase.kind === "done" && isOutdated(phase, state)),
        start: () => void store.start(),
        cancel: store.cancel,
        save: () => void store.save(),
        async open() {
            const source = await store.source();
            if (!source) return;
            // 新しい定跡を、前の定跡の足した手の欄のまま始めない。
            actions.setPanel("moves");
            await actions.openBook(source, { keepView: true });
        },
    };
}
