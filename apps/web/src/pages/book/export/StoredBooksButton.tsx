import { t } from "@shogi/i18n";
import { Button } from "@shogi/ui/primitives/button";
import { useEffect, useState } from "react";
import { useBookViewer } from "../viewer/context";

/** ブラウザに残した定跡があれば、消して空きを作れる一覧へ案内する。 */
export function StoredBooksButton() {
    const { client, actions } = useBookViewer();
    const [found, setFound] = useState(false);
    useEffect(() => {
        let current = true;
        void client.recent().then((books) => {
            if (current) setFound(books.some(({ stored }) => stored));
        });
        return () => {
            current = false;
        };
    }, [client]);
    if (!found) return null;
    return (
        <div className="border-b border-border px-3 py-2">
            <Button variant="outline" onClick={actions.closeBook}>
                {t("bookPage.export.showStored")}
            </Button>
        </div>
    );
}
