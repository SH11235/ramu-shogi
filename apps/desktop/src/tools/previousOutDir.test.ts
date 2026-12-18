import { describe, expect, it, vi } from "vitest";
import type { JobDetail, JobPage } from "./api";
import { previousOutDir } from "./previousOutDir";

const page = (...names: string[]): JobPage =>
    ({
        jobs: names.map((tool_name, index) => ({ job_id: `job-${index}`, tool_name })),
        has_more: false,
    }) as unknown as JobPage;
const detail = (outDir: unknown): JobDetail =>
    ({ request: { values: { out_dir: outDir } } }) as unknown as JobDetail;

describe("previousOutDir", () => {
    it("同じツールの一番新しいジョブの出力先を返す", async () => {
        const getJob = vi.fn(async () => detail("/data/out/a"));
        const client = { listJobs: vi.fn(async () => page("other", "gensfen", "gensfen")), getJob };
        await expect(previousOutDir(client, "gensfen")).resolves.toBe("/data/out/a");
        expect(getJob).toHaveBeenCalledWith("job-1");
    });

    it("同じツールのジョブが無い・出力先が文字列でないときは提案しない", async () => {
        const getJob = vi.fn(async () => detail(["/x"]));
        await expect(
            previousOutDir({ listJobs: async () => page("other"), getJob }, "gensfen"),
        ).resolves.toBeUndefined();
        expect(getJob).not.toHaveBeenCalled();
        await expect(
            previousOutDir({ listJobs: async () => page("gensfen"), getJob }, "gensfen"),
        ).resolves.toBeUndefined();
    });

    it("一覧や記録を読めなくても失敗せず、提案なしにする", async () => {
        const fail = async () => {
            throw new Error("unreadable");
        };
        await expect(
            previousOutDir({ listJobs: fail, getJob: async () => detail("/x") }, "gensfen"),
        ).resolves.toBeUndefined();
        await expect(
            previousOutDir({ listJobs: async () => page("gensfen"), getJob: fail }, "gensfen"),
        ).resolves.toBeUndefined();
    });
});
