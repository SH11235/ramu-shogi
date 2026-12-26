import { t } from "@shogi/i18n";
import { BookNotice } from "@shogi/ui/components/book/BookNotice";
import { useState } from "react";
import { useBookViewer } from "../viewer/context";
import { useSaveAdded } from "./useSaveAdded";

/** 足した手をブラウザに残せなかった知らせ。閉じても、次に足した手を残せなければまた出す。 */
export function NotStoredNotice() {
    const { groups } = useBookViewer().state.additions;
    const save = useSaveAdded();
    const stamp = groups.map(({ id }) => id).join(" ");
    const [dismissed, setDismissed] = useState<string | null>(null);
    if (stamp === dismissed) return null;
    return (
        <BookNotice
            message={t("bookPage.added.notStored")}
            action={{ label: t("bookPage.open.saveFile"), onSelect: () => void save() }}
            persistent
            onDismiss={() => setDismissed(stamp)}
        />
    );
}
