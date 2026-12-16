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
import { useToolsRuntime } from "./client";
import { type CloseChoice, closeBlockingJobs, rememberedSetting } from "./closeFlow";
import { errorDetail } from "./format";
import { JobRow } from "./JobRow";
import type { CloseRequest, JobSummary } from "./types";
import { useNow } from "./useJobDetail";
import type { ToolsOverview } from "./useToolsOverview";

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
    const [busy, setBusy] = useState(false);
    const proceeding = useRef(false);

    const proceed = () => {
        if (proceeding.current) return;
        proceeding.current = true;
        setBusy(true);
        client
            .tools_close_proceed()
            .then(
                () => setPhase({ step: "idle" }),
                (failure: unknown) =>
                    setError(
                        t("desktop.toolsClose.proceedError", { detail: errorDetail(failure) }),
                    ),
            )
            .finally(() => {
                proceeding.current = false;
                setBusy(false);
            });
    };

    const stopAll = (mode: "graceful" | "force", known: readonly string[]) => {
        setError(null);
        client.tools_close_stop_all({ mode }).then(
            (asked) =>
                setPhase((current) =>
                    current.step === "stopping"
                        ? { step: "stopping", jobIds: [...new Set([...known, ...asked])] }
                        : current,
                ),
            (failure: unknown) =>
                setError(t("desktop.toolsClose.stopError", { detail: errorDetail(failure) })),
        );
    };

    const handleRequest = useEffectEvent((request: CloseRequest) => {
        if (phase.step !== "idle") return;
        setRemember(false);
        setError(null);
        setFetched([]);
        // 一覧にまだ読み込んでいない古いジョブは、行に出すために 1 件ずつ読む。
        for (const jobId of request.job_ids) {
            if (overview.jobs.some((job) => job.job_id === jobId)) continue;
            client.tools_job_get({ jobId }).then(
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

    useEffect(() => client.onCloseRequested((request) => handleRequest(request)), [client]);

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
    const proceedWhenStopped = useEffectEvent(proceed);
    useEffect(() => {
        if (allStopped) proceedWhenStopped();
    }, [allStopped]);

    if (phase.step === "idle") return null;

    const choose = (choice: CloseChoice) => {
        if (phase.step !== "asking") return;
        if (remember) {
            client
                .tools_settings_get()
                .then((settings) =>
                    client.tools_settings_set({
                        settings: { ...settings, on_close: rememberedSetting(choice) },
                    }),
                )
                .catch((failure: unknown) => {
                    console.warn("[tools] failed to save the close setting", failure);
                });
        }
        if (choice === "keep_running") {
            proceed();
            return;
        }
        setPhase({ step: "stopping", jobIds: phase.jobIds });
        stopAll("graceful", phase.jobIds);
    };

    const cancel = () => setPhase({ step: "idle" });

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
                    <Button variant="outline" onClick={cancel}>
                        {t("desktop.toolsClose.cancelButton")}
                    </Button>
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
