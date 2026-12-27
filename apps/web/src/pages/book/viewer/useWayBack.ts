import { t } from "@shogi/i18n";
import { useRouter } from "@tanstack/react-router";
import { openingName } from "../open/text";
import { isSampleOpening, SAMPLE_ID } from "../sample";
import { isAway } from "../view";
import { useBookViewer } from "./context";

export interface WayBack {
    label: string;
    /** スマホの帯で、表題の右に収まる短い言い方。 */
    short: string;
    onSelect: () => void;
}

/**
 * 戻る道。開いた手順から分かれていれば、分かれた所へ。分かれていなければ、研究ノートか対局から
 * 来たときだけ、そこへ。2 つを並べると、どちらが何を戻すのか分からなくなる。
 */
export function useWayBack(): WayBack | null {
    const { book, view, actions } = useBookViewer();
    const { history } = useRouter();
    if (isAway(view)) {
        const { from, opening, ply: n } = view.opened;
        let label = t("bookPage.viewer.returnToLine");
        if (from === "kifu") {
            label = t("bookPage.viewer.returnToKifu", { n });
        } else if (from === "book" && book.id === SAMPLE_ID) {
            const name = openingName(isSampleOpening(opening) ? opening : undefined);
            label = t("bookPage.viewer.returnToOpening", { name, n });
        }
        const short = t("bookPage.viewer.returnShort", { n });
        return { label, short, onSelect: actions.backToOpened };
    }
    const from = history.location.state.bookOrigin;
    if (!from) return null;
    const label = t(from.screen === "study" ? "bookPage.viewer.toStudy" : "bookPage.viewer.toGame");
    return {
        label,
        short: label,
        onSelect: () => history.go(from.index - history.location.state.__TSR_index),
    };
}
