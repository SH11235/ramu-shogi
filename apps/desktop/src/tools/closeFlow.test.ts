import { describe, expect, it } from "vitest";
import { closeBlockingJobs, rememberedSetting } from "./closeFlow";

describe("closeBlockingJobs", () => {
    it("止まり終わっていないジョブを待つ対象にし、ツールだけ残ったジョブも待つ", () => {
        const jobs = [
            { id: "a", state: "running", outcome: null },
            { id: "b", state: "launching", outcome: null },
            { id: "c", state: "stopping", outcome: null },
            { id: "d", state: "orphaned", outcome: null },
            { id: "e", state: "finished", outcome: "completed" },
            { id: "f", state: "interrupted", outcome: null },
        ];
        expect(closeBlockingJobs(jobs).map((job) => job.id)).toEqual(["a", "b", "c", "d"]);
    });

    it("状態を確かめられないジョブは、閉じる妨げにしない", () => {
        expect(closeBlockingJobs([{ state: "unknown", outcome: null }])).toEqual([]);
        expect(closeBlockingJobs([{ state: "finished", outcome: "new-outcome" }])).toEqual([]);
    });
});

describe("rememberedSetting", () => {
    it("選んだ閉じ方を、次からの既定にする", () => {
        expect(rememberedSetting("keep_running")).toBe("keep_running");
        expect(rememberedSetting("stop")).toBe("stop");
    });
});
