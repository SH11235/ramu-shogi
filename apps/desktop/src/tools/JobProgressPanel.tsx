import { cn } from "@shogi/design-system";
import { formatNumber, t } from "@shogi/i18n";
import { Progress } from "@shogi/ui";
import type { ReactElement, ReactNode } from "react";
import type { JobDetail } from "./api";
import {
    formatEta,
    formatProgressFigure,
    formatRate,
    progressPercent,
    progressUnitLabel,
} from "./format";
import { phaseLabel } from "./issueText";
import { isActiveKind, type JobKind } from "./jobState";

const figure = (value: number): string =>
    formatNumber(value, {
        minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
        maximumFractionDigits: 2,
    });

/**
 * ツール固有の数を、名前と値の組にする。SPRT の LLR は下限・上限と 1 つにまとめ、
 * 表に無い数は受け取った名前のまま出す。
 */
function metricFacts(metrics: Record<string, number>): { label: string; value: string }[] {
    const { sprt_llr: llr, sprt_llr_lower: lower, sprt_llr_upper: upper, ...rest } = metrics;
    const facts: { label: string; value: string }[] = [];
    if (llr !== undefined) {
        facts.push({
            label: t("desktop.toolsJob.sprtLlrMetricLabel"),
            value:
                lower !== undefined && upper !== undefined
                    ? t("desktop.toolsJob.sprtLlrRangeValue", {
                          value: figure(llr),
                          lower: figure(lower),
                          upper: figure(upper),
                      })
                    : figure(llr),
        });
    }
    for (const [name, value] of Object.entries(rest)) {
        facts.push({ label: name, value: figure(value) });
    }
    return facts;
}

function Fact({ label, children }: { label: string; children: ReactNode }): ReactElement {
    return (
        <div className="flex flex-col">
            <dt className="text-xs text-wafuu-sumi-light">{label}</dt>
            <dd className="font-mono text-sm font-semibold tabular-nums text-wafuu-sumi">
                {children}
            </dd>
        </div>
    );
}

function resultSentence(job: JobDetail, kind: JobKind): string | null {
    switch (kind) {
        case "launching":
        case "running":
            return job.progress ? null : t("desktop.toolsJob.preparingResultMessage");
        case "completed":
            return t("desktop.toolsJob.completedResultMessage");
        case "failed":
            return job.error ?? t("desktop.toolsJob.failedResultMessage");
        case "stopped":
            return t("desktop.toolsJob.stoppedResultMessage");
        case "killed":
            return t("desktop.toolsJob.killedResultMessage");
        case "interrupted":
            return t("desktop.toolsJob.interruptedResultMessage");
        case "orphaned":
            return t("desktop.toolsJob.orphanedResultMessage");
        case "unknown":
            return t("desktop.toolsJob.unknownResultMessage");
        default:
            return null;
    }
}

function phaseText(job: JobDetail): string | null {
    const phase = job.phase;
    const message = job.status?.message ?? job.current;
    if (!phase) return message;
    const name = phaseLabel(phase);
    const label =
        phase.count !== null && phase.count > 1
            ? t("desktop.toolsJob.phaseOfCountMessage", {
                  label: name,
                  index: phase.index,
                  count: phase.count,
              })
            : name;
    return message ? `${label}  ${message}` : label;
}

/** 進みの面。済んだ量を大きい等幅で出し、残り・速さ・ツール固有の数を右に並べる。 */
export function JobProgressPanel({ job, kind }: { job: JobDetail; kind: JobKind }): ReactElement {
    const progress = job.progress;
    const active = isActiveKind(kind);
    const percent = progressPercent(progress);
    const sentence = resultSentence(job, kind);
    const leftover = job.result?.leftover_processes ?? [];
    const metrics = metricFacts(job.status?.metrics ?? {});
    const phase = active ? phaseText(job) : null;

    return (
        <section className="flex flex-col gap-3 rounded-md bg-wafuu-washi-warm px-6 py-5">
            {progress && (
                <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
                    <p className="font-mono text-3xl font-semibold tabular-nums text-wafuu-sumi">
                        {formatProgressFigure(progress)}
                        <span className="ml-1.5 font-sans text-sm font-normal text-wafuu-sumi-light">
                            {progressUnitLabel(progress.unit)}
                        </span>
                    </p>
                    <dl className="flex flex-wrap gap-x-7 gap-y-2">
                        {active && progress.eta_secs !== null && (
                            <Fact label={t("desktop.toolsJob.remainingLabel")}>
                                {formatEta(progress.eta_secs)}
                            </Fact>
                        )}
                        {progress.rate !== null && (
                            <Fact
                                label={t(
                                    active
                                        ? "desktop.toolsJob.rateLabel"
                                        : "desktop.toolsJob.averageRateLabel",
                                )}
                            >
                                {formatRate(progress.rate, progress.unit)}
                            </Fact>
                        )}
                        {metrics.map((metric) => (
                            <Fact key={metric.label} label={metric.label}>
                                {metric.value}
                            </Fact>
                        ))}
                    </dl>
                </div>
            )}
            {percent !== null && (
                <Progress
                    value={percent}
                    className="bg-background"
                    indicatorClassName="bg-wafuu-sumi"
                />
            )}
            {(phase || (active && percent !== null)) && (
                <div className="flex items-center justify-between gap-4 text-xs text-wafuu-sumi-light">
                    <span className="min-w-0 truncate">{phase}</span>
                    {percent !== null && (
                        <span className="font-mono tabular-nums">{Math.floor(percent)}%</span>
                    )}
                </div>
            )}
            {sentence && (
                <p
                    className={cn(
                        "text-sm",
                        kind === "failed" ? "text-destructive" : "text-wafuu-sumi",
                    )}
                >
                    {sentence}
                </p>
            )}
            {leftover.length > 0 && (
                <p className="text-sm text-destructive">
                    {t("desktop.toolsJob.leftoverMessage", { pids: leftover.join(", ") })}
                </p>
            )}
        </section>
    );
}
