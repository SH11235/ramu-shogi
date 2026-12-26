import type { OpenBook } from "@shogi/book-client";
import { t } from "@shogi/i18n";
import { confirmDialog, dismissDialog } from "../../../components/AppDialogs";
import { type ExportPhase, openedStoreOf } from "./exportStore";

/** できた定跡が、どこかに残っていると分かっていない。 */
export const isUnsaved = (phase: ExportPhase) =>
    phase.kind === "done" && !phase.handle && phase.downloaded !== "sure" && phase.kept === null;

/** 定跡を閉じると、書き出しかできた定跡が失われる。 */
export const losesExport = (phase: ExportPhase) =>
    phase.kind === "running" ||
    isUnsaved(phase) ||
    (phase.kind === "done" && phase.saving !== null);

interface Losses {
    /** 失われるものごとの印。 */
    marks: string[];
    title: string;
    /** 離れるとどうなるか。 */
    description: string;
}

const NOTHING: Losses = { marks: [], title: "", description: "" };

function exportLosses(phase: ExportPhase | undefined): Losses {
    if (!phase || !losesExport(phase)) return NOTHING;
    if (phase.kind === "running") {
        return {
            marks: ["running"],
            title: t("bookPage.export.progress", { n: phase.percent }),
            description: t("bookPage.export.leave.running"),
        };
    }
    // 保存の途中で離れても書き終えるが、うまくいったかは見届けられない。
    if (phase.kind === "done" && (phase.downloaded !== null || phase.saving !== null)) {
        return {
            marks: ["unsure"],
            title: t("bookPage.export.leave.unsure"),
            description: t("bookPage.export.leave.unsureLost"),
        };
    }
    return {
        marks: ["unsaved"],
        title: t("bookPage.export.leave.unsaved"),
        description: t("bookPage.export.leave.lost"),
    };
}

/** いま離れると失われるもの。 */
function losses(book: OpenBook): Losses {
    const exported = exportLosses(openedStoreOf(book)?.get());
    const { unkept, groups } = book.getState().additions;
    if (!unkept) return exported;
    const { length } = exported.marks;
    return {
        marks: [...exported.marks, `added ${groups.map(({ id }) => id).join(" ")}`],
        title: t("bookPage.added.notStored"),
        description: t(length ? "bookPage.export.leave.all" : "bookPage.export.leave.additions"),
    };
}

const KEY = "leave-book";

/** 尋ねる。答えを待つ間に失われるものが替わったら、取り下げて null。 */
async function ask(book: OpenBook, { marks, title, description }: Losses): Promise<boolean | null> {
    let isStale = false;
    const check = () => {
        if (losses(book).marks.join() === marks.join()) return;
        isStale = true;
        dismissDialog(KEY);
    };
    const unsubscribe = [book.subscribe(check), openedStoreOf(book)?.subscribe(check)];
    const answer = await confirmDialog({
        title,
        description,
        actionLabel: t("bookPage.export.leave.leave"),
        // 「やめる」では、書き出しをやめるのか、離れるのをやめるのか分からない。
        cancelLabel: t("bookPage.export.leave.stay"),
        primary: "cancel",
        key: KEY,
    });
    for (const stop of unsubscribe) stop?.();
    return isStale ? null : answer;
}

/** 最後に離れてよいと答えたときの、失ってよいものの印。 */
const agreements = new WeakMap<OpenBook, readonly string[]>();

/** 前の画面へ離れても、別の定跡に替えるまで定跡は開いたままなので、替えるときは、離れたときの答えを使う。 */
export const agreedOn = (book: OpenBook) => agreements.get(book) ?? [];

/**
 * 定跡を閉じる・別の定跡へ替える前に呼ぶ。足した手か書き出しが失われるときだけ尋ね、離れてよければ、
 * 失ってよいと確かめたものの印。とどまるなら null。
 * 次の定跡を開くまで待つ間にも失うものは増えるので、替える直前に、前の印を `agreed` に渡してもう一度呼ぶ。
 * 開けないこともあるので、ここでは止めない。
 */
export async function confirmLeave(
    book: OpenBook,
    agreed: readonly string[] = [],
): Promise<readonly string[] | null> {
    let lost = losses(book);
    while (lost.marks.some((mark) => !agreed.includes(mark))) {
        const answer = await ask(book, lost);
        if (answer === false) return null;
        if (answer) break;
        lost = losses(book);
    }
    agreements.set(book, lost.marks);
    return lost.marks;
}

/** 定跡から離れたときに呼ぶ。書き出しの途中なら止め、続けて離れるときに 2 度は尋ねない。 */
export const abandonExport = (book: OpenBook) => openedStoreOf(book)?.cancel();
