import { t } from "@shogi/i18n";
import { Button, PAGE_TITLE_CLASS } from "@shogi/ui";
import { type ReactElement, useEffect, useEffectEvent, useState } from "react";
import { useToolsRuntime } from "./client";
import { errorDetail, formatDateAndTime, formatDuration, secondsBetween } from "./format";
import { JobActions, JobRemoveButton } from "./JobActions";
import { JobArtifacts } from "./JobArtifacts";
import { JobLog } from "./JobLog";
import { JobProgressPanel } from "./JobProgressPanel";
import { JobSettings } from "./JobSettings";
import { JobStateLabel } from "./JobStateLabel";
import { isActiveKind, type JobAction, jobActions, jobKind } from "./jobState";
import { toolDisplayName, toolStopHint } from "./toolCatalog";
import type { JobArtifact, JobDetail, RestartPlan, ToolDescription, ToolValues } from "./types";
import { useJobDetail, useNow } from "./useJobDetail";

/** 設定の画面を値入りで開く依頼。その場では始めず、実行前の確認をもう一度通す。 */
export interface ToolFormRequest {
    toolId: string;
    values: ToolValues;
    title: string | null;
    parentJobId: string | null;
    resume: boolean;
}

interface JobDetailViewProps {
    jobId: string;
    onBack: () => void;
    onOpenForm: (request: ToolFormRequest) => void;
    /** 終わったジョブをこの画面で見た。見た印を付ける。 */
    onSeen: (jobId: string) => void;
}

function mainOutput(artifacts: JobArtifact[]): JobArtifact | null {
    return artifacts.find((artifact) => artifact.role === "output") ?? artifacts[0] ?? null;
}

function timeline(job: JobDetail, active: boolean, now: Date): string[] {
    const parts: string[] = [];
    const startedAt = job.started_at ?? job.created_at;
    parts.push(t("desktop.toolsJob.startedAtMessage", { date: formatDateAndTime(startedAt) }));
    if (active) {
        parts.push(
            t("desktop.toolsJob.elapsedMessage", {
                duration: formatDuration(secondsBetween(startedAt, now)),
            }),
        );
    } else if (job.finished_at) {
        parts.push(
            t("desktop.toolsJob.tookMessage", {
                duration: formatDuration(secondsBetween(startedAt, job.finished_at)),
            }),
        );
    } else {
        const lastSeen = job.status?.updated_at ?? job.runner_state?.updated_at;
        if (lastSeen) {
            parts.push(
                t("desktop.toolsJob.ranUntilMessage", { date: formatDateAndTime(lastSeen) }),
            );
        }
    }
    return parts;
}

