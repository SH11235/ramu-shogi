import { type SimpleMessageId, t } from "@shogi/i18n";
import { Button, PAGE_TITLE_CLASS } from "@shogi/ui";
import { type ReactElement, useEffect, useEffectEvent, useState } from "react";
import type {
    JobArtifact,
    JobDetail,
    RestartOption,
    RestartPlan,
    ToolDescribe,
    ToolValues,
} from "./api";
import { useToolsRuntime } from "./client";
import { nextUses } from "./dataModel";
import { errorText } from "./errorText";
import { formatDateAndTime, formatDuration, secondsBetween } from "./format";
import { GensfenLockNote, hasLockedLog } from "./GensfenLockNote";
import { JobActions, JobRemoveButton } from "./JobActions";
import { artifactRoleLabel, JobArtifacts } from "./JobArtifacts";
import { JobLog } from "./JobLog";
import { JobMatchResult } from "./JobMatchResult";
import { JobProgressPanel } from "./JobProgressPanel";
import { JobSettings } from "./JobSettings";
import { JobStateLabel } from "./JobStateLabel";
import { isActiveKind, type JobAction, jobActions, jobKind } from "./jobState";
import { liveMatchResults } from "./matchResult";
import { nnueNamesOf } from "./nnueNames";
import { toolDisplayName, toolStopHint } from "./toolCatalog";
import { useToolList } from "./toolList";
import { useJobDetail, useNow } from "./useJobDetail";
import { useMatchSummary } from "./useMatchSummary";
import { useNnues } from "./useNnues";

/** 設定の画面を値入りで開く依頼。その場では始めず、実行前の確認をもう一度通す。 */
export interface ToolFormRequest {
    toolId: string;
    values: ToolValues;
    title: string | null;
    parentJobId: string | null;
    resume: boolean;
    /** 続きからの開始で、元のジョブが出力先に残した印を外す見込みか。 */
    unlocks?: boolean;
    /** `generic` は、専用の画面を持つツールでも汎用のフォーム (全部の設定) で開く。 */
    screen?: "generic";
    /** 元のジョブの記録にある、`values` に足した保存済みのオプション (記録があるときだけ)。 */
    savedEngineOptions?: Record<string, string[]>;
}

interface JobDetailViewProps {
    jobId: string;
    onOpenJob: (id: string) => void;
    onBack: () => void;
    onOpenForm: (request: ToolFormRequest) => void;
    /** 終わったジョブをこの画面で見た。見た印を付ける。 */
    onSeen: (jobId: string) => void;
}

function mainOutput(artifacts: JobArtifact[]): JobArtifact | null {
    return artifacts.find((artifact) => artifact.role === "output") ?? artifacts[0] ?? null;
}

const REFUSAL_TEXTS: Record<string, SimpleMessageId> = {
    not_resumable: "desktop.toolsJob.notResumableReason",
    job_active: "desktop.toolsJob.jobActiveReason",
    tool_missing: "desktop.toolsJob.toolMissingReason",
    tool_changed: "desktop.toolsJob.toolChangedReason",
};

/** 断られた理由の文。このツールに続きからの仕組みが無い、は理由として出さない (操作ごと出さない)。 */
function refusalText(option: RestartOption): string | null {
    if (
        option.available ||
        option.reason === null ||
        option.reason === "not_supported" ||
        option.reason === "continued"
    )
        return null;
    const id = REFUSAL_TEXTS[option.reason];
    return id ? t(id) : option.reason;
}

