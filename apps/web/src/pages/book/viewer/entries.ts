import { t } from "@shogi/i18n";
import { useGive } from "../give/context";
import { useSimilarAsk } from "../similar/ask";
import { useBookViewer } from "./context";

/** 局面を渡す入口。 */
export interface BookEntry {
    id: "paste" | "image" | "place" | "similar";
    label: string;
    usageAction?: string;
    onSelect: () => void;
}

/** 「局面を探す」の中身。並びが、出す順。 */
export function useBookEntries(): BookEntry[] {
    const { actions } = useBookViewer();
    const give = useGive();
    const similar = useSimilarAsk();
    return [
        {
            id: "paste",
            label: t("bookPage.give.paste"),
            usageAction: "book.give_kifu",
            onSelect: () => void give.paste(),
        },
        {
            id: "image",
            label: t("bookPage.give.image"),
            usageAction: "book.give_image",
            onSelect: () => void give.chooseImage(),
        },
        {
            id: "place",
            label: t("bookPage.give.place"),
            onSelect: () => actions.setPanel("place"),
        },
        {
            id: "similar",
            label: t("bookPage.give.similar"),
            usageAction: "book.similar",
            onSelect: similar.ask,
        },
    ];
}
