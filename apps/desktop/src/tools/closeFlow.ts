import { type JobKind, jobKind } from "./jobState";
import type { JobSummary, OnCloseSetting } from "./types";

const STILL_RUNNING: readonly JobKind[] = ["launching", "running", "stopping", "orphaned"];

/**
 * 止まり終わるのを待つジョブ。状態を確かめられないジョブ (分からない) は、閉じる妨げにしない。
 * ツールだけ残っているジョブは、終わったと確かめられるまで待つ。
 */
export function closeBlockingJobs<T extends Pick<JobSummary, "state" | "outcome">>(
    jobs: readonly T[],
): T[] {
    return jobs.filter((job) => STILL_RUNNING.includes(jobKind(job)));
}

export type CloseChoice = "keep_running" | "stop";

/** 「次からも同じにする」で保存する既定。 */
export function rememberedSetting(choice: CloseChoice): OnCloseSetting {
    return choice === "keep_running" ? "keep_running" : "stop";
}
