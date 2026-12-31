import { t } from "@shogi/i18n";
import { useEffect, useRef, useState } from "react";
import type { JobSummary, JobUpdated } from "./api";
import { useToolsRuntime } from "./client";
import { errorText } from "./errorText";
import { isActiveKind, isSettledKind, jobKind, jobKindView } from "./jobState";
import { subscribe } from "./subscription";

const PAGE_SIZE = 50;

export interface ToolsOverview {
    jobs: JobSummary[];
    loaded: boolean;
    error: string | null;
    hasMore: boolean;
    isLoadingMore: boolean;
    /** アプリを開いたときに、まだ見ていない終了があったジョブ。知らせを出したら `acknowledgeAway` で空にする。 */
    awayJobs: JobSummary[];
    acknowledgeAway(): void;
    /** アプリを開いている間に終わり、まだ見ていないジョブ。見た印を付けると外れる。 */
    endedJobs: JobSummary[];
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
    isLoadingMore: boolean;
    awayJobs: JobSummary[];
    endedJobs: JobSummary[];
}

const INITIAL: OverviewState = {
    jobs: [],
    loaded: false,
    error: null,
    hasMore: false,
    isLoadingMore: false,
    awayJobs: [],
    endedJobs: [],
};

function upsert(jobs: JobSummary[], job: JobSummary): JobSummary[] {
    const index = jobs.findIndex((current) => current.job_id === job.job_id);
    if (index < 0) return [job, ...jobs];
    return jobs.map((current, i) => (i === index ? job : current));
}

function withSeen(job: JobSummary, seen: ReadonlySet<string>): JobSummary {
    return seen.has(job.job_id) ? { ...job, seen: true } : job;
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
    const seen = useRef(new Set<string>());
    // 描画を待たずに次の押下を止めるため、表示用の isLoadingMore とは別に持つ。
    const loadingMore = useRef(false);
    // 動いていると知っているジョブ。ここから終わった状態へ変わったときに、1 回だけ知らせる。
    const running = useRef(new Set<string>());

    useEffect(() => {
        let current = true;
        // 応答の順が入れ替わっても、古い応答で新しい状態を戻さないための通し番号。
        let clock = 0;
        let latestList = 0;
        const fresh = new Map<string, { at: number; job: JobSummary }>();
        const latestGet = new Map<string, number>();
        const load = () => {
            const startedAt = ++clock;
            latestList = startedAt;
            return client.listJobs(PAGE_SIZE, null).then(
                (listed) => {
                    if (!current || startedAt !== latestList) return;
                    // 一覧を頼んだ後に 1 件ずつ読み直したジョブは、そちらが新しい。
                    const page = {
                        ...listed,
                        jobs: listed.jobs.map((job) => {
                            const known = fresh.get(job.job_id);
                            return withSeen(
                                known && known.at > startedAt ? known.job : job,
                                seen.current,
                            );
                        }),
                    };
                    for (const job of page.jobs) {
                        if (isActiveKind(jobKind(job))) running.current.add(job.job_id);
                    }
                    setState((previous) => ({
                        ...previous,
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
                            error: errorText(error),
                        }));
                    }
                },
            );
        };
        reload.current = load;
        load();
        const onUpdated = ({ job_id: jobId }: JobUpdated) => {
            const requestedAt = ++clock;
            latestGet.set(jobId, requestedAt);
            client.getJob(jobId).then(
                (detail) => {
                    const job = withSeen(detail, seen.current);
                    if (!current || latestGet.get(jobId) !== requestedAt) return;
                    fresh.set(jobId, { at: ++clock, job });
                    const kind = jobKind(job);
                    let ended = false;
                    if (isActiveKind(kind)) running.current.add(jobId);
                    else if (running.current.delete(jobId) && isSettledKind(kind)) {
                        ended = !job.seen;
                        if (ended)
                            host.notify({
                                title: job.title,
                                body: t(jobKindView(kind).label),
                            });
                    }
                    setState((previous) => ({
                        ...previous,
                        jobs: upsert(previous.jobs, job),
                        endedJobs: ended ? upsert(previous.endedJobs, job) : previous.endedJobs,
                    }));
                },
                () => {
                    if (current) load();
                },
            );
        };
        const unsubscribe = subscribe(client, async () => {
            const unlisten = await client.onJobUpdated(onUpdated);
            // 購読が成り立つ前に終わったジョブは、終わりの知らせをもう送らないので、ここで読み直す。
            if (current) void load();
            return unlisten;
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
            if (!last || !state.hasMore || loadingMore.current) return;
            loadingMore.current = true;
            setState((previous) => ({ ...previous, isLoadingMore: true }));
            client.listJobs(PAGE_SIZE, last.job_id).then(
                (page) => {
                    loadingMore.current = false;
                    const jobs = page.jobs.map((job) => withSeen(job, seen.current));
                    setState((previous) => ({
                        ...previous,
                        jobs: [
                            ...previous.jobs,
                            ...jobs.filter(
                                (job) =>
                                    !previous.jobs.some((known) => known.job_id === job.job_id),
                            ),
                        ],
                        error: null,
                        hasMore: page.has_more,
                        isLoadingMore: false,
                    }));
                },
                (error: unknown) => {
                    loadingMore.current = false;
                    setState((previous) => ({
                        ...previous,
                        error: errorText(error),
                        isLoadingMore: false,
                    }));
                },
            );
        },
        markSeen: (jobIds) => {
            if (jobIds.length === 0) return;
            const ids = new Set(jobIds);
            for (const id of ids) seen.current.add(id);
            setState((previous) => ({
                ...previous,
                jobs: previous.jobs.map((job) =>
                    ids.has(job.job_id) ? { ...job, seen: true } : job,
                ),
                awayJobs: previous.awayJobs.filter((job) => !ids.has(job.job_id)),
                endedJobs: previous.endedJobs.filter((job) => !ids.has(job.job_id)),
            }));
            client.markSeen(jobIds).catch((error: unknown) => {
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
