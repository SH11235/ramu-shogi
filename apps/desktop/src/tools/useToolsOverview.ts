import { useEffect, useRef, useState } from "react";
import { useToolsRuntime } from "./client";
import { errorDetail } from "./format";
import { isSettledKind, jobKind } from "./jobState";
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
    const { client } = useToolsRuntime();
    const [state, setState] = useState<OverviewState>(INITIAL);
    const reload = useRef<() => void>(() => {});

    useEffect(() => {
        let current = true;
        const load = () =>
            client.tools_job_list({ limit: PAGE_SIZE, before: null }).then(
                (page) => {
                    if (!current) return;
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
                    if (current) {
                        setState((previous) => ({ ...previous, jobs: upsert(previous.jobs, job) }));
                    }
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
    }, [client]);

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

/** まだ見ていない終了の内訳 (知らせの文に使う)。 */
export function summarizeSettled(jobs: readonly JobSummary[]): {
    count: number;
    completed: number;
    troubled: number;
} {
    const completed = jobs.filter((job) => jobKind(job) === "completed").length;
    return { count: jobs.length, completed, troubled: jobs.length - completed };
}

export { isUnseenSettled };
