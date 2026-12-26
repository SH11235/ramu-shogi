import type { BookSource } from "@shogi/book-client";
import { t } from "@shogi/i18n";
import { useBlocker } from "@tanstack/react-router";
import { useEffect, useEffectEvent, useSyncExternalStore } from "react";
import { pickBookFile } from "../open/pickFile";
import type { BookViewer } from "../viewer/context";
import { type ExportPhase, exportStoreOf, sameMoves } from "./exportStore";
import { failureView } from "./failure";
import { confirmLeaveExport, losesExport } from "./leave";

export interface BookExport {
    phase: ExportPhase;
    /** 書き出している間。メモリを空けるため、検討を止める。 */
    running: boolean;
    /** ⋯ に出す割合。書き出し中だけ。 */
    percent: number | null;
    start(): void;
    cancel(): void;
    save(): void;
    cancelSave(): void;
    keep(): void;
    /** 保存した先・端末に置いた先から、書き出した定跡を開く。 */
    open(): Promise<void>;
    /** ダウンロードで渡したファイルを選んでもらって開く。 */
    choose(): Promise<void>;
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
    const busy = losesExport(phase);

    const showPanel = () => actions.setPanel("export");

    const announce = useEffectEvent((settled: ExportPhase) => {
        if (view.panel === "export") return;
        if (settled.kind === "done") {
            actions.notify({
                message: t("bookPage.export.progress", { n: 100 }),
                action: { label: t("bookPage.export.save"), onSelect: showPanel },
                persistent: true,
            });
        }
        if (settled.kind === "failed") {
            actions.notify({
                message: t(failureView(settled.failure).text),
                action: { label: t("bookPage.export.title"), onSelect: showPanel },
                persistent: true,
            });
        }
    });
    useEffect(() => store.onSettled((settled) => announce(settled)), [store]);

    const announceUnfinished = useEffectEvent(() => {
        if (latest.kind !== "idle") return;
        store.markUnfinished();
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
        shouldBlockFn: async ({ current, next }) =>
            (current.pathname !== next.pathname || bookIn(current) !== bookIn(next)) &&
            !(await confirmLeaveExport(book)),
        enableBeforeUnload: () => busy,
        disabled: !busy,
    });

    async function openResult(source: BookSource, carries = true) {
        // 写せなくても、足した手は元の定跡に残っている。
        if (carries) await store.carry(source).catch(() => undefined);
        // 新しい定跡を、書き出しの欄を開いたまま始めない。
        actions.setPanel("moves");
        await actions.openBook(source, { keepView: true });
    }

    return {
        phase,
        running,
        percent: running ? phase.percent : null,
        start: () => void store.start(),
        cancel: store.cancel,
        save: () => void store.save(),
        cancelSave: store.cancelSave,
        keep: () => void store.keep(),
        async open() {
            const source = await store.source();
            if (source) await openResult(source);
        },
        async choose() {
            if (phase.kind !== "done") return;
            const picked = await pickBookFile();
            // 違うファイルを選んだときは、その定跡を開くだけにする。
            if (!picked) return;
            const same = picked.file.size === phase.result.file.size;
            await openResult({ kind: "file", ...picked }, same);
        },
    };
}
