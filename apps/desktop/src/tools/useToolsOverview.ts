import { t } from "@shogi/i18n";
import { useEffect, useRef, useState } from "react";
import { useToolsRuntime } from "./client";
import { errorDetail } from "./format";
import { isActiveKind, isSettledKind, jobKind, jobKindView } from "./jobState";
import type { JobSummary } from "./types";

const PAGE_SIZE = 50;

export interface ToolsOverview {
    jobs: JobSummary[];
    loaded: boolean;
    error: string | null;
    hasMore: boolean;
    /** アプリを開いたときに、まだ見ていない終了があったジョブ。知らせを出したら `acknowledgeAway` で空にする。 */
    awayJobs: JobSummary[];
    acknowledgeAway(): void;
    refresh(): void;
    loadMore(): void;
    /** 見た印を付ける (Rust 側にも伝える)。 */
    markSeen(jobIds: string[]): void;
}

interface OverviewState {
    jobs: JobSummary[];
    loaded: boolean;
    error: string | null;
    hasMore: boolean;
    awayJobs: JobSummary[];
}

const INITIAL: OverviewState = {
    jobs: [],
    loaded: false,
    error: null,
    hasMore: false,
    awayJobs: [],
};

function upsert(jobs: JobSummary[], job: JobSummary): JobSummary[] {
    const index = jobs.findIndex((current) => current.job_id === job.job_id);
    if (index < 0) return [job, ...jobs];
    return jobs.map((current, i) => (i === index ? job : current));
}

function isUnseenSettled(job: JobSummary): boolean {
    return !job.seen && isSettledKind(jobKind(job));
}

/**
 * ジョブの一覧を持ち、更新の知らせで 1 件ずつ読み直す。
 * 入口の件数・閉じるときの確認・終わったジョブの知らせが同じ一覧を見るので、画面の切り替えより上で 1 つだけ使う。
 */
export function useToolsOverview(): ToolsOverview {
    const { client, host } = useToolsRuntime();
    const [state, setState] = useState<OverviewState>(INITIAL);
    const reload = useRef<() => void>(() => {});
    // 動いていると知っているジョブ。ここから終わった状態へ変わったときに、1 回だけ知らせる。
    const running = useRef(new Set<string>());

    useEffect(() => {
        let current = true;
        const load = () =>
            client.tools_job_list({ limit: PAGE_SIZE, before: null }).then(
                (page) => {
                    if (!current) return;
                    for (const job of page.jobs) {
                        if (isActiveKind(jobKind(job))) running.current.add(job.job_id);
                    }
                    setState((previous) => ({
                        jobs: page.jobs,
                        loaded: true,
                        error: null,
                        hasMore: page.has_more,
                        awayJobs: previous.loaded
                            ? previous.awayJobs
                            : page.jobs.filter(isUnseenSettled),
                    }));
                },
                (error: unknown) => {
                    if (current) {
                        setState((previous) => ({
                            ...previous,
                            loaded: true,
                            error: errorDetail(error),
                        }));
                    }
                },
            );
        reload.current = load;
        load();
        const unsubscribe = client.onJobUpdated((jobId) => {
            client.tools_job_get({ jobId }).then(
                (job) => {
                    if (!current) return;
                    const kind = jobKind(job);
                    if (isActiveKind(kind)) running.current.add(jobId);
                    else if (running.current.delete(jobId) && isSettledKind(kind)) {
                        host.notify({
                            title: job.title,
                            body: t(jobKindView(kind).label),
                        });
                    }
                    setState((previous) => ({ ...previous, jobs: upsert(previous.jobs, job) }));
                },
                () => {
                    if (current) load();
                },
            );
        });
        return () => {
            current = false;
            unsubscribe();
        };
    }, [client, host]);

    return {
        ...state,
        acknowledgeAway: () =>
            setState((previous) =>
                previous.awayJobs.length === 0 ? previous : { ...previous, awayJobs: [] },
            ),
        refresh: () => reload.current(),
        loadMore: () => {
            const last = state.jobs.at(-1);
            if (!last || !state.hasMore) return;
            client.tools_job_list({ limit: PAGE_SIZE, before: last.job_id }).then(
                (page) =>
                    setState((previous) => ({
                        ...previous,
                        jobs: [
                            ...previous.jobs,
                            ...page.jobs.filter(
                                (job) =>
                                    !previous.jobs.some((known) => known.job_id === job.job_id),
                            ),
                        ],
                        hasMore: page.has_more,
                    })),
                (error: unknown) =>
                    setState((previous) => ({ ...previous, error: errorDetail(error) })),
            );
        },
        markSeen: (jobIds) => {
            if (jobIds.length === 0) return;
            const ids = new Set(jobIds);
            setState((previous) => ({
                ...previous,
                jobs: previous.jobs.map((job) =>
                    ids.has(job.job_id) ? { ...job, seen: true } : job,
                ),
            }));
            client.tools_job_mark_seen({ jobIds }).catch((error: unknown) => {
                console.warn("[tools] failed to mark jobs as seen", error);
            });
        },
    };
}

export interface SettledSummary {
    count: number;
    completed: number;
    failed: number;
    /** 止めた (強制停止を含む)。 */
    stopped: number;
    interrupted: number;
}

/** 終わったジョブの内訳 (知らせの文に使う)。止めたジョブを失敗に数えない。 */
export function summarizeSettled(jobs: readonly JobSummary[]): SettledSummary {
    const summary: SettledSummary = {
        count: jobs.length,
        completed: 0,
        failed: 0,
        stopped: 0,
        interrupted: 0,
    };
    for (const job of jobs) {
        const kind = jobKind(job);
        if (kind === "completed") summary.completed += 1;
        else if (kind === "failed") summary.failed += 1;
        else if (kind === "stopped" || kind === "killed") summary.stopped += 1;
        else if (kind === "interrupted") summary.interrupted += 1;
    }
    return summary;
}

/** 内訳の文 (「完了 1、失敗 1」)。0 件の種類は並べない。 */
export function settledBreakdown(summary: SettledSummary): string {
    const parts = [
        summary.completed > 0
            ? t("desktop.toolsHome.completedCountValue", { count: summary.completed })
            : null,
        summary.failed > 0
            ? t("desktop.toolsHome.failedCountValue", { count: summary.failed })
            : null,
        summary.stopped > 0
            ? t("desktop.toolsHome.stoppedCountValue", { count: summary.stopped })
            : null,
        summary.interrupted > 0
            ? t("desktop.toolsHome.interruptedCountValue", { count: summary.interrupted })
            : null,
    ].filter((part) => part !== null);
    return parts.join(t("desktop.toolsFormat.listSeparator"));
}

export { isUnseenSettled };
