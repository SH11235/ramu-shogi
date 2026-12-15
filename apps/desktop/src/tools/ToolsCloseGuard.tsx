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
import { type CloseChoice, closeBlockingJobs, decideClose, rememberedSetting } from "./closeFlow";
import { JobRow } from "./JobRow";
import type { JobSummary, ToolsSettings } from "./types";
import { useNow } from "./useJobDetail";
import type { ToolsOverview } from "./useToolsOverview";

const LIST_LIMIT = 200;

type Phase =
    | { step: "idle" }
    | { step: "asking"; jobIds: string[]; settings: ToolsSettings; canKeepRunning: boolean }
    | { step: "stopping"; jobIds: string[] };

/**
 * 実行中のジョブがあるままウィンドウを閉じようとしたときの確認。
 * どの画面にいても出るように、画面の切り替えより上に 1 つだけ置く。
 * 状態を確かめられないときは、利用者を閉じ込めないようにそのまま閉じる。
 */
export function ToolsCloseGuard({ overview }: { overview: ToolsOverview }): ReactElement | null {
    const { client, host } = useToolsRuntime();
    const now = useNow();
    const rememberId = useId();
    const [phase, setPhase] = useState<Phase>({ step: "idle" });
    const [remember, setRemember] = useState(false);
    const [snapshot, setSnapshot] = useState<JobSummary[]>([]);
    const closing = useRef(false);

    const closeWindow = () => {
        if (closing.current) return;
        closing.current = true;
        host.closeWindow().catch((error: unknown) => {
            closing.current = false;
            console.error("[tools] failed to close the window", error);
        });
    };

    const stopJobs = (jobs: readonly JobSummary[], mode: "graceful" | "force") =>
        Promise.allSettled(
            jobs
                .filter((job) => mode === "force" || job.state !== "stopping")
                .map((job) => client.tools_job_stop({ jobId: job.job_id, mode })),
        );

    const handleCloseRequest = useEffectEvent(async () => {
        if (phase.step !== "idle") return;
        try {
            const [list, settings, platform] = await Promise.all([
                client.tools_job_list({ limit: LIST_LIMIT, before: null }),
                client.tools_settings_get(),
                client.tools_platform(),
            ]);
            const blocking = closeBlockingJobs(list.jobs);
            const decision = decideClose({
                blockingJobs: blocking.length,
                onClose: settings.on_close,
                keepsRunningAfterExit: platform.keeps_running_after_exit,
            });
            if (decision === "close") {
                closeWindow();
                return;
            }
            const jobIds = blocking.map((job) => job.job_id);
            setSnapshot(blocking);
            setRemember(false);
            if (decision === "stop_then_close") {
                setPhase({ step: "stopping", jobIds });
                void stopJobs(blocking, "graceful");
                return;
            }
            setPhase({
                step: "asking",
                jobIds,
                settings,
                canKeepRunning: platform.keeps_running_after_exit,
            });
        } catch (error) {
            console.error("[tools] failed to check running jobs before closing", error);
            closeWindow();
        }
    });

    useEffect(() => host.onCloseRequested(() => void handleCloseRequest()), [host]);

    const tracked =
        phase.step === "idle"
            ? []
            : phase.jobIds.map(
                  (jobId) =>
                      overview.jobs.find((job) => job.job_id === jobId) ??
                      snapshot.find((job) => job.job_id === jobId),
              );
    const jobs = tracked.filter((job): job is JobSummary => job !== undefined);
    const remaining = closeBlockingJobs(jobs);

    const allStopped = phase.step === "stopping" && remaining.length === 0;
    const closeWhenStopped = useEffectEvent(closeWindow);
    useEffect(() => {
        if (allStopped) closeWhenStopped();
    }, [allStopped]);

    if (phase.step === "idle") return null;

    const choose = (choice: CloseChoice) => {
        if (phase.step !== "asking") return;
        if (remember) {
            client
                .tools_settings_set({ ...phase.settings, on_close: rememberedSetting(choice) })
                .catch((error: unknown) => {
                    console.warn("[tools] failed to save the close setting", error);
                });
        }
        if (choice === "keep_running") {
            closeWindow();
            return;
        }
        setPhase({ step: "stopping", jobIds: phase.jobIds });
        void stopJobs(remaining, "graceful");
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
                            ? t("desktop.toolsClose.title", { count: jobs.length })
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
                {phase.step === "asking" && (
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
                )}
                <AlertDialogFooter>
                    <Button variant="ghost" onClick={cancel}>
                        {t("desktop.toolsClose.cancelButton")}
                    </Button>
                    {phase.step === "stopping" ? (
                        <Button
                            variant="outline"
                            className="text-destructive hover:text-destructive"
                            onClick={() => {
                                void stopJobs(remaining, "force").then(closeWindow);
                            }}
                        >
                            {t("desktop.toolsClose.forceCloseButton")}
                        </Button>
                    ) : phase.canKeepRunning ? (
                        <>
                            <Button variant="outline" onClick={() => choose("stop")}>
                                {t("desktop.toolsClose.stopThenCloseButton")}
                            </Button>
                            <Button onClick={() => choose("keep_running")}>
                                {t("desktop.toolsClose.keepRunningButton")}
                            </Button>
                        </>
                    ) : (
                        <Button onClick={() => choose("stop")}>
                            {t("desktop.toolsClose.stopThenCloseButton")}
                        </Button>
                    )}
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}
