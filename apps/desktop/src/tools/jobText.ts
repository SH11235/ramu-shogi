import { t } from "@shogi/i18n";
import type { JobProgress, JobSummary } from "./api";
import {
    formatCount,
    formatDuration,
    formatEta,
    formatProgressFigure,
    progressUnitLabel,
    secondsBetween,
} from "./format";
import type { JobKind } from "./jobState";
import { toolDisplayName } from "./toolCatalog";

function progressText(progress: JobProgress): string {
    return `${formatProgressFigure(progress)} ${progressUnitLabel(progress.unit)}`;
}

/** 一覧の行の補足 (目的の名前・進み・残りや理由)。1 行に並べる短い文の列を返す。 */
export function jobMetaParts(job: JobSummary, kind: JobKind): string[] {
    const parts = [toolDisplayName(job.tool_name)];
    const progress = job.progress ? progressText(job.progress) : null;
    switch (kind) {
        case "launching":
            parts.push(t("desktop.toolsState.preparingMessage"));
            break;
        case "running":
            if (progress) parts.push(progress);
            if (job.progress?.eta_secs != null) {
                parts.push(
                    t("desktop.toolsFormat.remainingValue", {
                        value: formatEta(job.progress.eta_secs),
                    }),
                );
            }
            break;
        case "stopping":
            parts.push(t("desktop.toolsState.stoppingMessage"));
            break;
        case "completed":
            if (job.progress) {
                parts.push(
                    `${formatCount(job.progress.completed)} ${progressUnitLabel(job.progress.unit)}`,
                );
            }
            if (job.started_at && job.finished_at) {
                parts.push(formatDuration(secondsBetween(job.started_at, job.finished_at)));
            }
            break;
        case "failed":
            // 失敗の理由はツールの文 (1 つの言語) なので、一覧には出さず、詳細の画面で補足として出す。
            break;
        case "stopped":
        case "killed":
            if (progress) parts.push(t("desktop.toolsState.stoppedAtMessage", { progress }));
            if (kind === "killed") parts.push(t("desktop.toolsState.forcedNote"));
            break;
        case "interrupted":
            if (progress) parts.push(progress);
            if (job.resumable) parts.push(t("desktop.toolsState.resumableMessage"));
            break;
        case "orphaned":
            parts.push(t("desktop.toolsState.orphanedMessage"));
            break;
        case "unknown":
            parts.push(t("desktop.toolsState.unknownMessage"));
            break;
    }
    return parts;
}
