import { t } from "@shogi/i18n";
import { useGive } from "../give/context";
import { useSimilarAsk } from "../similar/ask";
import { useBookViewer } from "./context";
import type { MenuItem } from "./MenuList";

/** 「局面を探す」の中身。並びが、出す順。 */
export function useBookEntries(): MenuItem[] {
    const { actions } = useBookViewer();
    const give = useGive();
    const similar = useSimilarAsk();
    return [
        {
            label: t("bookPage.give.paste"),
            usageAction: "book.give_kifu",
            onSelect: () => void give.paste(),
        },
        {
            label: t("bookPage.give.image"),
            note:
                import.meta.env.VITE_BOARD_REVIEW === "true"
                    ? t("bookPage.give.reviewNote")
                    : t("bookPage.give.imageNote"),
            usageAction: "book.give_image",
            onSelect: () => void give.chooseImage(),
        },
        {
            label: t("bookPage.give.place"),
            onSelect: () => actions.setPanel("place"),
        },
        {
            label: t("bookPage.give.similar"),
            usageAction: "book.similar",
            onSelect: similar.ask,
        },
    ];
}
