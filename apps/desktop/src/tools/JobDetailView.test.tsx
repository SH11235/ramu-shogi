import { act, fireEvent, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { describe, expect, it, vi } from "vitest";
import type {
    JobDetail,
    RestartPlan,
    ToolDescribe,
    ToolStatus,
    ToolSummary,
    ToolsSettings,
} from "./api";
import { ToolsRuntimeProvider } from "./client";
import { fakeRequest } from "./fakeClient";
import { JobDetailView, type ToolFormRequest } from "./JobDetailView";
import { createTestRuntime, testArg, testDescription, testJob } from "./testSupport";

const resumeFlag = testArg("resume", { value: { kind: "flag", min_values: 0, max_values: 0 } });
const description = testDescription("gensfen", [resumeFlag, testArg("games")], ["resume"]);

function setup(job: Partial<JobDetail>, plan?: () => Promise<RestartPlan>, now?: () => Date) {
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
    if (now) test.runtime.now = now;
    const onOpenJob = vi.fn();
    const onOpenForm = vi.fn<(request: ToolFormRequest) => void>();
    render(
        <StrictMode>
            <ToolsRuntimeProvider value={test.runtime}>
                <JobDetailView
                    jobId="job"
                    onOpenJob={onOpenJob}
                    onBack={() => {}}
                    onOpenForm={onOpenForm}
                    onSeen={() => {}}
                />
            </ToolsRuntimeProvider>
        </StrictMode>,
    );
    return { ...test, onOpenForm, onOpenJob };
}

function renderJob(options: {
    descriptions: Record<string, ToolDescribe>;
    job: Partial<JobDetail>;
    stderr?: string;
    externalTools?: ToolSummary[];
    settings?: ToolsSettings;
}) {
    const test = createTestRuntime({
        descriptions: options.descriptions,
        externalTools: options.externalTools,
        settings: options.settings,
        jobs: [
            {
                detail: testJob({ job_id: "job", ...options.job }),
                stdout: "",
                stderr: options.stderr ?? "",
                speed: 0,
            },
        ],
    });
    const onOpenForm = vi.fn<(request: ToolFormRequest) => void>();
    const view = render(
        <ToolsRuntimeProvider value={test.runtime}>
            <JobDetailView
                jobId="job"
                onBack={() => {}}
                onOpenForm={onOpenForm}
                onOpenJob={() => {}}
                onSeen={() => {}}
            />
        </ToolsRuntimeProvider>,
    );
    return { ...test, onOpenForm, unmount: view.unmount };
}

function toolStatus(metrics: Record<string, number>): ToolStatus {
    return {
        schema: 1,
        seq: 9,
        tool: "tournament",
        pid: 1,
        state: "running",
        outcome: null,
        error: null,
        phase: { id: "play", label: "対局", index: 1, count: 1 },
        progress: null,
        current: null,
        message: null,
        metrics,
        artifacts: [],
        resumable: false,
        updated_at: "2026-12-16T04:43:00Z",
    };
}

const flush = () => act(async () => {});
const interrupted = { state: "interrupted", resumable: true } as const;

describe("JobDetailView の続きから・もう一度", () => {
    it("実行中は毎秒経過を更新し、右列が長くても進みの行は内容の高さにする", async () => {
        vi.useFakeTimers();
        try {
            const start = Date.now();
            setup(
                { state: "running", started_at: new Date(start).toISOString() },
                undefined,
                () => new Date(),
            );
            await flush();
            await act(async () => vi.advanceTimersByTimeAsync(1000));
            expect(screen.getByText("経過 1 秒")).toBeTruthy();
            expect(
                document
                    .querySelector("aside")
                    ?.parentElement?.classList.contains("lg:job-detail-grid"),
            ).toBe(true);
        } finally {
            vi.useRealTimers();
        }
    });

    it.each([
        ["教師局面の生成 (12/16 23:40)", null],
        ["生成 (12/16\u200923:40)", null],
        ["手入力", "手入力"],
    ])("再実行で続きの引数を外し、自動の題だけ作り直す %s", async (title, expected) => {
        const { onOpenForm } = setup({
            ...interrupted,
            title,
            progress: {
                completed: 100,
                total: 200,
                skipped: 0,
                unit: "games",
                rate: 1,
                eta_secs: null,
            },
            request: fakeRequest({ values: { games: "5", resume: true } }),
            status: toolStatus({ positions_written: 160 }),
        });
        await flush();
        expect(screen.queryByText("resume")).toBeNull();
        expect(screen.getByText("この回で書いた局面")).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: "最初からもう一度" }));
        expect(onOpenForm).toHaveBeenCalledWith(
            expect.objectContaining({ title: expected, values: { games: "5" }, resume: false }),
        );
    });

    it("再実行では、ジョブの記録にある足した保存済みのオプションを設定の画面へ渡す", async () => {
        const savedEngineOptions = { usi_options: ["EvalDir=/engines/a/eval"] };
        const { onOpenForm } = setup({
            ...interrupted,
            request: fakeRequest({
                values: { games: "5", usi_options: ["EvalDir=/engines/a/eval"] },
                saved_engine_options: savedEngineOptions,
            }),
        });
        await flush();
        fireEvent.click(screen.getByRole("button", { name: "最初からもう一度" }));
        expect(onOpenForm).toHaveBeenCalledWith(expect.objectContaining({ savedEngineOptions }));
    });

    it("同梱エンジンの設定名を省略せず、USI オプションを一つずつ全幅に並べる", async () => {
        renderJob({
            descriptions: {
                rescore_psv: testDescription("rescore_psv", [
                    testArg("engine", { ui: { role: "engine_executable" } }),
                    testArg("usi_options"),
                ]),
            },
            job: {
                tool_name: "rescore_psv",
                tool_id: "bundled:rescore_psv",
                request: fakeRequest({
                    values: {
                        engine: "engine:bundled",
                        usi_options: ["LS_PROGRESS_BUCKETS=8", "FV_SCALE=14"],
                    },
                }),
            },
        });
        await flush();
        expect(screen.getByText("エンジン").classList.contains("truncate")).toBe(false);
        expect(screen.getByText("同梱のエンジン")).toBeTruthy();
        expect(screen.getByText("LS_PROGRESS_BUCKETS=8").closest(".col-span-2")).toBeTruthy();
        expect(screen.getByText("FV_SCALE=14")).toBeTruthy();
    });

    it("停止が済んだら強制停止の確認を閉じる", async () => {
        const { fake } = setup({ state: "stopping" });
        await flush();
        fireEvent.click(screen.getByRole("button", { name: "強制停止" }));
        expect(screen.getByRole("alertdialog")).toBeTruthy();
        await act(async () => fake.advance(1));
        await flush();
        expect(screen.queryByRole("alertdialog")).toBeNull();
    });

    it("続きがある場合はそのジョブを開き、再開を重ねない", async () => {
        const { onOpenJob } = setup(interrupted, async () => ({
            continuation_job_id: "child",
            resume: { available: false, reason: "continued", values: null, unlocks: false },
            rerun: { available: true, reason: null, values: {}, unlocks: false },
        }));
        await flush();
        expect(screen.queryByText("続きから実行")).toBeNull();
        fireEvent.click(screen.getByRole("button", { name: "続きのジョブを見る" }));
        expect(onOpenJob).toHaveBeenCalledWith("child");
    });

    it("付け直しは書きかけのファイルをやり直すと知らせる", async () => {
        const tool = testDescription("rescore_psv", []);
        tool.capabilities.resume.mode = "rerun";
        renderJob({
            descriptions: { rescore_psv: tool },
            job: { ...interrupted, tool_name: "rescore_psv", tool_id: "bundled:rescore_psv" },
        });
        await flush();
        expect(screen.getByText(/書きかけのファイルは最初からやり直します/)).toBeTruthy();
    });

    it("生成の長いログは縦に送り、末尾を表示する", async () => {
        const { fake } = setup({ state: "running" });
        await flush();
        await act(async () => {
            const job = fake.job("job");
            if (!job) throw new Error("job is missing");
            job.stdout = `${"line\n".repeat(100)}end`;
            fake.notifyUpdated("job");
        });
        await flush();
        const log = screen.getByText(/line.*end/).closest("pre");
        expect(log?.matches(".tool-log.max-h-60.overflow-y-auto.overflow-x-hidden")).toBe(true);
    });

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
        const refused = {
            available: false,
            reason: "tool_changed",
            values: null,
            unlocks: false,
        } as const;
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
        expect(screen.getByText("boom").classList.contains("whitespace-pre-wrap")).toBe(true);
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

    it("止められずに残ったプロセスがあれば、数と PID を 1 つの案内で出し、やり直しを主ボタンにしない", async () => {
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
        expect(screen.getByText(/止まらないプロセスが 2 個残っています/)).toBeTruthy();
        expect(screen.getByText("PID 4101, 4102")).toBeTruthy();
        expect(screen.queryByText("失敗しました。")).toBeNull();
        expect(screen.queryByText("the runner exited before the tool")).toBeNull();
        const restart = screen.getByRole("button", { name: "最初からもう一度" });
        expect(restart.className).toContain("border");
    });

    it("結果があっても、ツールだけ残っている間は強制停止をやり直せる", async () => {
        setup({ state: "orphaned", outcome: "killed" });
        await flush();
        expect(screen.getByRole("button", { name: "強制停止" })).toBeTruthy();
        expect(screen.queryByRole("button", { name: "記録を消す" })).toBeNull();
    });

    it("教師の生成が前の実行の印で始められなかったときは、失敗の近くで案内し、出力先を成果物として出す", async () => {
        const { fake } = renderJob({
            descriptions: { gensfen: description },
            job: {
                tool_id: "bundled:gensfen",
                tool_name: "gensfen",
                state: "finished",
                outcome: "failed",
                error: "out-dir is locked by another gensfen process: /data/gen/.gensfen.lock",
                request: fakeRequest({ values: { out_dir: "/data/gen" } }),
            },
            stderr: "Error: out-dir is locked by another gensfen process: /data/gen\n",
        });
        await flush();
        expect(screen.getByText("出力先に、前の実行の印が残っています")).toBeTruthy();
        expect(screen.getByRole("button", { name: "出力先を開く" })).toBeTruthy();
        // 失敗は画面の言葉で言い、ツールの文は補足に出す。
        expect(screen.getByText("失敗しました。")).toBeTruthy();
        expect(
            screen.getByText(/out-dir is locked by another gensfen process: \/data\/gen\//),
        ).toBeTruthy();
        // 前の実行で書けた分が残る出力先を、成果物の行に出す。
        expect(screen.queryByText("成果物はありません。")).toBeNull();
        expect(screen.getByText("途中まで")).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: "出力 の場所を開く" }));
        await flush();
        expect(fake.calls.filter((call) => call.name === "revealPath").at(-1)?.args).toEqual({
            jobId: "job",
            target: "artifact",
            path: "/data/gen",
        });
    });

    it("実行中は、ツールが知らせる組ごとの勝敗を、終わった後と同じ形の表で出す", async () => {
        const { fake } = renderJob({
            descriptions: { tournament: testDescription("tournament", []) },
            job: {
                tool_id: "bundled:tournament",
                tool_name: "tournament",
                state: "running",
                request: fakeRequest({
                    values: {
                        engines: ["engine:bundled", "engine:bundled", "engine:bundled"],
                        engine_labels: ["alpha", "beta", "gamma"],
                    },
                }),
                status: toolStatus({
                    "pair.0-1.wins": 0,
                    "pair.0-1.losses": 12,
                    "pair.0-1.draws": 0,
                    "pair.0-1.games": 12,
                    "pair.0-2.wins": 6,
                    "pair.0-2.losses": 6,
                    "pair.0-2.draws": 0,
                    "pair.0-2.games": 12,
                    "pair.1-2.wins": 4,
                    "pair.1-2.losses": 0,
                    "pair.1-2.draws": 0,
                    "pair.1-2.games": 4,
                }),
            },
        });
        await flush();
        const row = (label: string) =>
            screen
                .getAllByRole("row")
                .find((item) => item.querySelector("th")?.textContent === label)?.textContent;
        expect(row("alpha")).toBe("alpha24618025.0%");
        expect(row("beta")).toBe("beta161600100.0%");
        expect(row("alpha 対 beta")).toBe("alpha 対 beta0 - 12 - 0");
        expect(screen.getByText(/Elo の差は、終わってから集計します/)).toBeTruthy();
        // 組ごとの鍵を、進みの面にツールの名前のまま並べない。
        expect(screen.queryByText(/pair\.0-1/)).toBeNull();
        expect(fake.calls.filter((call) => call.name === "matchSummary")).toEqual([]);
    });

    it("組ごとの勝敗を知らせない実行中の対局評価は、勝敗が出るのを待つと言う", async () => {
        renderJob({
            descriptions: { tournament: testDescription("tournament", []) },
            job: {
                tool_id: "bundled:tournament",
                tool_name: "tournament",
                state: "running",
                status: toolStatus({ sprt_llr: 1.2, sprt_llr_lower: -2.94, sprt_llr_upper: 2.94 }),
            },
        });
        await flush();
        expect(screen.getByText("対局が進むと、勝敗がここに出ます。")).toBeTruthy();
    });

    it("SPRT の LLR が境界に届いて終わったジョブは、SPRT が決着したので終わったと言う", async () => {
        const finished = {
            tool_id: "bundled:tournament",
            tool_name: "tournament",
            state: "finished",
            outcome: "completed",
            progress: {
                completed: 2044,
                total: 4000,
                skipped: 0,
                unit: "games",
                rate: null,
                eta_secs: null,
            },
        } as const;
        const first = renderJob({
            descriptions: { tournament: testDescription("tournament", []) },
            job: {
                ...finished,
                status: toolStatus({ sprt_llr: 2.95, sprt_llr_lower: -2.94, sprt_llr_upper: 2.94 }),
            },
        });
        await flush();
        expect(screen.getByText("SPRT が決着したので終わりました。")).toBeTruthy();
        expect(screen.queryByText("最後まで終わりました。")).toBeNull();
        // 終わった対局評価の LLR は「結果」の 1 か所だけに出す (進みの面には出さない)。
        expect(screen.queryByText("SPRT の LLR")).toBeNull();
        first.unmount();

        renderJob({
            descriptions: { tournament: testDescription("tournament", []) },
            job: {
                ...finished,
                status: toolStatus({ sprt_llr: 1.1, sprt_llr_lower: -2.94, sprt_llr_upper: 2.94 }),
            },
        });
        await flush();
        expect(screen.getByText("最後まで終わりました。")).toBeTruthy();
    });
});

