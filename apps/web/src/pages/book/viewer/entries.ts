import { t } from "@shogi/i18n";
import { useGive } from "../give/context";
import { useSimilarAsk } from "../similar/ask";
import { useBookViewer } from "./context";

/** 局面を渡す入口。幅の広い画面では表題の行のボタン、ほかは「探す」と ⋯ の項目になる。 */
export interface BookEntry {
    id: "paste" | "image" | "place" | "similar";
    label: string;
    usageAction?: string;
    onSelect: () => void;
}

/** 並びが、出す順。幅 1160px 未満では先頭の 2 つだけを表題の行に出す。 */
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
