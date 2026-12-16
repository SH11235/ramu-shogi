import { cn } from "@shogi/design-system";
import { formatNumber, type SimpleMessageId, t } from "@shogi/i18n";
import { Progress } from "@shogi/ui";
import type { ReactElement, ReactNode } from "react";
import type { JobDetail } from "./api";
import {
    formatEta,
    formatProgressFigure,
    formatRate,
    progressPercent,
    progressUnitLabel,
    secondsBetween,
} from "./format";
import { phaseLabel } from "./issueText";
import { isActiveKind, type JobKind } from "./jobState";

const figure = (value: number): string =>
    formatNumber(value, {
        minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
        maximumFractionDigits: 2,
    });

/** ツールが進みと一緒に知らせる数の、画面の名前。 */
const METRIC_LABELS: Record<string, SimpleMessageId> = {
    positions_written: "desktop.toolsMetric.positionsWrittenLabel",
    written_records: "desktop.toolsMetric.positionsWrittenLabel",
    output_records: "desktop.toolsMetric.outputRecordsLabel",
    invalid_records: "desktop.toolsMetric.invalidRecordsLabel",
};

/**
 * ツール固有の数を、名前と値の組にする。SPRT の LLR は下限・上限と 1 つにまとめ、済んだファイルの数は
 * 全体の数と 1 つにまとめる。表に無い数は受け取った名前のまま出す。対局者の組ごとの勝敗は
 * 「結果」の表が出すので、ここには出さない。終わった対局評価の LLR も「結果」の 1 か所だけに出す。
 */
function metricFacts(
    metrics: Record<string, number>,
    showSprt: boolean,
): { label: string; value: string; mono: boolean }[] {
    const {
        sprt_llr: llr,
        sprt_llr_lower: lower,
        sprt_llr_upper: upper,
        files_total: filesTotal,
        files_finished: filesFinished,
        ...rest
    } = metrics;
    const facts: { label: string; value: string; mono: boolean }[] = [];
    if (llr !== undefined && showSprt) {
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
            mono: false,
        });
    }
    if (filesFinished !== undefined) {
        facts.push({
            label: t("desktop.toolsMetric.filesFinishedLabel"),
            value:
                filesTotal === undefined
                    ? figure(filesFinished)
                    : t("desktop.toolsFormat.progressOfTotalValue", {
                          completed: figure(filesFinished),
                          total: figure(filesTotal),
                      }),
            mono: false,
        });
    }
    for (const [name, value] of Object.entries(rest)) {
        if (name.startsWith("pair.")) continue;
        const id = METRIC_LABELS[name];
        facts.push({ label: id ? t(id) : name, value: figure(value), mono: !id });
    }
    return facts;
}

function Fact({
    label,
    mono = false,
    children,
}: {
    label: string;
    /** ツールが付けた名前のまま出すときは、等幅にして画面の言葉と見分ける。 */
    mono?: boolean;
    children: ReactNode;
}): ReactElement {
    return (
        <div className="flex flex-col">
            <dt className={cn("text-xs text-wafuu-sumi-light", mono && "font-mono")}>{label}</dt>
            <dd className="font-mono text-sm font-semibold tabular-nums text-wafuu-sumi">
                {children}
            </dd>
        </div>
    );
}

function resultSentence(job: JobDetail, kind: JobKind, sprtDecided: boolean): string | null {
    switch (kind) {
        case "launching":
        case "running":
            return job.progress ? null : t("desktop.toolsJob.preparingResultMessage");
        case "completed":
            return t(
                sprtDecided
                    ? "desktop.toolsJob.sprtDecidedResultMessage"
                    : "desktop.toolsJob.completedResultMessage",
            );
        case "failed":
            return t("desktop.toolsJob.failedResultMessage");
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

function phaseName(job: JobDetail): string | null {
    const phase = job.phase;
    if (!phase) return null;
    // 対局の段に入っても、最初の 1 局が終わるまでは進みが 0 のまま動かない。
    if (phase.id === "play" && job.progress?.completed === 0) {
        return t("desktop.toolsJob.firstGameWaitingMessage");
    }
    // 生成は、対局が済んだ後の確定の間も段を替えず、知らせの文だけを出す。
    if (phase.id === "generate" && job.status?.message) {
        return t("desktop.toolsPhase.finalizeLabel");
    }
    const name = phaseLabel(phase);
    return phase.count !== null && phase.count > 1
        ? t("desktop.toolsJob.phaseOfCountMessage", {
              label: name,
              index: phase.index,
              count: phase.count,
          })
        : name;
}

/** SPRT の LLR が境界に届いて終わった対局評価か (上限の対局数まで指さずに終わる)。 */
function isSprtDecided(metrics: Record<string, number>): boolean {
    const { sprt_llr: llr, sprt_llr_lower: lower, sprt_llr_upper: upper } = metrics;
    if (llr === undefined || lower === undefined || upper === undefined) return false;
    return llr >= upper || llr <= lower;
}

/** 進みの面。済んだ量を大きい等幅で出し、残り・速さ・ツール固有の数を右に並べる。 */
export function JobProgressPanel({ job, kind }: { job: JobDetail; kind: JobKind }): ReactElement {
    const progress = job.progress;
    const active = isActiveKind(kind);
    const percent = progressPercent(progress);
    const rawMetrics = job.status?.metrics ?? {};
    const sentence = resultSentence(job, kind, isSprtDecided(rawMetrics));
    // 止められなかったプロセスの案内は、終わったジョブにだけ出す (動いている間は「強制停止」が効く)。
    const leftover = active ? [] : (job.result?.leftover_processes ?? []);
    // 終わったジョブの速さは、ツールが最後に知らせた瞬間の値でなく、全体の平均で出す。
    const averageRate =
        !active && progress && job.started_at && job.finished_at
            ? progress.completed / Math.max(1, secondsBetween(job.started_at, job.finished_at))
            : null;
    const rate = active ? (progress?.rate ?? null) : (averageRate ?? progress?.rate ?? null);
    const metrics = metricFacts(rawMetrics, active);
    const phase = active ? phaseName(job) : null;
    // ツールが書く文 (今の対象・知らせ・失敗の理由) は 1 つの言語でしか出ないので、画面の言葉の下に
    // 等幅の補足として出す。
    const toolText = active
        ? (job.status?.message ?? job.current)
        : kind === "failed"
          ? job.error
          : null;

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
                        {rate !== null && rate > 0 && (
                            <Fact
                                label={t(
                                    active
                                        ? "desktop.toolsJob.rateLabel"
                                        : "desktop.toolsJob.averageRateLabel",
                                )}
                            >
                                {formatRate(rate, progress.unit)}
                            </Fact>
                        )}
                        {metrics.map((metric) => (
                            <Fact key={metric.label} label={metric.label} mono={metric.mono}>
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
            {sentence && leftover.length === 0 && (
                <p
                    className={cn(
                        "text-sm",
                        kind === "failed" ? "text-destructive" : "text-wafuu-sumi",
                    )}
                >
                    {sentence}
                </p>
            )}
            {toolText && leftover.length === 0 && (
                <p className="break-words font-mono text-xs text-wafuu-sumi-light">{toolText}</p>
            )}
            {leftover.length > 0 && (
                <>
                    <p className="text-sm text-destructive">
                        {t("desktop.toolsJob.leftoverMessage", { count: leftover.length })}
                    </p>
                    <p className="font-mono text-xs text-wafuu-sumi-light">
                        {t("desktop.toolsJob.leftoverPidsValue", { pids: leftover.join(", ") })}
                    </p>
                </>
            )}
        </section>
    );
}