type PlanState =
    | { status: "loading" }
    | { status: "failed"; detail: string }
    | { status: "ready"; plan: RestartPlan };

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
    onOpenJob,
    onBack,
    onOpenForm,
    onSeen,
}: JobDetailViewProps): ReactElement {
    const { client } = useToolsRuntime();
    const { job, error: loadError } = useJobDetail(jobId);
    const nnues = useNnues();
    const toolList = useToolList();
    const [description, setDescription] = useState<ToolDescribe | null>(null);
    const [planState, setPlanState] = useState<PlanState>({ status: "loading" });
    const [busy, setBusy] = useState(false);
    const [actionError, setActionError] = useState<string | null>(null);

    const toolId = job?.tool_id ?? null;
    const kind = job ? jobKind(job) : null;
    const now = useNow(kind && isActiveKind(kind) ? 1_000 : undefined);
    const settled = kind !== null && !isActiveKind(kind) && kind !== "unknown";

    useEffect(() => {
        if (toolId === null) return;
        let current = true;
        client.describeTool(toolId).then(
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

    // 教師の生成が、出力先に残った前の実行の印で始められなかったときは、失敗の理由の近くで案内する。
    const watchesLock = kind === "failed" && job?.tool_name === "gensfen";
    const [lockLeft, setLockLeft] = useState(false);
    useEffect(() => {
        if (!watchesLock) {
            setLockLeft(false);
            return;
        }
        let current = true;
        client.readLog(jobId, "stderr", null, 16_384).then(
            (chunk) => {
                if (current) setLockLeft(hasLockedLog(chunk.text));
            },
            () => {},
        );
        return () => {
            current = false;
        };
    }, [client, jobId, watchesLock]);

    // 状態が変わると、続きから・もう一度の可否も変わるので取り直す。
    useEffect(() => {
        if (kind === null) return;
        let current = true;
        setPlanState({ status: "loading" });
        client.restartPlan(jobId).then(
            (plan) => {
                if (current) setPlanState({ status: "ready", plan });
            },
            (error: unknown) => {
                if (current) setPlanState({ status: "failed", detail: errorText(error) });
            },
        );
        return () => {
            current = false;
        };
    }, [client, jobId, kind]);

    const unseenSettled = settled && job?.seen === false;
    const reportSeen = useEffectEvent(() => onSeen(jobId));
    useEffect(() => {
        if (unseenSettled) reportSeen();
    }, [unseenSettled]);

    const isMatch = job?.tool_name === "tournament";
    const matchSummary = useMatchSummary(jobId, isMatch && settled, kind ?? "");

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
    const plan = planState.status === "ready" ? planState.plan : null;
    const continuation = plan?.continuation_job_id;
    const resumeMode = description?.capabilities.resume.mode;
    // 続きから・もう一度は、今の状態に対する計画が届き、その計画が値つきで認めたときだけ出す。
    const resumeValues =
        settled &&
        job.resumable &&
        plan?.resume.available === true &&
        (resumeMode === "flag" || resumeMode === "rerun")
            ? plan.resume.values
            : null;
    const rerunValues = description && plan?.rerun.available === true ? plan.rerun.values : null;
    const planned = jobActions(kind, {
        resumable: continuation !== undefined || resumeValues !== null,
        hasOutput: output !== null,
    });
    // 止められなかったプロセスが残っている間は、やり直しを主ボタンにしない (同じ出力先を使っているかもしれない)。
    const leftoverCount = active ? 0 : (job.result?.leftover_processes.length ?? 0);
    const actions =
        leftoverCount > 0 && (planned.primary === "restart" || planned.primary === "resume")
            ? { primary: null, secondary: [planned.primary, ...planned.secondary] }
            : planned;
    const removable = actions.secondary.includes("remove");
    const values = job.request?.values ?? {};
    const rerunBlockedReason =
        rerunValues !== null
            ? null
            : planState.status === "loading"
              ? t("desktop.toolsJob.planLoadingMessage")
              : planState.status === "failed"
                ? t("desktop.toolsJob.planError", { detail: planState.detail })
                : (refusalText(planState.plan.rerun) ??
                  t("desktop.toolsJob.rerunUnavailableMessage"));
    const resumeBlockedReason =
        job.resumable && settled && resumeValues === null && plan ? refusalText(plan.resume) : null;

    const run = (work: () => Promise<void>) => {
        setBusy(true);
        setActionError(null);
        work()
            .catch((error: unknown) => setActionError(errorText(error)))
            .finally(() => setBusy(false));
    };

    const openForm = (resume: boolean) => {
        const planned = resume ? resumeValues : rerunValues;
        if (planned === null) return;
        onOpenForm({
            toolId: job.tool_id,
            values: resume
                ? planned
                : Object.fromEntries(
                      Object.entries(planned).filter(
                          ([id]) => !description?.capabilities.resume.args.includes(id),
                      ),
                  ),
            title:
                !resume && / \(\d{1,2}[/月]\d{1,2}日?,?\s+\d{1,2}:\d{2}\)$/.test(job.title)
                    ? null
                    : job.title,
            parentJobId: job.job_id,
            resume,
            unlocks: resume && plan?.resume.unlocks === true,
            ...(job.request?.saved_engine_options && {
                savedEngineOptions: job.request.saved_engine_options,
            }),
        });
    };

    const reveal = (artifact: JobArtifact) =>
        run(() => client.revealPath(jobId, "artifact", artifact.path));

    const handleAction = (action: JobAction) => {
        switch (action) {
            case "stop":
                run(() => client.stopJob(jobId, "graceful"));
                break;
            case "force_stop":
                run(() => client.stopJob(jobId, "force"));
                break;
            case "open_output":
                if (output) reveal(output);
                break;
            case "resume":
                if (continuation) onOpenJob(continuation);
                else openForm(true);
                break;
            case "rerun":
            case "restart":
                openForm(false);
                break;
            case "open_job_dir":
                run(() => client.revealPath(jobId, "job_dir", null));
                break;
            case "remove":
                run(async () => {
                    await client.removeJob(jobId);
                    onBack();
                });
                break;
        }
    };

    // 次の加工への引き継ぎは、出力が 1 つのジョブにだけ出す (ファイルごとの出力が並ぶジョブで、
    // 行ごとに同じ操作を繰り返さない)。
    const usesOf = (artifact: JobArtifact) => nextUses(artifact, job.request.plan, job.tool_name);
    const usable = kind === "completed" ? job.artifacts.filter((a) => usesOf(a).length > 0) : [];
    // 次の加工は、設定で選んだ置き場 (同梱か外部か) の、今使えるツールで開く。
    const toolIdOf = (toolName: string) =>
        toolList.tools.find((tool) => tool.name === toolName && tool.available)?.id ?? null;
    const nextSteps =
        usable.length === 1
            ? usesOf(usable[0]).filter((use) => toolIdOf(use.toolName) !== null)
            : [];
    const outDir =
        typeof job.request.values.out_dir === "string" ? job.request.values.out_dir : null;
    // 始められなかった生成は成果物を知らせないが、出力先には前の実行で書けた分が残っている。
    const artifacts: JobArtifact[] =
        lockLeft && job.artifacts.length === 0 && outDir !== null
            ? [{ role: "output", path: outDir, complete: false }]
            : job.artifacts;
    const names = nnueNamesOf(nnues.nnues);
    const labels = Array.isArray(values.engine_labels) ? values.engine_labels : [];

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
                    {kind === "orphaned" && <span>{t("desktop.toolsState.orphanedMessage")}</span>}
                    <span>{toolDisplayName(job.tool_name)}</span>
                    {timeline(job, active, now).map((part) => (
                        <span key={part}>{part}</span>
                    ))}
                </p>
            </header>

            {/* 狭い幅では 進み → 操作 → 成果物とログ → 設定 の順に縦へ並べる。 */}
            <div className="mt-2 flex flex-col gap-6 lg:grid lg:job-detail-grid lg:items-start lg:gap-x-8">
                <div className="order-1 flex flex-col gap-4 lg:col-start-1">
                    <JobProgressPanel job={job} kind={kind} />
                    {lockLeft && <GensfenLockNote jobId={jobId} outDir={outDir} />}
                </div>

                <aside className="max-lg:contents lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:flex lg:flex-col lg:gap-6">
                    <div className="order-2">
                        <JobActions
                            actions={actions}
                            continuation={continuation !== undefined}
                            resumeHint={t(
                                job.tool_name === "rescore_psv"
                                    ? "desktop.toolsJob.rescoreResumeHint"
                                    : "desktop.toolsJob.resumeHint",
                            )}
                            stopHint={
                                kind === "stopping"
                                    ? t("desktop.toolsState.stoppingMessage")
                                    : toolStopHint(job.tool_name)
                            }
                            resumeBlockedReason={resumeBlockedReason}
                            rerunBlockedReason={rerunBlockedReason}
                            outputName={output ? artifactRoleLabel(output.role) : ""}
                            busy={busy}
                            error={actionError}
                            onAction={handleAction}
                        />
                    </div>
                    <div className="order-4 flex flex-col gap-2">
                        <JobSettings
                            toolName={job.tool_name}
                            values={values}
                            description={description}
                            nnueNames={names}
                            actions={
                                <>
                                    {active && (
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            disabled={rerunBlockedReason !== null}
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
                    </div>
                </aside>

                <div className="order-3 flex min-w-0 flex-col gap-6 lg:col-start-1">
                    {isMatch && (
                        <JobMatchResult
                            state={matchSummary}
                            order={labels}
                            active={active}
                            live={liveMatchResults(job.status?.metrics ?? {}, labels)}
                        />
                    )}
                    <JobArtifacts
                        artifacts={artifacts}
                        kind={kind}
                        emptyMessage={t(
                            active
                                ? "desktop.toolsJob.artifactsEmptyMessage"
                                : "desktop.toolsJob.artifactsNoneMessage",
                        )}
                        nextUses={nextSteps}
                        onReveal={reveal}
                        onUseNext={(use) => {
                            const nextToolId = toolIdOf(use.toolName);
                            if (nextToolId === null) return;
                            onOpenForm({
                                toolId: nextToolId,
                                values: use.values,
                                title: null,
                                parentJobId: null,
                                resume: false,
                            });
                        }}
                    />
                    <JobLog
                        key={jobId}
                        jobId={jobId}
                        live={active}
                        initialStream={kind === "failed" ? "stderr" : "stdout"}
                        onRevealLog={(stream) =>
                            run(() => client.revealPath(jobId, "log", `${stream}.log`))
                        }
                    />
                </div>
            </div>
        </div>
    );
}
