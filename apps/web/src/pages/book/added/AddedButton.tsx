import { t } from "@shogi/i18n";
import { Button } from "@shogi/ui/primitives/button";
import type { BookExport } from "../export/useBookExport";
import { useBookViewer } from "../viewer/context";
import { countAdditions } from "./entries";
import { additionsTitle } from "./names";

/**
 * 表題の行から、足した手と書き出しの欄を開くボタン。書き出しが進んでいる間と、できた定跡を保存していない間は、
 * 手の数の代わりにそのことを書く。どちらも無いときと、欄を開いている間は出さない。
 */
export function AddedButton({
    exporting: { unsaved, percent },
}: {
    exporting: Pick<BookExport, "unsaved" | "percent">;
}) {
    const { state, view, actions } = useBookViewer();
    const { groups, moves } = state.additions;
    if (view.panel === "added") return null;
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
                  : additionsTitle(countAdditions(groups))}
        </Button>
    );
}
