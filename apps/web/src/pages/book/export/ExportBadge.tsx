import { t } from "@shogi/i18n";
import { Button } from "@shogi/ui/primitives/button";
import type { BookExport } from "./useBookExport";

interface ExportBadgeProps {
    exporting: Pick<BookExport, "unsaved" | "percent">;
    /** 書き出しの欄へ戻る。 */
    onOpen: () => void;
}

/** 表題の行の `書き出し 40%`。できた定跡をまだ保存していない間も、戻れるように残す。 */
export function ExportBadge({ exporting: { unsaved, percent }, onOpen }: ExportBadgeProps) {
    if (!unsaved && percent === null) return null;
    return (
        <Button variant="outline" className="shrink-0 px-3 tabular-nums" onClick={onOpen}>
            {percent === null
                ? t("bookPage.export.saveResult")
                : t("bookPage.export.progress", { n: percent })}
        </Button>
    );
}
