import { act, fireEvent, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { JobDetail, ToolDescribe, ToolValues } from "./api";
import { ToolsRuntimeProvider } from "./client";
import { type FakeJob, fakeRequest } from "./fakeClient";
import { GensfenFormView } from "./GensfenFormView";
import fixtures from "./preview/describeFixtures.json";
import { createTestRuntime, testJob, testNnue } from "./testSupport";

const descriptions = fixtures as unknown as Record<string, ToolDescribe>;
const OUT = "/data/gen/20261215-gensfen";
const previousValues: ToolValues = {
    eval_file: "/app-data/nnue/plain.nnue",
    nodes: "5000",
    games: "100",
    out_dir: OUT,
};

const previousJob = (overrides: Partial<JobDetail>, stderr = ""): FakeJob => ({
    detail: testJob({
        job_id: "previous",
        tool_id: "bundled:gensfen",
        tool_name: "gensfen",
        state: "finished",
        outcome: "stopped",
        resumable: true,
        request: fakeRequest({
            values: previousValues,
            resources: { writes: [OUT], read_roots: [], nnue_ids: ["plain"], engine_ids: [] },
        }),
        ...overrides,
    }),
    stdout: "",
    stderr,
    speed: 0,
});

function setup(options: { values?: ToolValues; resume?: boolean; jobs?: FakeJob[] } = {}) {
    const test = createTestRuntime({
        descriptions,
        jobs: options.jobs ?? [],
        nnues: [testNnue("plain", { displayName: "plain.nnue" })],
        files: { [OUT]: { bytes: 0, records: null } },
        engineOptions: { "reg-suisho": { engineDir: "/engines/s", options: [] } },
    });
    const onStarted = vi.fn();
    render(
        <StrictMode>
            <ToolsRuntimeProvider value={test.runtime}>
                <GensfenFormView
                    request={{
                        toolId: "bundled:gensfen",
                        values: options.values ?? {},
                        title: null,
                        parentJobId: options.resume ? "previous" : null,
                        resume: options.resume ?? false,
                    }}
                    onBack={() => {}}
                    onStarted={onStarted}
                />
            </ToolsRuntimeProvider>
        </StrictMode>,
    );
    return { ...test, onStarted };
}

const settle = async (ms = 500) => {
    await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
    });
    await act(async () => {
        await vi.advanceTimersByTimeAsync(ms);
    });
};
const lastCall = (calls: { name: string; args: unknown }[], name: string) =>
    calls.filter((call) => call.name === name).at(-1)?.args;
const valuesOf = (calls: { name: string; args: unknown }[]) =>
    (lastCall(calls, "validate") as { values: ToolValues } | undefined)?.values;

describe("GensfenFormView", () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it("評価関数・1 手の思考・出力先が決まるまで、検証を呼ばずに入力を促す", async () => {
        const { fake } = setup();
        await settle();
        expect(screen.queryByRole("alert")).toBeNull();
        expect(screen.getAllByText("必須の項目を入れると実行できます。").length).toBeGreaterThan(0);
        expect(valuesOf(fake.calls)).toBeUndefined();
    });

    it("既定はツールの中のエンジンで、選んだ 1 手の思考だけを送る", async () => {
        const { fake } = setup();
        await settle();
        fireEvent.change(screen.getByLabelText("評価関数"), { target: { value: "plain" } });
        fireEvent.change(screen.getByLabelText("1 手の思考"), { target: { value: "5000" } });
        fireEvent.change(screen.getByLabelText("出力先のフォルダ"), {
            target: { value: "/data/gen/a" },
        });
        await settle();
        expect(valuesOf(fake.calls)).toEqual({
            eval_file: "/app-data/nnue/plain.nnue",
            nodes: "5000",
            out_dir: "/data/gen/a",
        });

        fireEvent.click(screen.getByRole("button", { name: "秒読み" }));
        fireEvent.change(screen.getByLabelText("1 手の思考"), { target: { value: "0.5" } });
        await settle();
        expect(valuesOf(fake.calls)).toMatchObject({ byoyomi: "500" });
        expect(valuesOf(fake.calls)).not.toHaveProperty("nodes");
    });

    it("外部の USI エンジンに切り替えると、native=false と登録済みのエンジンを送る", async () => {
        const { fake } = setup({ values: { ...previousValues, out_dir: "/data/gen/b" } });
        await settle();
        fireEvent.click(screen.getByRole("button", { name: "外部の USI エンジン" }));
        fireEvent.change(screen.getByLabelText("エンジン"), { target: { value: "reg-suisho" } });
        await settle();
        const values = valuesOf(fake.calls);
        expect(values).toMatchObject({ native: false, engine_path: "engine:reg-suisho" });
        expect(values).not.toHaveProperty("eval_file");
        expect(screen.queryByLabelText("評価関数")).toBeNull();
    });

    it("前の生成と同じ置き場に、生成ごとのフォルダを提案する", async () => {
        const { fake } = setup({ jobs: [previousJob({})] });
        await settle();
        fireEvent.change(screen.getByLabelText("評価関数"), { target: { value: "plain" } });
        fireEvent.change(screen.getByLabelText("1 手の思考"), { target: { value: "5000" } });
        await settle();
        expect(valuesOf(fake.calls)?.out_dir).toBe("/data/gen/20261216-1343-gensfen-plain");
    });

    describe("止めたジョブの続きから", () => {
        const resumeValues = { ...previousValues, resume: true };

        it("前回の引数に続きからの引数を足したものを、変えずに送る", async () => {
            const { fake, onStarted } = setup({
                values: resumeValues,
                resume: true,
                jobs: [previousJob({})],
            });
            await settle();
            expect(valuesOf(fake.calls)).toEqual(resumeValues);
            expect(screen.queryByLabelText("対局数")).toBeNull();
            expect(screen.queryByText(/lock/)).toBeNull();
            fireEvent.click(screen.getAllByRole("button", { name: "続きから実行する" })[0]);
            await settle();
            expect(lastCall(fake.calls, "startJob")).toMatchObject({
                values: resumeValues,
                parentJobId: "previous",
                uses: { nnueIds: ["plain"] },
            });
            expect(onStarted).toHaveBeenCalledOnce();
        });

        it("強制停止で終わったジョブは、lock が残っているかもしれないと案内する", async () => {
            setup({
                values: resumeValues,
                resume: true,
                jobs: [previousJob({ outcome: "killed" })],
            });
            await settle();
            expect(screen.getByText("出力先に lock が残っているかもしれません")).toBeTruthy();
            expect(screen.getByText(/「.gensfen.lock」を削除して/)).toBeTruthy();
            expect(screen.queryByRole("button", { name: /lock を外す/ })).toBeNull();
        });

        it("lock が残っていて始められなかったジョブは、残っていると案内し、出力先を開ける", async () => {
            const { fake } = setup({
                values: resumeValues,
                resume: true,
                jobs: [
                    previousJob(
                        { outcome: "failed" },
                        "Error: out-dir is locked by another gensfen process: /data/gen\n",
                    ),
                ],
            });
            await settle();
            expect(screen.getByText("出力先に lock が残っています")).toBeTruthy();
            fireEvent.click(screen.getByRole("button", { name: "出力先を開く" }));
            await settle();
            expect(lastCall(fake.calls, "revealPath")).toEqual({
                jobId: "previous",
                target: "artifact",
                path: OUT,
            });
        });
    });
});
