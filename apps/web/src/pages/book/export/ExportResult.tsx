import { t } from "@shogi/i18n";
import { Button } from "@shogi/ui/primitives/button";
import { useBookViewer } from "../viewer/context";
import { madeText } from "./command";
import { ExportFrame } from "./ExportFrame";
import { type ExportDone, sameMoves } from "./exportStore";
import { ProgressLine } from "./ProgressLine";
import { type ResultAction, resultActions } from "./resultActions";
import { saveFailureText, savesElsewhere } from "./saveFailure";
import type { BookExport } from "./useBookExport";

function resultText({ handle, downloaded, result }: ExportDone, made: string, outdated: boolean) {
    if (outdated) return t("bookPage.export.outdated");
    if (handle) return t("bookPage.export.savedAs", { name: handle.name });
    if (downloaded) return t("bookPage.export.downloadStarted");
    return (
        <>
            <span>{made}</span>
            {/* 影響する所だけを解いたときは、その中の数。0 でも、定跡に無いとは限らない。 */}
            {result.unscored > 0 && (
                <span>{t("bookPage.export.unscored", { n: result.unscored })}</span>
            )}
        </>
    );
}

/** できた定跡を、保存するか開く。 */
export function ExportResult({ done, exporting }: { done: ExportDone; exporting: BookExport }) {
    const { book, state } = useBookViewer();
    const { saving, problem, downloaded, handle } = done;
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
    const { groups, moves } = state.additions;
    const canRedo = moves > 0 || state.propagated === false;
    const outdated = canRedo && !sameMoves(done.included, groups);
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
            : saveFailureText(problem.failure, done.result.file.size));
    return (
        <ExportFrame
            alert={failed !== null}
            text={failed ?? resultText(done, madeText(book), outdated)}
        >
            {actions.map((action) => (
                <Button
                    key={action}
                    // 押した後に名前が替わっても、隣のボタンが動かない幅。
                    className="max-md:flex-1 md:min-w-44"
                    variant={action === primary ? "default" : "outline"}
                    onClick={buttons[action].onSelect}
                >
                    {buttons[action].label}
                </Button>
            ))}
        </ExportFrame>
    );
}