describe("JobDetailView の「この出力を次に使う」", () => {
    const tool = (name: string) => testDescription(name, []);
    const external = (name: string, available: boolean): ToolSummary => ({
        id: `external:${name}`,
        name,
        source: "external",
        available,
        unavailable_reason: available ? null : "schema mismatch",
        about: null,
        capabilities: null,
        rshogi_commit: null,
        features: [],
    });
    const shuffled: Partial<JobDetail> = {
        tool_id: "bundled:shuffle_psv",
        tool_name: "shuffle_psv",
        state: "finished",
        outcome: "completed",
        artifacts: [{ role: "output", path: "/d/o.psv", complete: true }],
    };

    it("勧める順のボタンで出し、設定で外部を選んだツールは外部の id で開く", async () => {
        const { onOpenForm } = renderJob({
            descriptions: {
                shuffle_psv: tool("shuffle_psv"),
                validate_psv: tool("validate_psv"),
                split_psv: tool("split_psv"),
                merge_psv: tool("merge_psv"),
            },
            externalTools: [external("validate_psv", true), external("split_psv", false)],
            settings: {
                external_tools_dir: "/ext",
                prefer_external: ["validate_psv", "split_psv"],
                on_close: "ask",
            },
            // 元のジョブは外部のツールだが、次のツールの置き場は設定で決まる。
            job: { ...shuffled, tool_id: "external:shuffle_psv" },
        });
        await flush();
        expect(screen.getByText("この出力を次に使う")).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: "検査する" }));
        expect(onOpenForm).toHaveBeenLastCalledWith({
            toolId: "external:validate_psv",
            values: { data: "/d/o.psv" },
            title: null,
            parentJobId: null,
            resume: false,
        });
        // 外部が使えないツールは、使える同梱の id で開く。
        fireEvent.click(screen.getByRole("button", { name: "分割する" }));
        expect(onOpenForm).toHaveBeenLastCalledWith(
            expect.objectContaining({ toolId: "bundled:split_psv", values: { input: "/d/o.psv" } }),
        );
    });

    it("今使えないツールは、次の一手に出さない", async () => {
        renderJob({
            descriptions: { shuffle_psv: tool("shuffle_psv"), validate_psv: tool("validate_psv") },
            job: shuffled,
        });
        await flush();
        expect(screen.getByRole("button", { name: "検査する" })).toBeTruthy();
        expect(screen.queryByRole("button", { name: "分割する" })).toBeNull();
        expect(screen.queryByRole("combobox", { name: "ほかの加工…" })).toBeNull();
    });

    it("終わっていないジョブ・書きかけの出力には出さない", async () => {
        renderJob({
            descriptions: { shuffle_psv: tool("shuffle_psv"), validate_psv: tool("validate_psv") },
            job: {
                ...shuffled,
                outcome: "stopped",
                artifacts: [{ role: "output", path: "/d/o.psv", complete: false }],
            },
        });
        await flush();
        expect(screen.queryByText("この出力を次に使う")).toBeNull();
    });
});
