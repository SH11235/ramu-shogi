import { formatFileSize } from "@shogi/app-core";
import { formatNumber, t } from "@shogi/i18n";
import { Button } from "@shogi/ui/primitives/button";
import { useBookViewer } from "../viewer/context";
import { ExportFrame } from "./ExportFrame";
import { type ExportDone, sameMoves } from "./exportStore";
import { ProgressLine } from "./ProgressLine";
import { type ResultAction, resultActions } from "./resultActions";
import { saveFailureText, savesElsewhere } from "./saveFailure";
import { elapsedTime } from "./time";
import type { BookExport } from "./useBookExport";

interface ExportResultProps {
    done: ExportDone;
    exporting: BookExport;
}

function ResultFooter({ done, exporting }: ExportResultProps) {
    const { state } = useBookViewer();
    if (done.saving !== null) {
        return (
            <div className="flex items-center gap-3">
                <span className="flex-1">
                    <ProgressLine percent={done.saving} label={t("bookPage.export.stage.save")} />
                </span>
                <span className="font-mono">{done.saving}%</span>
            </div>
        );
    }
    const { problem } = done;
    const elsewhere = problem?.of === "save" && savesElsewhere(problem.failure);
    const buttons: Record<ResultAction, { label: string; onSelect: () => void }> = {
        save: {
            label: t(elsewhere ? "bookPage.export.saveElsewhere" : "bookPage.export.save"),
            onSelect: exporting.save,
        },
        keep: { label: t("bookPage.export.keep"), onSelect: exporting.keep },
        open: { label: t("bookPage.export.open"), onSelect: () => void exporting.open() },
        again: { label: t("bookPage.export.again"), onSelect: exporting.start },
    };
    const outdated = !sameMoves(done.included, state.additions.groups);
    const placed = [
        done.handle && t("bookPage.export.savedAs", { name: done.handle.name }),
        done.downloaded === "sure" && t("bookPage.export.saved"),
        done.kept && t("bookPage.export.kept", { size: formatFileSize(done.kept.bytes) }),
    ].filter((text) => typeof text === "string");
    return (
        <div className="flex flex-col gap-2">
            {problem && (
                <p role="alert" className="text-destructive">
                    {problem.of === "keep" && problem.failure !== "lost"
                        ? t("bookPage.open.storeFailed")
                        : saveFailureText(problem.failure, done.result.file.size)}
                </p>
            )}
            <p role="status" className="flex flex-col break-all empty:hidden">
                {placed.map((text) => (
                    <span key={text}>{text}</span>
                ))}
            </p>
            {done.downloaded === "unsure" && (
                <div className="flex items-center justify-between gap-3">
                    <p role="status">{t("bookPage.export.downloadStarted")}</p>
                    <Button variant="outline" onClick={exporting.confirmSaved}>
                        {t("bookPage.export.confirmSaved")}
                    </Button>
                </div>
            )}
            <div className="flex flex-wrap gap-2">
                {resultActions(done, outdated).map((action, i) => (
                    <Button
                        key={action}
                        className="max-md:flex-1"
                        variant={i === 0 ? "default" : "outline"}
                        onClick={buttons[action].onSelect}
                    >
                        {buttons[action].label}
                    </Button>
                ))}
            </div>
        </div>
    );
}

export function ExportResult({ done, exporting }: ExportResultProps) {
    const { positions, changedValues, changedMoves, unscored, seconds } = done.result;
    const rows = [
        [t("bookPage.export.changedValues"), formatNumber(changedValues)],
        [t("bookPage.export.changedMoves"), formatNumber(changedMoves)],
        [t("bookPage.export.elapsedTime"), elapsedTime(seconds)],
    ];
    return (
        <ExportFrame
            result={positions}
            moves={done.moves}
            footer={<ResultFooter done={done} exporting={exporting} />}
        >
            <dl className="border-t border-border">
                {rows.map(([name, value]) => (
                    <div
                        key={name}
                        className="flex min-h-10 items-center justify-between gap-3 border-b border-border"
                    >
                        <dt>{name}</dt>
                        <dd className="font-mono tabular-nums">{value}</dd>
                    </div>
                ))}
            </dl>
            {/* 影響する所だけを解いたときは、その中の数。0 でも、定跡に無いとは限らない。 */}
            {unscored > 0 && <p>{t("bookPage.export.unscored", { n: unscored })}</p>}
        </ExportFrame>
    );
}
