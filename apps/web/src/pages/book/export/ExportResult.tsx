import { t } from "@shogi/i18n";
import { Button } from "@shogi/ui/primitives/button";
import { useBookViewer } from "../viewer/context";
import { madeText } from "./command";
import { ExportFrame } from "./ExportFrame";
import { type ExportDone, isOutdated } from "./exportStore";
import { ProgressLine } from "./ProgressLine";
import { type ResultAction, resultActions } from "./resultActions";
import { saveFailureText, savesElsewhere } from "./saveFailure";
import type { BookExport } from "./useBookExport";

/** できた定跡を、保存するか開く。 */
export function ExportResult({ done, exporting }: { done: ExportDone; exporting: BookExport }) {
    const { book, state } = useBookViewer();
    const { saving, problem, downloaded, handle, result } = done;
    if (saving !== null) {
        const text = t("bookPage.export.saving", { n: saving });
        return (
            <ExportFrame text={text}>
                <span className="flex-1">
                    <ProgressLine percent={saving} label={text} />
                </span>
            </ExportFrame>
        );
    }
    const outdated = isOutdated(done, state);
    const { actions, primary } = resultActions(done, outdated);
    const elsewhere = problem?.of === "save" && savesElsewhere(problem.failure);
    const saveLabel = elsewhere
        ? "bookPage.export.saveElsewhere"
        : downloaded || handle
          ? "bookPage.export.saveAgain"
          : "bookPage.export.save";
    const buttons: Record<ResultAction, { label: string; onSelect: () => void }> = {
        save: { label: t(saveLabel), onSelect: exporting.save },
        open: { label: t("bookPage.export.open"), onSelect: () => void exporting.open() },
        again: { label: t("bookPage.export.again"), onSelect: exporting.start },
    };
    const failed =
        problem &&
        (problem.of === "keep" && problem.failure !== "lost"
            ? t("bookPage.export.failure.notKept")
            : saveFailureText(problem.failure, result.file.size));
    const made = (
        <>
            <span>
                {handle ? t("bookPage.export.made", { name: handle.name }) : madeText(book)}
            </span>
            {/* 影響する所だけを解いたときは、その中の数。0 でも、定跡に無いとは限らない。 */}
            {result.unscored > 0 && (
                <span>{t("bookPage.export.unscored", { n: result.unscored })}</span>
            )}
        </>
    );
    const saved = downloaded ? "bookPage.export.downloadStarted" : "bookPage.export.notSaved";
    return (
        <ExportFrame
            alert={failed !== null}
            text={failed ?? (outdated ? t("bookPage.export.outdated") : made)}
        >
            {actions.map((action) => (
                <Button
                    key={action}
                    // 押した後に名前が替わっても、隣のボタンが動かない幅。
                    className="max-md:flex-1 md:min-w-40"
                    variant={action === primary ? "default" : "outline"}
                    onClick={buttons[action].onSelect}
                >
                    {buttons[action].label}
                </Button>
            ))}
            {/* 上の文に続けると、行が増えたり減ったりして、ボタンが動く。 */}
            {!failed && !outdated && (
                <span className="basis-full text-wafuu-sumi-light">
                    {t(handle ? "bookPage.export.saved" : saved)}
                </span>
            )}
        </ExportFrame>
    );
}
