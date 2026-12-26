import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { Button } from "@shogi/ui/primitives/button";
import { ExportFrame } from "./ExportFrame";
import type { ExportPhase } from "./exportStore";
import { ProgressLine } from "./ProgressLine";
import { EXPORT_STAGES } from "./progress";

const STAGE_NAMES = {
    merge: "bookPage.export.stage.merge",
    solve: "bookPage.export.stage.solve",
    save: "bookPage.export.stage.save",
} as const;

interface ExportRunningProps {
    phase: Extract<ExportPhase, { kind: "running" }>;
    onCancel: () => void;
}

export function ExportRunning({ phase, onCancel }: ExportRunningProps) {
    const { percent, stage, moves } = phase;
    return (
        <ExportFrame
            result={null}
            moves={moves}
            // 始めるボタンの真下に置くと、二度押しで止まってしまう。
            footer={
                <Button variant="outline" className="ml-auto flex" onClick={onCancel}>
                    {t("bookPage.export.cancel")}
                </Button>
            }
        >
            <div className="flex flex-col gap-2">
                <ProgressLine
                    percent={percent}
                    label={t("bookPage.export.progress", { n: percent })}
                />
                <div className="flex items-baseline justify-between gap-3">
                    <ol className="flex flex-wrap gap-x-2">
                        {EXPORT_STAGES.map((name, i) => (
                            <li
                                key={name}
                                aria-current={name === stage ? "step" : undefined}
                                className="flex gap-2"
                            >
                                {i > 0 && (
                                    <span aria-hidden="true" className="text-wafuu-sumi-light">
                                        →
                                    </span>
                                )}
                                <span
                                    className={cn(
                                        name === stage ? "font-semibold" : "text-wafuu-sumi-light",
                                    )}
                                >
                                    {t(STAGE_NAMES[name])}
                                </span>
                            </li>
                        ))}
                    </ol>
                    <span className="font-mono">{percent}%</span>
                </div>
                <p className="text-xs text-wafuu-sumi-light">
                    {t("bookPage.export.analysisPaused")}
                </p>
            </div>
        </ExportFrame>
    );
}
