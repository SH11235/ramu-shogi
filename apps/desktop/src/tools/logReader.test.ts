import { describe, expect, it } from "vitest";
import { createLogReader, type LogView } from "./logReader";
import { createTestRuntime, testDescription, testJob } from "./testSupport";

function setup(stdout: string) {
    const test = createTestRuntime({
        descriptions: { shuffle_psv: testDescription("shuffle_psv", []) },
        jobs: [{ detail: testJob({ job_id: "job" }), stdout, stderr: "", speed: 0 }],
    });
    const views: LogView[] = [];
    const reader = createLogReader({
        client: test.runtime.client,
        jobId: "job",
        stream: "stdout",
        onChange: (view) => views.push(view),
    });
    return { ...test, reader, views };
}

const flush = async () => {
    for (let i = 0; i < 5; i++) await Promise.resolve();
};

describe("createLogReader", () => {
    it("読んだ位置を持ち越し、表示済みの末尾を 2 回並べない", async () => {
        const { fake, reader, views } = setup("line 1\n");
        reader.read();
        await flush();
        const job = fake.job("job");
        if (!job) throw new Error("job is missing");
        job.stdout += "line 2\n";
        reader.read();
        await flush();
        // ジョブが終わった後の読み足しでも、増えていなければ同じ文字のまま。
        reader.read();
        await flush();
        expect(views.at(-1)?.text).toBe("line 1\nline 2\n");
    });

    it("読んでいる最中に届いた知らせは、終わった後に 1 回読み直して拾う", async () => {
        const { fake, reader, views } = setup("line 1\n");
        reader.read();
        const job = fake.job("job");
        if (!job) throw new Error("job is missing");
        job.stdout += "line 2\n";
        reader.read();
        reader.read();
        await flush();
        await flush();
        expect(views.at(-1)?.text).toBe("line 1\nline 2\n");
    });

    it("ログが回された後も、前の世代の残りと今の世代の続きを 1 回の読みで拾う", async () => {
        const { fake, reader, views } = setup("line 1\n");
        reader.read();
        await flush();
        const job = fake.job("job");
        if (!job) throw new Error("job is missing");
        job.rotatedStdout = "line 1\nline 2\n";
        job.stdout = "line 3\n";
        reader.read();
        await flush();
        await flush();
        expect(views.at(-1)?.text).toBe("line 1\nline 2\nline 3\n");
    });

    it("捨てた後の応答は渡さない", async () => {
        const { reader, views } = setup("line 1\n");
        reader.read();
        reader.dispose();
        await flush();
        expect(views).toEqual([]);
    });
});
