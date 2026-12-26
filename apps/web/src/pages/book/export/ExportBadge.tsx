import { t } from "@shogi/i18n";
import { Button } from "@shogi/ui/primitives/button";
import { isUnsaved } from "./leave";
import type { BookExport } from "./useBookExport";

interface ExportBadgeProps {
    exporting: Pick<BookExport, "phase" | "percent">;
    /** 書き出しの欄へ戻る。 */
    onOpen: () => void;
}

/** 表題の行の `書き出し 40%`。できた定跡をまだ保存していない間も、戻れるように残す。 */
export function ExportBadge({ exporting: { phase, percent }, onOpen }: ExportBadgeProps) {
    const shown = isUnsaved(phase) ? 100 : percent;
    if (shown === null) return null;
    return (
        <Button variant="outline" className="shrink-0 px-3 tabular-nums" onClick={onOpen}>
            {t("bookPage.export.progress", { n: shown })}
        </Button>
    );
}
