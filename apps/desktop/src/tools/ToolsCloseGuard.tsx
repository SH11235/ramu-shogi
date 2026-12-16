import { t } from "@shogi/i18n";
import {
    AlertDialog,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    Button,
    ListRows,
} from "@shogi/ui";
import { type ReactElement, useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { type CloseRequested, isToolsCommandError, type JobSummary, type StopMode } from "./api";
import { useToolsRuntime } from "./client";
import { type CloseChoice, closeBlockingJobs, rememberedSetting } from "./closeFlow";
import { errorText, stopFailedJobIds } from "./errorText";
import { JobRow } from "./JobRow";
import { subscribe } from "./subscription";
import { useNow } from "./useJobDetail";
import type { ToolsOverview } from "./useToolsOverview";

const RECHECK_DELAY_MS = 1000;

type Phase =
    | { step: "idle" }
    | { step: "asking"; jobIds: string[]; canKeepRunning: boolean }
    | { step: "stopping"; jobIds: string[] };

/**
 * 実行中のジョブがあるままウィンドウを閉じようとしたときの確認。
 * どの画面にいても出るように、画面の切り替えより上に 1 つだけ置く。
 * 閉じる要求を止めるのは Rust 側で、ここは知らせを受けて確認を出し、答えを command で返すだけにする
 * (画面でも要求を止めると、どちらかが失敗したときに閉じられなくなる)。
 */
export function ToolsCloseGuard({ overview }: { overview: ToolsOverview }): ReactElement | null {
    const { client } = useToolsRuntime();
    const now = useNow();
    const rememberId = useId();
    const [phase, setPhase] = useState<Phase>({ step: "idle" });
    const [remember, setRemember] = useState(false);
    const [fetched, setFetched] = useState<JobSummary[]>([]);
    const [error, setError] = useState<string | null>(null);
    // 穏やかな停止をもう一度頼めば進む見込みがあるか (runner のいないジョブは強制停止でしか止まらない)。
    const [canRetryStop, setCanRetryStop] = useState(false);
    const [busy, setBusy] = useState(false);
    // 止める依頼が済むたびに進める。対象が 0 件のままでも、閉じられるかをもう一度確かめるため。
    const [settledStops, setSettledStops] = useState(0);
    const proceeding = useRef(false);
    const stopMode = useRef<StopMode>("graceful");
    const recheckTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const cancelRecheck = () => {
        if (recheckTimer.current !== null) clearTimeout(recheckTimer.current);
        recheckTimer.current = null;
    };
    useEffect(() => cancelRecheck, []);

    /**
     * 止めている途中で「まだ動いている」と断られたのは、確認を出した後に始まったジョブか、開始の途中の
     * ジョブがあるとき。少し待ってから止める依頼を出し直し、対象が増えていなくても閉じ直しを試す。
     */
    const recheckAfterDelay = () => {
        cancelRecheck();
        recheckTimer.current = setTimeout(() => {
            recheckTimer.current = null;
            retryStop();
        }, RECHECK_DELAY_MS);
    };

    const proceed = async (seen: string[] = []) => {
        if (proceeding.current) return;
        proceeding.current = true;
        setBusy(true);
        if (seen.length)
            await client.markSeen(seen).catch((failure: unknown) => {
                console.warn("[tools] failed to mark stopped jobs as seen", failure);
            });
        client
            .proceedClose()
            .then(
                () => setPhase({ step: "idle" }),
                (failure: unknown) => {
                    if (isToolsCommandError(failure) && failure.code === "jobsStillRunning") {
                        // 開始の途中だったジョブなど、確認を出した後に増えた分を止める対象に入れ直せるようにする。
                        setError(t("desktop.toolsClose.stillRunningMessage"));
                        setCanRetryStop(true);
                        overview.refresh();
                        recheckAfterDelay();
                        return;
                    }
                    setError(t("desktop.toolsClose.proceedError", { detail: errorText(failure) }));
                },
            )
            .finally(() => {
                proceeding.current = false;
                setBusy(false);
            });
    };

    const jobState = (jobId: string) =>
        (
            overview.jobs.find((job) => job.job_id === jobId) ??
            fetched.find((job) => job.job_id === jobId)
        )?.state;

    const stopAll = (mode: StopMode, known: readonly string[]) => {
        cancelRecheck();
        stopMode.current = mode;
        setError(null);
        setCanRetryStop(false);
        client.stopAllForClose(mode).then(
            (asked) => {
                setPhase((current) =>
                    current.step === "stopping"
                        ? { step: "stopping", jobIds: [...new Set([...known, ...asked])] }
                        : current,
                );
                setSettledStops((count) => count + 1);
            },
            (failure: unknown) => {
                const failedIds = stopFailedJobIds(failure);
                if (failedIds === null) {
                    setError(t("desktop.toolsClose.stopError", { detail: errorText(failure) }));
                    setCanRetryStop(true);
                    return;
                }
                // 頼めなかったジョブも、止まるまで待つ対象に入れる (ほかのジョブには頼み済み)。
                setPhase((current) =>
                    current.step === "stopping"
                        ? { step: "stopping", jobIds: [...new Set([...known, ...failedIds])] }
                        : current,
                );
                const orphaned = failedIds.some((jobId) => jobState(jobId) === "orphaned");
                setCanRetryStop(!orphaned);
                setError(
                    orphaned && mode === "graceful"
                        ? t("desktop.toolsClose.orphanedStopMessage")
                        : t("desktop.toolsClose.stopFailedMessage", { count: failedIds.length }),
                );
            },
        );
    };

    const retryStop = useEffectEvent(() => {
        if (phase.step === "stopping") stopAll(stopMode.current, phase.jobIds);
    });

    const handleRequest = useEffectEvent((request: CloseRequested) => {
        if (phase.step !== "idle") return;
        setRemember(false);
        setError(null);
        setFetched([]);
        // 一覧にまだ読み込んでいない古いジョブは、行に出すために 1 件ずつ読む。
        for (const jobId of request.job_ids) {
            if (overview.jobs.some((job) => job.job_id === jobId)) continue;
            client.getJob(jobId).then(
                (job) => setFetched((previous) => [...previous, job]),
                () => {},
            );
        }
        if (request.on_close === "stop") {
            setPhase({ step: "stopping", jobIds: request.job_ids });
            stopAll("graceful", request.job_ids);
            return;
        }
        setPhase({
            step: "asking",
            jobIds: request.job_ids,
            canKeepRunning: request.keeps_running_after_exit,
        });
    });

    useEffect(
        () => subscribe(client, () => client.onCloseRequested((request) => handleRequest(request))),
        [client],
    );

    const jobIds = phase.step === "idle" ? [] : phase.jobIds;
    const jobs = jobIds.flatMap(
        (jobId) =>
            overview.jobs.find((job) => job.job_id === jobId) ??
            fetched.find((job) => job.job_id === jobId) ??
            [],
    );
    const remaining = closeBlockingJobs(jobs);
    // 行をまだ読めていないジョブは、止まったと確かめられていないものとして待つ。
    const allStopped =
        phase.step === "stopping" && jobs.length === jobIds.length && remaining.length === 0;
    const proceedWhenStopped = useEffectEvent(() => {
        void proceed(jobIds);
    });
    useEffect(() => {
        // settledStops は、止める依頼が済むたびに確かめ直すために依存に入れる。
        void settledStops;
        if (allStopped) proceedWhenStopped();
    }, [allStopped, settledStops]);

    if (phase.step === "idle") return null;

    const choose = async (choice: CloseChoice) => {
        if (phase.step !== "asking") return;
        if (remember) {
            setBusy(true);
            await client
                .getSettings()
                .then((settings) =>
                    client.setSettings({ ...settings, on_close: rememberedSetting(choice) }),
                )
                .catch((failure: unknown) => {
                    console.warn("[tools] failed to save the close setting", failure);
                });
        }
        if (choice === "keep_running") {
            void proceed();
            return;
        }
        setBusy(false);
        setPhase({ step: "stopping", jobIds: phase.jobIds });
        stopAll("graceful", phase.jobIds);
    };

    const cancel = () => {
        if (busy) return;
        cancelRecheck();
        setPhase({ step: "idle" });
    };

    return (
        <AlertDialog
            open
            onOpenChange={(open) => {
                if (!open) cancel();
            }}
        >
            <AlertDialogContent className="w-[min(520px,calc(100%-32px))]">
                <AlertDialogHeader>
                    <AlertDialogTitle>
                        {phase.step === "asking"
                            ? t("desktop.toolsClose.title", { count: jobIds.length })
                            : t("desktop.toolsClose.stoppingTitle")}
                    </AlertDialogTitle>
                    <AlertDialogDescription>
                        {phase.step === "stopping"
                            ? t("desktop.toolsClose.stoppingDescription")
                            : phase.canKeepRunning
                              ? t("desktop.toolsClose.keepDescription")
                              : t("desktop.toolsClose.stopsDescription")}
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <ListRows className="max-h-64 overflow-y-auto">
                    {jobs.map((job) => (
                        <JobRow key={job.job_id} job={job} now={now} />
                    ))}
                </ListRows>
                {phase.step === "asking" && phase.canKeepRunning && (
                    <div className="flex flex-col gap-1">
                        <label
                            htmlFor={rememberId}
                            className="flex items-center gap-2 text-sm text-wafuu-sumi"
                        >
                            <input
                                id={rememberId}
                                type="checkbox"
                                checked={remember}
                                onChange={(event) => setRemember(event.target.checked)}
                                className="h-4 w-4 accent-wafuu-sumi"
                            />
                            {t("desktop.toolsClose.rememberLabel")}
                        </label>
                        <p className="pl-6 text-xs text-wafuu-sumi-light">
                            {t("desktop.toolsClose.rememberHint")}
                        </p>
                    </div>
                )}
                {error && (
                    <p role="alert" className="text-sm text-destructive">
                        {error}
                    </p>
                )}
                <AlertDialogFooter>
                    <Button variant="outline" disabled={busy} onClick={cancel}>
                        {t("desktop.toolsClose.cancelButton")}
                    </Button>
                    {phase.step === "stopping" && canRetryStop && (
                        <Button
                            variant="outline"
                            disabled={busy}
                            onClick={() => stopAll("graceful", phase.jobIds)}
                        >
                            {t("desktop.toolsClose.retryStopButton")}
                        </Button>
                    )}
                    {phase.step === "stopping" ? (
                        <Button
                            variant="outline"
                            className="text-destructive hover:text-destructive"
                            disabled={busy}
                            onClick={() => stopAll("force", phase.jobIds)}
                        >
                            {t("desktop.toolsClose.forceCloseButton")}
                        </Button>
                    ) : phase.canKeepRunning ? (
                        <>
                            <Button
                                variant="outline"
                                disabled={busy}
                                onClick={() => choose("stop")}
                            >
                                {t("desktop.toolsClose.stopThenCloseButton")}
                            </Button>
                            <Button disabled={busy} onClick={() => choose("keep_running")}>
                                {t("desktop.toolsClose.keepRunningButton")}
                            </Button>
                        </>
                    ) : (
                        <Button disabled={busy} onClick={() => choose("stop")}>
                            {t("desktop.toolsClose.stopThenCloseButton")}
                        </Button>
                    )}
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}