export function JobDetailView({
    jobId,
    onBack,
    onOpenForm,
    onSeen,
}: JobDetailViewProps): ReactElement {
    const { client } = useToolsRuntime();
    const { job, error: loadError } = useJobDetail(jobId);
    const now = useNow();
    const [description, setDescription] = useState<ToolDescription | null>(null);
    const [restartPlan, setRestartPlan] = useState<RestartPlan | null>(null);
    const [busy, setBusy] = useState(false);
    const [actionError, setActionError] = useState<string | null>(null);

    const toolId = job?.tool_id ?? null;
    const kind = job ? jobKind(job) : null;
    const settled = kind !== null && !isActiveKind(kind) && kind !== "unknown";

    useEffect(() => {
        if (toolId === null) return;
        let current = true;
        client.tools_describe({ toolId }).then(
            (value) => {
                if (current) setDescription(value);
            },
            () => {
                if (current) setDescription(null);
            },
        );
        return () => {
            current = false;
        };
    }, [client, toolId]);

    useEffect(() => {
        if (!settled) return;
        let current = true;
        client.tools_job_restart_plan({ jobId }).then(
            (plan) => {
                if (current) setRestartPlan(plan);
            },
            () => {
                if (current) setRestartPlan(null);
            },
        );
        return () => {
            current = false;
        };
    }, [client, jobId, settled]);

    const unseenSettled = settled && job?.seen === false;
    const reportSeen = useEffectEvent(() => onSeen(jobId));
    useEffect(() => {
        if (unseenSettled) reportSeen();
    }, [unseenSettled]);

    if (!job || !kind) {
        return (
            <div className="flex flex-col gap-3">
                <div>
                    <Button variant="outline" size="sm" onClick={onBack}>
                        {t("desktop.toolsJob.backButton")}
                    </Button>
                </div>
                {loadError && (
                    <p role="alert" className="text-sm text-destructive">
                        {t("desktop.toolsJob.loadError", { detail: loadError })}
                    </p>
                )}
            </div>
        );
    }

    const active = isActiveKind(kind);
    const output = mainOutput(job.artifacts);
    const canResume = job.resumable && settled && restartPlan?.resume.available !== false;
    const actions = jobActions(kind, { resumable: canResume, hasOutput: output !== null });
    const removable = actions.secondary.includes("remove");
    const values = job.request?.values ?? {};

    const run = (work: () => Promise<void>) => {
        setBusy(true);
        setActionError(null);
        work()
            .catch((error: unknown) => setActionError(errorDetail(error)))
            .finally(() => setBusy(false));
    };

    const openForm = (resume: boolean) => {
        const planned = resume ? restartPlan?.resume.values : restartPlan?.rerun.values;
        onOpenForm({
            toolId: job.tool_id,
            values: planned ?? values,
            title: job.title,
            parentJobId: job.job_id,
            resume,
        });
    };

    const reveal = (artifact: JobArtifact) =>
        run(() => client.tools_reveal_path({ jobId, target: "artifact", path: artifact.path }));

    const handleAction = (action: JobAction) => {
        switch (action) {
            case "stop":
                run(() => client.tools_job_stop({ jobId, mode: "graceful" }));
                break;
            case "force_stop":
                run(() => client.tools_job_stop({ jobId, mode: "force" }));
                break;
            case "open_output":
                if (output) reveal(output);
                break;
            case "resume":
                openForm(true);
                break;
            case "rerun":
            case "restart":
                openForm(false);
                break;
            case "remove":
                run(async () => {
                    await client.tools_job_remove({ jobId });
                    onBack();
                });
                break;
        }
    };

    return (
        <div className="flex flex-col gap-3">
            <div>
                <Button variant="outline" size="sm" onClick={onBack}>
                    {t("desktop.toolsJob.backButton")}
                </Button>
            </div>
            <header className="flex flex-col gap-1.5">
                <h1 className={PAGE_TITLE_CLASS}>{job.title}</h1>
                <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-wafuu-sumi-light">
                    <JobStateLabel kind={kind} />
                    <span>{toolDisplayName(job.tool_name)}</span>
                    {timeline(job, active, now).map((part) => (
                        <span key={part}>{part}</span>
                    ))}
                </p>
            </header>

            {/* 狭い幅では 進み → 操作 → 成果物とログ → 設定 の順に縦へ並べる。 */}
            <div className="mt-2 grid items-start gap-x-8 gap-y-6 lg:grid-cols-[minmax(0,1fr)_300px] lg:grid-rows-[auto_1fr]">
                <div className="lg:col-start-1 lg:row-start-1">
                    <JobProgressPanel job={job} kind={kind} />
                </div>

                <div className="max-lg:max-w-sm lg:col-start-2 lg:row-start-1">
                    <JobActions
                        actions={actions}
                        stopHint={
                            kind === "stopping"
                                ? t("desktop.toolsState.stoppingMessage")
                                : toolStopHint(job.tool_name)
                        }
                        resumeBlockedReason={
                            job.resumable ? (restartPlan?.resume.reason ?? null) : null
                        }
                        busy={busy}
                        error={actionError}
                        onAction={handleAction}
                    />
                </div>

                <aside className="flex flex-col gap-2 max-lg:order-last lg:col-start-2 lg:row-start-2">
                    <JobSettings
                        toolName={job.tool_name}
                        values={values}
                        description={description}
                        actions={
                            <>
                                {active && (
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        onClick={() => handleAction("rerun")}
                                    >
                                        {t("desktop.toolsJob.rerunButton")}
                                    </Button>
                                )}
                                {removable && (
                                    <JobRemoveButton
                                        busy={busy}
                                        onRemove={() => handleAction("remove")}
                                    />
                                )}
                            </>
                        }
                    />
                    {removable && (
                        <p className="text-xs text-wafuu-sumi-light">
                            {t("desktop.toolsJob.removeHint")}
                        </p>
                    )}
                </aside>

                <div className="flex min-w-0 flex-col gap-6 lg:col-start-1 lg:row-start-2">
                    <JobArtifacts artifacts={job.artifacts} kind={kind} onReveal={reveal} />
                    <JobLog
                        key={jobId}
                        jobId={jobId}
                        live={active}
                        initialStream={kind === "failed" ? "stderr" : "stdout"}
                        onRevealLog={() =>
                            run(() => client.tools_reveal_path({ jobId, target: "log", path: "" }))
                        }
                    />
                </div>
            </div>
        </div>
    );
}
