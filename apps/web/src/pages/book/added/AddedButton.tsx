import { t } from "@shogi/i18n";
import { Button } from "@shogi/ui/primitives/button";
import type { BookExport } from "../export/useBookExport";
import { useBookViewer } from "../viewer/context";

/**
 * 表題の行から、足した手と書き出しの欄を開くボタン。書き出しが進んでいる間と、できた定跡を保存していない間は、
 * 手の数の代わりにそのことを書く。どちらも無ければ出さない。
 */
export function AddedButton({
    exporting: { unsaved, percent },
}: {
    exporting: Pick<BookExport, "unsaved" | "percent">;
}) {
    const { state, actions } = useBookViewer();
    const { moves } = state.additions;
    if (moves === 0 && !unsaved && percent === null) return null;
    return (
        <Button
            variant="outline"
            className="shrink-0 px-3 tabular-nums"
            onClick={() => actions.setPanel("added")}
        >
            {unsaved
                ? t("bookPage.export.saveResult")
                : percent !== null
                  ? t("bookPage.export.progress", { n: percent })
                  : t("bookPage.viewer.addedCount", { n: moves })}
        </Button>
    );
}
