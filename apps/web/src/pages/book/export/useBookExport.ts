import { t } from "@shogi/i18n";
import { useBlocker } from "@tanstack/react-router";
import { useEffect, useEffectEvent, useSyncExternalStore } from "react";
import { losesAdditions } from "../added/entries";
import type { BookViewer } from "../viewer/context";
import { type ExportPhase, exportStoreOf, sameMoves } from "./exportStore";
import { failureView } from "./failure";
import { abandonExport, confirmLeave, isUnsaved, losesExport } from "./leave";

export interface BookExport {
    phase: ExportPhase;
    /** 書き出している間。メモリを空けるため、検討を止める。 */
    running: boolean;
    /** ⋯ に出す割合。書き出し中だけ。 */
    percent: number | null;
    /** できた定跡を、まだどこにも保存していない。 */
    unsaved: boolean;
    start(): void;
    cancel(): void;
    save(): void;
    cancelSave(): void;
    /** ダウンロードで渡した定跡を、保存できた。 */
    confirmSaved(): void;
    keep(): void;
    /** 保存した先・ブラウザに残した先から、書き出した定跡を開く。 */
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
    const busy = losesExport(phase) || losesAdditions(state.additions);

    const showPanel = () => actions.setPanel("export");

    const announce = useEffectEvent((settled: ExportPhase) => {
        if (view.panel === "export") return;
        if (settled.kind === "done") {
            // 保存していない間は表題の行か ⋯ に印が残るので、閲覧に重ねたままにしない。
            actions.notify({
                message: t("bookPage.export.made"),
                action: { label: t("bookPage.export.save"), onSelect: showPanel },
                until: "export",
            });
        }
        if (settled.kind === "failed") {
            actions.notify({
                message: t(failureView(settled.failure).text),
                action: { label: t("bookPage.export.title"), onSelect: showPanel },
                persistent: true,
                until: "export",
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
            action: {
                label: t("bookPage.export.again"),
                onSelect() {
                    showPanel();
                    void store.start();
                },
            },
            persistent: true,
            until: "export",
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
        unsaved: isUnsaved(phase),
        start: () => void store.start(),
        cancel: store.cancel,
        save: () => void store.save(),
        cancelSave: store.cancelSave,
        confirmSaved: store.confirmSaved,
        keep: () => void store.keep(),
        async open() {
            const source = await store.source();
            if (!source) return;
            const left = await store.carry(source);
            // 新しい定跡を、書き出しの欄を開いたまま始めない。
            actions.setPanel("moves");
            await actions.openBook(source, { keepView: true, left });
        },
    };
}
