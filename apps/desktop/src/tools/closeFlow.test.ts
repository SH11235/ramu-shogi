import { describe, expect, it } from "vitest";
import { closeBlockingJobs, decideClose, rememberedSetting } from "./closeFlow";

describe("decideClose", () => {
    const base = { blockingJobs: 2, onClose: "ask", keepsRunningAfterExit: true } as const;

    it("実行中のジョブが無ければ何も聞かずに閉じる", () => {
        expect(decideClose({ ...base, blockingJobs: 0 })).toBe("close");
        expect(decideClose({ ...base, blockingJobs: 0, onClose: "stop" })).toBe("close");
    });

    it("既定が「毎回聞く」なら聞く", () => {
        expect(decideClose(base)).toBe("ask");
    });

    it("既定が「動かしたまま閉じる」なら、そのまま閉じる", () => {
        expect(decideClose({ ...base, onClose: "keep_running" })).toBe("close");
    });

    it("閉じるとジョブも止まる OS では、「動かしたまま閉じる」の既定でも聞き直す", () => {
        expect(
            decideClose({ ...base, onClose: "keep_running", keepsRunningAfterExit: false }),
        ).toBe("ask");
    });

    it("既定が「止めてから閉じる」なら、聞かずに止め始める", () => {
        expect(decideClose({ ...base, onClose: "stop" })).toBe("stop_then_close");
        expect(decideClose({ ...base, onClose: "stop", keepsRunningAfterExit: false })).toBe(
            "stop_then_close",
        );
    });
});

describe("closeBlockingJobs", () => {
    it("起動中・実行中・停止中だけを数える", () => {
        const jobs = [
            { id: 1, state: "launching", outcome: null },
            { id: 2, state: "running", outcome: null },
            { id: 3, state: "stopping", outcome: null },
            { id: 4, state: "orphaned", outcome: null },
            { id: 5, state: "finished", outcome: "completed" },
            { id: 6, state: "interrupted", outcome: null },
            { id: 7, state: "unknown", outcome: null },
        ];
        expect(closeBlockingJobs(jobs).map((job) => job.id)).toEqual([1, 2, 3]);
    });
});

describe("rememberedSetting", () => {
    it("選んだ閉じ方を次からの既定にする", () => {
        expect(rememberedSetting("keep_running")).toBe("keep_running");
        expect(rememberedSetting("stop")).toBe("stop");
    });
});
