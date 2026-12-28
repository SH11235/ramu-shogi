import { t } from "@shogi/i18n";
import { useRouter } from "@tanstack/react-router";
import { viewName } from "../open/text";
import { SAMPLE_ID } from "../sample";
import { type BookView, backTarget, isAtFork, isOnPlaced, startsLoose } from "../view";
import { type BookViewer, useBookViewer } from "./context";

export interface WayBack {
    label: string;
    /** スマホの帯で、2 段に書くときの上の段。1 段で足りれば省く。 */
    name?: string;
    /** スマホの帯に書く言い方。 */
    short: string;
    onSelect: () => void;
}

/** 戻る先 `target` の名前と手数。 */
function targetText(
    view: BookView,
    target: BookView,
    book: BookViewer["book"],
): Omit<WayBack, "onSelect"> {
    const { from, line, opened, ply: n } = target;
    const short = t("bookPage.viewer.returnShort", { n });
    if (line === view.line) return { label: t("bookPage.viewer.returnToPly", { n }), short };
    const isKifu = opened.from === "kifu" && (from === "kifu" || from === "book");
    const isBook = from === "book" && book.id !== SAMPLE_ID;
    if (isKifu && isAtFork(view)) {
        return {
            label: t("bookPage.viewer.returnToRecord"),
            short: t("bookPage.viewer.returnToRecordShort"),
        };
    }
    // ファイルの名前は、押す所に書くには長い。
    const name = isKifu
        ? t("bookPage.viewer.recordShort")
        : isBook
          ? t("bookPage.open.title")
          : viewName(target, book);
    // 題と同じ名前なら、手数だけを言う。同じ名前が 2 度並ばない。
    if (!isKifu && target !== view.before && viewName(target, book) === viewName(view, book)) {
        return { label: t("bookPage.viewer.returnToPly", { n }), short };
    }
    // 続けて貼った局面は、前のも今のも同じ名前になる。
    if (target === view.before && viewName(target, book) === viewName(view, book)) {
        return {
            label: t("bookPage.viewer.returnToPrevious"),
            short: t("bookPage.viewer.returnToPreviousShort"),
        };
    }
    if (startsLoose(target) && n === line.startPly) {
        const label = t("bookPage.viewer.returnToStart", { name });
        return { label, short: label };
    }
    const label = isKifu
        ? t("bookPage.viewer.returnToKifu", { n })
        : t("bookPage.viewer.returnTo", { name, n });
    return { label, name, short };
}

/**
 * 戻る道。開いた手順から分かれていれば、分かれる前に見ていた局面へ。分かれずに、続きを押して何手も進んだ後は、
 * 進む前の手数へ。どちらでもなければ、これを開く前の画面へ。どれも無ければ、研究ノートか対局から来たときだけ、
 * そこへ。2 つを並べると、どちらが何を戻すのか分からなくなる。
 */
export function useWayBack(): WayBack | null {
    const { book, view, placing, actions } = useBookViewer();
    const { history } = useRouter();
    if (placing.found && isOnPlaced(view)) {
        return {
            label: t("bookPage.viewer.returnToFound"),
            short: t("bookPage.viewer.returnToFoundShort"),
            onSelect: actions.goBack,
        };
    }
    const target = backTarget(view);
    if (target) return { ...targetText(view, target, book), onSelect: actions.goBack };
    const from = history.location.state.bookOrigin;
    if (!from) return null;
    const label = t(from.screen === "study" ? "bookPage.viewer.toStudy" : "bookPage.viewer.toGame");
    return {
        label,
        short: label,
        onSelect: () => history.go(from.index - history.location.state.__TSR_index),
    };
}
