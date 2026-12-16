import { describe, expect, it } from "vitest";
import {
    isActiveKind,
    type JobKind,
    jobActions,
    jobKind,
    jobKindView,
    matchesFilter,
    sortJobs,
} from "./jobState";

describe("jobKind", () => {
    it.each([
        ["launching", null, "launching"],
        ["running", null, "running"],
        ["stopping", null, "stopping"],
        ["orphaned", null, "orphaned"],
        ["interrupted", null, "interrupted"],
        ["unknown", null, "unknown"],
        ["finished", "completed", "completed"],
        ["finished", "failed", "failed"],
        ["finished", "stopped", "stopped"],
        ["finished", "killed", "killed"],
    ] as const)("%s / %s は %s", (state, outcome, expected) => {
        expect(jobKind({ state, outcome })).toBe(expected);
    });

    it("強制停止で消えなかったツールが残っている間は、結果があっても「ツールだけ残っている」", () => {
        expect(jobKind({ state: "orphaned", outcome: "killed" })).toBe("orphaned");
        expect(jobKind({ state: "orphaned", outcome: "failed" })).toBe("orphaned");
        expect(
            jobActions(jobKind({ state: "orphaned", outcome: "killed" }), {
                resumable: true,
                hasOutput: true,
            }),
        ).toEqual({ primary: null, secondary: ["force_stop"] });
    });

    it("知らない state と outcome は「分からない」に倒す", () => {
        expect(jobKind({ state: "paused", outcome: null })).toBe("unknown");
        expect(jobKind({ state: "finished", outcome: "exploded" })).toBe("unknown");
        expect(jobKind({ state: "finished", outcome: null })).toBe("unknown");
    });
});

describe("状態の言葉", () => {
    it("起動中とツールだけ残っている状態は「実行中」、強制停止は「止めた」と同じ言葉にする", () => {
        const label = (kind: JobKind) => jobKindView(kind).label;
        expect(label("launching")).toBe(label("running"));
        expect(label("orphaned")).toBe(label("running"));
        expect(label("killed")).toBe(label("stopped"));
        expect(label("stopping")).not.toBe(label("running"));
    });

    it("色を持つのは完了・失敗・中断だけ", () => {
        expect(jobKindView("completed").tone).toBe("success");
        expect(jobKindView("failed").tone).toBe("destructive");
        expect(jobKindView("interrupted").tone).toBe("warning");
        expect(jobKindView("running").tone).toBe("sumi");
    });
});

describe("絞り込み", () => {
    it("停止中は実行中に入れる", () => {
        expect(matchesFilter("stopping", "active")).toBe(true);
        expect(isActiveKind("orphaned")).toBe(true);
    });

    it("失敗・中断には、止めたジョブを入れない", () => {
        expect(matchesFilter("failed", "trouble")).toBe(true);
        expect(matchesFilter("interrupted", "trouble")).toBe(true);
        expect(matchesFilter("stopped", "trouble")).toBe(false);
        expect(matchesFilter("stopped", "all")).toBe(true);
    });

    it("実行中を上に、その下は新しい順に並べる", () => {
        const sorted = sortJobs([
            {
                id: "old-done",
                state: "finished",
                outcome: "completed",
                created_at: "2026-12-13T00:00:00Z",
            },
            { id: "running", state: "running", outcome: null, created_at: "2026-12-12T00:00:00Z" },
            {
                id: "new-failed",
                state: "finished",
                outcome: "failed",
                created_at: "2026-12-15T00:00:00Z",
            },
        ]);
        expect(sorted.map((job) => job.id)).toEqual(["running", "new-failed", "old-done"]);
    });
});

describe("jobActions", () => {
    const options = { resumable: false, hasOutput: true };

    it("実行中のジョブには朱の主ボタンを置かない", () => {
        expect(jobActions("running", options)).toEqual({ primary: null, secondary: ["stop"] });
        expect(jobActions("stopping", options)).toEqual({
            primary: null,
            secondary: ["force_stop"],
        });
    });

    it("完了は主な出力の場所を開く", () => {
        expect(jobActions("completed", options).primary).toBe("open_output");
        expect(jobActions("completed", { ...options, hasOutput: false }).primary).toBeNull();
    });

    it("続きから実行できるときだけ「続きから」を主にする", () => {
        expect(jobActions("interrupted", { ...options, resumable: true })).toEqual({
            primary: "resume",
            secondary: ["restart", "remove"],
        });
        expect(jobActions("failed", options)).toEqual({
            primary: "restart",
            secondary: ["remove"],
        });
    });

    it("「分からない」は、続きから・削除・もう一度を出さず、記録の場所を開く操作だけを出す", () => {
        expect(jobActions("unknown", { resumable: true, hasOutput: true })).toEqual({
            primary: null,
            secondary: ["open_job_dir"],
        });
    });

    it("ツールだけ残っているジョブは強制停止だけ", () => {
        expect(jobActions("orphaned", options).secondary).toEqual(["force_stop"]);
    });
});
