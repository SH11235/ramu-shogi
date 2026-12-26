import { t } from "@shogi/i18n";
import { useRouter } from "@tanstack/react-router";

/** 研究ノートか対局から来たとき、そこへ 1 回で戻る操作。直接開いたときは null。 */
export function useCameFrom() {
    const { history } = useRouter();
    const from = history.location.state.bookOrigin;
    if (!from) return null;
    return {
        label: t(from.screen === "study" ? "bookPage.viewer.toStudy" : "bookPage.viewer.toGame"),
        onClick: () => history.go(from.index - history.location.state.__TSR_index),
    };
}
