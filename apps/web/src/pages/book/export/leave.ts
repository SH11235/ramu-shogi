import type { OpenBook } from "@shogi/book-client";
import { t } from "@shogi/i18n";
import { confirmDialog } from "../../../components/AppDialogs";
import { losesAdditions } from "../added/entries";
import { type ExportPhase, openedStoreOf } from "./exportStore";

/** できた定跡が、どこかに残っていると分かっていない。 */
export const isUnsaved = (phase: ExportPhase) =>
    phase.kind === "done" && !phase.handle && phase.downloaded !== "sure" && phase.kept === null;

/** 定跡を閉じると、書き出しかできた定跡が失われる。 */
export const losesExport = (phase: ExportPhase) =>
    phase.kind === "running" ||
    isUnsaved(phase) ||
    (phase.kind === "done" && phase.saving !== null);

/** 失われるものの名前と、離れるとどうなるか。失われなければ null。 */
function losses(book: OpenBook): { title: string; description: string } | null {
    const phase = openedStoreOf(book)?.get();
    const exporting = phase !== undefined && losesExport(phase);
    if (losesAdditions(book.getState().additions)) {
        return {
            title: t("bookPage.added.notStored"),
            description: t(
                exporting ? "bookPage.export.leave.all" : "bookPage.export.leave.additions",
            ),
        };
    }
    if (!exporting) return null;
    if (phase.kind === "running") {
        return {
            title: t("bookPage.export.progress", { n: phase.percent }),
            description: t("bookPage.export.leave.running"),
        };
    }
    const unsure = phase.kind === "done" && phase.downloaded !== null;
    return {
        title: t(unsure ? "bookPage.export.leave.unsure" : "bookPage.export.leave.unsaved"),
        description: t(unsure ? "bookPage.export.leave.unsureLost" : "bookPage.export.leave.lost"),
    };
}

/**
 * 定跡を閉じる・別の定跡へ替える前に呼ぶ。足した手か書き出しが失われるときだけ尋ね、離れてよければ true。
 * 次の定跡を開けないこともあるので、ここでは止めない。
 */
export async function confirmLeave(book: OpenBook): Promise<boolean> {
    const lost = losses(book);
    if (!lost) return true;
    return confirmDialog({
        ...lost,
        actionLabel: t("bookPage.export.leave.leave"),
        // 「やめる」では、書き出しをやめるのか、離れるのをやめるのか分からない。
        cancelLabel: t("bookPage.export.leave.stay"),
        primary: "cancel",
        key: "leave-book",
    });
}

/** 定跡から離れたときに呼ぶ。書き出しか保存の途中なら止め、続けて離れるときに 2 度は尋ねない。 */
export const abandonExport = (book: OpenBook) => openedStoreOf(book)?.cancel();
