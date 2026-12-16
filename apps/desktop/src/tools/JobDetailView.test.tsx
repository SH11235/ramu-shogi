import { act, fireEvent, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { describe, expect, it, vi } from "vitest";
import type { JobDetail, RestartPlan } from "./api";
import { ToolsRuntimeProvider } from "./client";
import { fakeRequest } from "./fakeClient";
import { JobDetailView, type ToolFormRequest } from "./JobDetailView";
import { createTestRuntime, testArg, testDescription, testJob } from "./testSupport";

const resumeFlag = testArg("resume", { value: { kind: "flag", min_values: 0, max_values: 0 } });
const description = testDescription("gensfen", [resumeFlag, testArg("games")], ["resume"]);

function setup(job: Partial<JobDetail>, plan?: () => Promise<RestartPlan>) {
    const test = createTestRuntime({
        descriptions: { gensfen: description, tournament: testDescription("tournament", []) },
        jobs: [
            {
                detail: testJob({
                    job_id: "job",
                    tool_id: "bundled:gensfen",
                    tool_name: "gensfen",
                    request: fakeRequest({ values: { games: "5" } }),
                    ...job,
                }),
                stdout: "",
                stderr: "",
                speed: 0,
            },
        ],
    });
    if (plan) test.runtime.client.restartPlan = plan;
    const onOpenForm = vi.fn<(request: ToolFormRequest) => void>();
    render(
        <StrictMode>
            <ToolsRuntimeProvider value={test.runtime}>
                <JobDetailView
                    jobId="job"
                    onBack={() => {}}
                    onOpenForm={onOpenForm}
                    onSeen={() => {}}
                />
            </ToolsRuntimeProvider>
        </StrictMode>,
    );
    return { ...test, onOpenForm };
}

const flush = () => act(async () => {});
const interrupted = { state: "interrupted", resumable: true } as const;

describe("JobDetailView の続きから・もう一度", () => {
    it("再開の計画が届くまでは「続きから実行」を出さず、「もう一度」も押せない", async () => {
        const { onOpenForm } = setup(interrupted, () => new Promise(() => {}));
        await flush();
        expect(screen.queryByRole("button", { name: "続きから実行" })).toBeNull();
        const restart = screen.getByRole<HTMLButtonElement>("button", {
            name: "最初からもう一度",
        });
        expect(restart.disabled).toBe(true);
        fireEvent.click(restart);
        expect(onOpenForm).not.toHaveBeenCalled();
    });

    it("計画が認めたときだけ、計画の値で設定の画面を開く", async () => {
        const { onOpenForm } = setup(interrupted);
        await flush();
        fireEvent.click(screen.getByRole("button", { name: "続きから実行" }));
        expect(onOpenForm).toHaveBeenCalledWith(
            expect.objectContaining({ values: { games: "5", resume: true }, resume: true }),
        );
    });

    it("計画が断った操作は、元の値で開かずに理由を出す", async () => {
        const refused = { available: false, reason: "tool_changed", values: null } as const;
        const { onOpenForm } = setup(interrupted, async () => ({
            resume: refused,
            rerun: refused,
        }));
        await flush();
        expect(screen.queryByRole("button", { name: "続きから実行" })).toBeNull();
        const restart = screen.getByRole<HTMLButtonElement>("button", {
            name: "最初からもう一度",
        });
        expect(restart.disabled).toBe(true);
        expect(screen.getByText(/ツールが元と変わっている/)).toBeTruthy();
        expect(onOpenForm).not.toHaveBeenCalled();
    });

    it("計画を取れなかったら、理由を出して押させない", async () => {
        setup(interrupted, async () => {
            throw new Error("io");
        });
        await flush();
        expect(screen.getByText(/確かめられませんでした: io/)).toBeTruthy();
    });
});

describe("JobDetailView の場所を開く", () => {
    it("ログは今出しているストリームのファイル名で、記録の場所はパスなしで開く", async () => {
        const { fake } = setup({ state: "unknown" });
        await flush();
        fireEvent.click(screen.getByRole("button", { name: "ログの場所を開く" }));
        await flush();
        fireEvent.click(screen.getByRole("button", { name: "記録の場所を開く" }));
        await flush();
        expect(
            fake.calls.filter((call) => call.name === "revealPath").map((call) => call.args),
        ).toEqual([
            { jobId: "job", target: "log", path: "stdout.log" },
            { jobId: "job", target: "job_dir", path: null },
        ]);
    });

    it("失敗に変わったら、利用者が選んでいなければエラー出力に替える", async () => {
        const { fake } = setup({ state: "running" });
        await flush();
        await act(async () => {
            const job = fake.job("job");
            if (!job) throw new Error("job is missing");
            job.detail.state = "finished";
            job.detail.outcome = "failed";
            job.stderr = "boom\n";
            fake.notifyUpdated("job");
        });
        await flush();
        expect(screen.getByText("boom")).toBeTruthy();
    });
});

describe("JobDetailView の対局評価の結果", () => {
    const summaryCalls = (fake: ReturnType<typeof setup>["fake"]) =>
        fake.calls.filter((call) => call.name === "matchSummary").length;

    it("終わったジョブを開いたときに、集計を 1 回だけ読む (StrictMode でも 2 回にしない)", async () => {
        const { fake } = setup({
            tool_id: "bundled:tournament",
            tool_name: "tournament",
            state: "finished",
            outcome: "completed",
        });
        await flush();
        expect(summaryCalls(fake)).toBe(1);
        fireEvent.click(screen.getByRole("button", { name: "集計し直す" }));
        await flush();
        expect(summaryCalls(fake)).toBe(2);
    });

    it("動いている間は集計を走らせず、終わったら 1 回読む", async () => {
        const { fake } = setup({
            tool_id: "bundled:tournament",
            tool_name: "tournament",
            state: "running",
        });
        await flush();
        expect(summaryCalls(fake)).toBe(0);
        expect(screen.queryByRole("button", { name: "集計し直す" })).toBeNull();
        await act(async () => {
            await fake.client.stopJob("job", "force");
        });
        await flush();
        expect(summaryCalls(fake)).toBe(1);
    });

    it("対局評価でないジョブでは、集計を読まない", async () => {
        const { fake } = setup({ state: "finished", outcome: "completed" });
        await flush();
        expect(summaryCalls(fake)).toBe(0);
    });

    it("止められずに残ったプロセスがあれば、失敗の理由の近くに PID を出す", async () => {
        setup({
            state: "finished",
            outcome: "failed",
            error: "the runner exited before the tool",
            result: {
                schema: 1,
                outcome: "failed",
                exit_code: null,
                signal: 9,
                tool_outcome: null,
                error: "the runner exited before the tool",
                leftover_processes: [4101, 4102],
                artifacts: [],
                resumable: false,
                started_at: null,
                finished_at: "2026-12-16T04:43:00Z",
            },
        });
        await flush();
        expect(screen.getByText(/PID: 4101, 4102/)).toBeTruthy();
    });

    it("結果があっても、ツールだけ残っている間は強制停止をやり直せる", async () => {
        setup({ state: "orphaned", outcome: "killed" });
        await flush();
        expect(screen.getByRole("button", { name: "強制停止" })).toBeTruthy();
        expect(screen.queryByRole("button", { name: "記録を消す" })).toBeNull();
    });

    it("教師の生成が出力先の lock で始められなかったときは、失敗の近くで案内する", async () => {
        const test = createTestRuntime({
            descriptions: { gensfen: description },
            jobs: [
                {
                    detail: testJob({
                        job_id: "job",
                        tool_id: "bundled:gensfen",
                        tool_name: "gensfen",
                        state: "finished",
                        outcome: "failed",
                        request: fakeRequest({ values: { out_dir: "/data/gen" } }),
                    }),
                    stdout: "",
                    stderr: "Error: out-dir is locked by another gensfen process: /data/gen\n",
                    speed: 0,
                },
            ],
        });
        render(
            <ToolsRuntimeProvider value={test.runtime}>
                <JobDetailView
                    jobId="job"
                    onBack={() => {}}
                    onOpenForm={() => {}}
                    onSeen={() => {}}
                />
            </ToolsRuntimeProvider>,
        );
        await flush();
        expect(screen.getByText("出力先に lock が残っています")).toBeTruthy();
        expect(screen.getByRole("button", { name: "出力先を開く" })).toBeTruthy();
    });
});
