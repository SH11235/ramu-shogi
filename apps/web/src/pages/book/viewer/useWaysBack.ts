import { t } from "@shogi/i18n";
import { type WayBack, waysBack } from "../view";
import { useBookViewer } from "./context";

/** 帰り道のボタン。先のものほど優先して見せる。 */
export function useWaysBack() {
    const { view, actions } = useBookViewer();
    const ways: Record<WayBack, { label: string; onSelect: () => void }> = {
        origin: { label: t("bookPage.similar.back"), onSelect: () => actions.backToOrigin() },
        kifu: { label: t("bookPage.viewer.returnToKifu"), onSelect: actions.backToKifu },
        previous: { label: t("bookPage.viewer.previousLine"), onSelect: actions.previousLine },
    };
    return waysBack(view).map((way) => ways[way]);
}
