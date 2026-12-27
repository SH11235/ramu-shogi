import { t } from "@shogi/i18n";
import { useRouter } from "@tanstack/react-router";
import { openingName } from "../open/text";
import { isSampleOpening, SAMPLE_ID } from "../sample";
import { isAway } from "../view";
import { useBookViewer } from "./context";

export interface WayBack {
    label: string;
    onSelect: () => void;
}

/**
 * 戻る道。開いた手順から分かれていれば、分かれた所へ。分かれていなければ、研究ノートか対局から
 * 来たときだけ、そこへ。2 つを並べると、どちらが何を戻すのか分からなくなる。
 */
export function useWayBack(): WayBack | null {
    const { book, view, layout, actions } = useBookViewer();
    const { history } = useRouter();
    if (isAway(view)) {
        const { from, opening, ply: n } = view.opened;
        const phone = layout.kind === "phone";
        let label = t("bookPage.viewer.returnToLine");
        if (from === "kifu") {
            label = phone
                ? t("bookPage.viewer.returnToName", { name: t("bookPage.moves.played"), n })
                : t("bookPage.viewer.returnToKifu", { n });
        } else if (from === "book" && book.id === SAMPLE_ID) {
            const name = openingName(isSampleOpening(opening) ? opening : undefined);
            label = phone
                ? t("bookPage.viewer.returnToName", { name, n })
                : t("bookPage.viewer.returnToOpening", { name, n });
        }
        return { label, onSelect: actions.backToOpened };
    }
    const from = history.location.state.bookOrigin;
    if (!from) return null;
    return {
        label: t(from.screen === "study" ? "bookPage.viewer.toStudy" : "bookPage.viewer.toGame"),
        onSelect: () => history.go(from.index - history.location.state.__TSR_index),
    };
}
