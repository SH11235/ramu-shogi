import type { SimpleMessageId } from "@shogi/i18n";
import type { JobSummary } from "./api";

/** 画面が区別するジョブの状態。`state` と `outcome` の組をここで 1 つに畳む。 */
export type JobKind =
    | "launching"
    | "running"
    | "stopping"
    | "completed"
    | "failed"
    | "stopped"
    | "killed"
    | "interrupted"
    | "orphaned"
    | "unknown";

const LIVE_STATES = ["launching", "running", "stopping", "orphaned", "interrupted"] as const;
const OUTCOMES = ["completed", "failed", "stopped", "killed"] as const;

function oneOf<T extends string>(candidates: readonly T[], value: string | null): T | null {
    return candidates.find((candidate) => candidate === value) ?? null;
}

/** 知らない `state`・`outcome` は「分からない」に倒す (操作を出さない側)。 */
/** ツールの新しい版が足した値も届き得るので、`state`・`outcome` は文字列として受ける。 */
export interface JobStateFields {
    state: string;
    outcome: string | null;
}

export function jobKind(job: JobStateFields): JobKind {
    const live = oneOf(LIVE_STATES, job.state);
    if (live) return live;
    if (job.state !== "finished") return "unknown";
    return oneOf(OUTCOMES, job.outcome) ?? "unknown";
}

export type JobMark = "spinner" | "check" | "cross" | "square" | "triangle" | "question";

interface JobKindView {
    label: SimpleMessageId;
    mark: JobMark;
    /** 状態の言葉と印の色。行や面は塗らない。 */
    tone: "sumi" | "success" | "destructive" | "muted" | "warning";
}

const KIND_VIEWS: Record<JobKind, JobKindView> = {
    launching: { label: "desktop.toolsState.runningLabel", mark: "spinner", tone: "sumi" },
    running: { label: "desktop.toolsState.runningLabel", mark: "spinner", tone: "sumi" },
    stopping: { label: "desktop.toolsState.stoppingLabel", mark: "spinner", tone: "sumi" },
    orphaned: { label: "desktop.toolsState.runningLabel", mark: "spinner", tone: "sumi" },
    completed: { label: "desktop.toolsState.completedLabel", mark: "check", tone: "success" },
    failed: { label: "desktop.toolsState.failedLabel", mark: "cross", tone: "destructive" },
    stopped: { label: "desktop.toolsState.stoppedLabel", mark: "square", tone: "muted" },
    killed: { label: "desktop.toolsState.stoppedLabel", mark: "square", tone: "muted" },
    interrupted: {
        label: "desktop.toolsState.interruptedLabel",
        mark: "triangle",
        tone: "warning",
    },
    unknown: { label: "desktop.toolsState.unknownLabel", mark: "question", tone: "muted" },
};

export function jobKindView(kind: JobKind): JobKindView {
    return KIND_VIEWS[kind];
}

export type JobFilter = "all" | "active" | "completed" | "trouble";

const ACTIVE_KINDS: readonly JobKind[] = ["launching", "running", "stopping", "orphaned"];
const TROUBLE_KINDS: readonly JobKind[] = ["failed", "interrupted", "unknown"];

/** 一覧と入口の件数で「実行中」に数える状態。 */
export function isActiveKind(kind: JobKind): boolean {
    return ACTIVE_KINDS.includes(kind);
}

/** 終わって、もう動かない状態 (見た印を付ける対象)。 */
export function isSettledKind(kind: JobKind): boolean {
    return !isActiveKind(kind) && kind !== "unknown";
}

export function matchesFilter(kind: JobKind, filter: JobFilter): boolean {
    switch (filter) {
        case "all":
            return true;
        case "active":
            return isActiveKind(kind);
        case "completed":
            return kind === "completed";
        case "trouble":
            return TROUBLE_KINDS.includes(kind);
    }
}

/** 実行中を上に、その下は新しい順に並べる。 */
export function sortJobs<T extends Pick<JobSummary, "state" | "outcome" | "created_at">>(
    jobs: readonly T[],
): T[] {
    return [...jobs].sort((a, b) => {
        const activeA = isActiveKind(jobKind(a)) ? 0 : 1;
        const activeB = isActiveKind(jobKind(b)) ? 0 : 1;
        if (activeA !== activeB) return activeA - activeB;
        return b.created_at.localeCompare(a.created_at);
    });
}

export type JobAction =
    | "stop"
    | "force_stop"
    | "open_output"
    | "resume"
    | "rerun"
    | "restart"
    | "remove"
    | "open_job_dir";

export interface JobActionSet {
    /** 朱の主ボタン。実行中のジョブには置かない。 */
    primary: JobAction | null;
    secondary: JobAction[];
}

/**
 * 状態ごとに出す操作。「分からない」は、続きから・削除・同じ出力先への起動をさせず、
 * 権限を確かめられるように記録の場所を開く操作だけを出す。
 * runner のいない「ツールだけ残っている」は区切りで止める経路が無いので、強制停止だけを出す。
 */
export function jobActions(
    kind: JobKind,
    options: { resumable: boolean; hasOutput: boolean },
): JobActionSet {
    switch (kind) {
        case "launching":
        case "running":
            return { primary: null, secondary: ["stop"] };
        case "stopping":
        case "orphaned":
            return { primary: null, secondary: ["force_stop"] };
        case "completed":
            return options.hasOutput
                ? { primary: "open_output", secondary: ["rerun", "remove"] }
                : { primary: null, secondary: ["rerun", "remove"] };
        case "failed":
        case "stopped":
        case "killed":
        case "interrupted":
            return options.resumable
                ? { primary: "resume", secondary: ["restart", "remove"] }
                : { primary: "restart", secondary: ["remove"] };
        case "unknown":
            return { primary: null, secondary: ["open_job_dir"] };
    }
}
