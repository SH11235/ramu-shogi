import type { OpenBook } from "@shogi/book-client";
import { t } from "@shogi/i18n";
import { confirmDialog } from "../../../components/AppDialogs";
import { type ExportPhase, openedStoreOf } from "./exportStore";

/** できた定跡を、まだどこにも渡していない。 */
export const isUnsaved = (phase: ExportPhase) =>
    phase.kind === "done" && !phase.handle && !phase.downloaded && phase.kept === null;

/** 定跡を閉じると、書き出しかできた定跡が失われる。 */
export const losesExport = (phase: ExportPhase) =>
    phase.kind === "running" ||
    isUnsaved(phase) ||
    (phase.kind === "done" && phase.saving !== null);

/**
 * 定跡を閉じる・別の定跡へ替える前に呼ぶ。書き出しが失われるときだけ尋ね、離れてよければ true。
 */
export async function confirmLeaveExport(book: OpenBook): Promise<boolean> {
    const store = openedStoreOf(book);
    const phase = store?.get();
    if (!store || !phase || !losesExport(phase)) return true;
    const running = phase.kind === "running";
    const leaves = await confirmDialog({
        title: running
            ? t("bookPage.export.progress", { n: phase.percent })
            : t("bookPage.export.leave.unsaved"),
        description: running ? t("bookPage.export.leave.running") : undefined,
        actionLabel: t("bookPage.export.leave.leave"),
        // 「やめる」では、書き出しをやめるのか、離れるのをやめるのか分からない。
        cancelLabel: t("bookPage.export.leave.stay"),
        primary: "cancel",
        key: "leave-book-export",
    });
    // 開く前の画面へ離れただけでは定跡は閉じないので、伝えたとおりに止める。
    if (leaves && store.get().kind === "running") store.cancel();
    return leaves;
}
