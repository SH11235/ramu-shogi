import { jobKind } from "./jobState";
import type { JobSummary, OnCloseSetting } from "./types";

/** 閉じると止まる・止める対象になるジョブ (runner が見張っているもの)。 */
export function closeBlockingJobs<T extends Pick<JobSummary, "state" | "outcome">>(
    jobs: readonly T[],
): T[] {
    return jobs.filter((job) => {
        const kind = jobKind(job);
        return kind === "launching" || kind === "running" || kind === "stopping";
    });
}

export type CloseDecision = "close" | "ask" | "stop_then_close";

/**
 * ウィンドウを閉じる要求への応じ方。
 * 動かしたまま閉じられない OS では、「動かしたまま閉じる」の既定を持っていても聞き直す
 * (聞かずに閉じるとジョブが黙って止まる)。
 */
export function decideClose(input: {
    blockingJobs: number;
    onClose: OnCloseSetting;
    keepsRunningAfterExit: boolean;
}): CloseDecision {
    if (input.blockingJobs === 0) return "close";
    if (input.onClose === "stop") return "stop_then_close";
    if (input.onClose === "keep_running" && input.keepsRunningAfterExit) return "close";
    return "ask";
}

export type CloseChoice = "keep_running" | "stop";

/** 「次からも同じにする」で保存する既定。 */
export function rememberedSetting(choice: CloseChoice): OnCloseSetting {
    return choice === "keep_running" ? "keep_running" : "stop";
}
