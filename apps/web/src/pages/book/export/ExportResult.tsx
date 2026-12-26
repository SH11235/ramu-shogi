import { formatNumber, t } from "@shogi/i18n";
import { Button } from "@shogi/ui/primitives/button";
import { useBookViewer } from "../viewer/context";
import { ExportFrame } from "./ExportFrame";
import { type ExportDone, sameMoves } from "./exportStore";
import { ProgressLine } from "./ProgressLine";
import { type ResultAction, resultActions } from "./resultActions";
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
                <Button variant="outline" onClick={exporting.cancelSave}>
                    {t("bookPage.export.cancel")}
                </Button>
            </div>
        );
    }
    const buttons: Record<ResultAction, { label: string; onSelect: () => void }> = {
        save: { label: t("bookPage.export.save"), onSelect: exporting.save },
        keep: { label: t("bookPage.export.keep"), onSelect: exporting.keep },
        open: { label: t("bookPage.export.open"), onSelect: () => void exporting.open() },
        choose: { label: t("bookPage.export.choose"), onSelect: () => void exporting.choose() },
        again: { label: t("bookPage.export.again"), onSelect: exporting.start },
    };
    const outdated = !sameMoves(done.included, state.additions.groups);
    return (
        <div className="flex flex-col gap-2">
            {done.notSaved && (
                <p role="alert" className="text-destructive">
                    {t("bookPage.export.failure.notSaved")}
                </p>
            )}
            <div className="flex flex-wrap gap-2">
                {resultActions(done, outdated).map((action, i) => (
                    <Button
                        key={action}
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
    const { positions, changedValues, changedMoves, seconds } = done.result;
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
        </ExportFrame>
    );
}
