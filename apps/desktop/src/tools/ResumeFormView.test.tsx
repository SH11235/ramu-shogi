import { act, fireEvent, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { JobDetail, ToolDescribe, ToolValues } from "./api";
import { ToolsRuntimeProvider } from "./client";
import { type FakeJob, type FakeToolsOptions, fakeRequest } from "./fakeClient";
import fixtures from "./preview/describeFixtures.json";
import { ResumeFormView } from "./ResumeFormView";
import { createTestRuntime, testDescription, testJob, testNnue } from "./testSupport";

const descriptions = fixtures as unknown as Record<string, ToolDescribe>;
const OUT = "/data/gen/20261215-gensfen";
const LOCKED = "out-dir is locked by another gensfen process: /data/gen/.gensfen.lock";
const gensfenValues: ToolValues = {
    eval_file: "/app-data/nnue/plain.nnue",
    nodes: "5000",
    games: "100",
    out_dir: OUT,
};
const resumeValues = { ...gensfenValues, resume: true };

const previousJob = (
    tool: string,
    values: ToolValues,
    overrides: Partial<JobDetail> = {},
    stderr = "",
): FakeJob => ({
    detail: testJob({
        job_id: "previous",
        tool_id: `bundled:${tool}`,
        tool_name: tool,
        state: "finished",
        outcome: "stopped",
        resumable: true,
        request: fakeRequest({
            values,
            resources: { writes: [OUT], read_roots: [], nnue_ids: ["plain"], engine_ids: [] },
        }),
        ...overrides,
    }),
    stdout: "",
    stderr,
    speed: 0,
});

function setup(options: {
    tool?: string;
    values: ToolValues;
    jobs?: FakeJob[];
    descriptions?: Record<string, ToolDescribe>;
    files?: FakeToolsOptions["files"];
    adjustValidation?: FakeToolsOptions["adjustValidation"];
    failures?: FakeToolsOptions["failures"];
    unlocks?: boolean;
    savedEngineOptions?: Record<string, string[]>;
}) {
    const tool = options.tool ?? "gensfen";
    const test = createTestRuntime({
        descriptions: options.descriptions ?? descriptions,
        jobs: options.jobs ?? [],
        nnues: [testNnue("plain", { displayName: "plain.nnue" })],
        files: options.files ?? { [OUT]: { bytes: 0, records: null } },
        adjustValidation: options.adjustValidation,
        failures: options.failures,
    });
    const onStarted = vi.fn();
    render(
        <StrictMode>
            <ToolsRuntimeProvider value={test.runtime}>
                <ResumeFormView
                    request={{
                        toolId: `bundled:${tool}`,
                        values: options.values,
                        title: null,
                        parentJobId: "previous",
                        resume: true,
                        unlocks: options.unlocks,
                        savedEngineOptions: options.savedEngineOptions,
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
const resumeButton = () =>
    screen.getAllByRole<HTMLButtonElement>("button", { name: "続きから実行する" })[0];

describe("ResumeFormView", () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it("前回の引数に続きからの引数を足したものを、変えずに送る", async () => {
        const { fake, onStarted } = setup({
            values: resumeValues,
            jobs: [previousJob("gensfen", gensfenValues)],
        });
        await settle();
        expect(valuesOf(fake.calls)).toEqual(resumeValues);
        expect(screen.queryByLabelText("対局数")).toBeNull();
        expect(screen.queryByText(/前の実行の印/)).toBeNull();
        fireEvent.click(resumeButton());
        await settle();
        expect(lastCall(fake.calls, "startJob")).toMatchObject({
            values: resumeValues,
            parentJobId: "previous",
            uses: { nnueIds: ["plain"] },
        });
        expect(onStarted).toHaveBeenCalledOnce();
    });

    it("足した保存済みのオプションの記録を引き継ぎ、値の先頭に残したまま送る", async () => {
        const values: ToolValues = {
            ...resumeValues,
            engine_path: "engine:reg-suisho",
            usi_options: ["EvalDir=/engines/suisho/eval", "BookFile=custom.db"],
        };
        const savedEngineOptions = { usi_options: ["EvalDir=/engines/suisho/eval"] };
        const { fake } = setup({
            values,
            savedEngineOptions,
            jobs: [previousJob("gensfen", values)],
        });
        await settle();
        fireEvent.click(resumeButton());
        await settle();
        expect(lastCall(fake.calls, "startJob")).toMatchObject({
            values,
            uses: { savedEngineOptions },
        });
    });

    it("前回までに済んだ量を出し、評価関数は呼び名で出す", async () => {
        setup({
            values: resumeValues,
            jobs: [
                previousJob("gensfen", gensfenValues, {
                    progress: {
                        completed: 612_400,
                        total: 2_000_000,
                        skipped: 0,
                        unit: "games",
                        rate: null,
                        eta_secs: null,
                    },
                }),
            ],
        });
        await settle();
        expect(screen.getByText("前回までに済んだ量")).toBeTruthy();
        expect(screen.getByText("612,400 / 2,000,000")).toBeTruthy();
        expect(screen.getAllByText("plain.nnue").length).toBeGreaterThan(0);
        expect(screen.queryByText(/app-data/)).toBeNull();
    });

    it("強制停止で終わっただけのジョブには、前の実行の印の案内を出さない", async () => {
        setup({
            values: resumeValues,
            jobs: [previousJob("gensfen", gensfenValues, { outcome: "killed" })],
        });
        await settle();
        expect(screen.queryByText(/前の実行の印/)).toBeNull();
        expect(screen.queryByText(/\.gensfen\.lock/)).toBeNull();
        expect(resumeButton().disabled).toBe(false);
    });

    it("印を外して続ける見込みなら、そう伝え、検証と開始に元のジョブの id を渡す", async () => {
        const { fake } = setup({
            values: resumeValues,
            unlocks: true,
            jobs: [previousJob("gensfen", gensfenValues, { outcome: "killed" })],
        });
        await settle();
        expect(screen.getByText("前の実行が出力先に残した印を外して続けます。")).toBeTruthy();
        expect(lastCall(fake.calls, "validate")).toMatchObject({ parentJobId: "previous" });
        fireEvent.click(resumeButton());
        await settle();
        expect(lastCall(fake.calls, "startJob")).toMatchObject({ parentJobId: "previous" });
    });

    it("開始が失敗したときは、手で消す案内を出し、出力先を開ける", async () => {
        const { fake } = setup({
            values: resumeValues,
            unlocks: true,
            jobs: [previousJob("gensfen", gensfenValues, { outcome: "killed" })],
            failures: { startJob: { code: "outputConflict", message: "locked", detail: OUT } },
        });
        await settle();
        fireEvent.click(resumeButton());
        await settle();
        expect(screen.getByText("出力先に、前の実行の印が残っています")).toBeTruthy();
        expect(screen.getByText(/\.gensfen\.lock/)).toBeTruthy();
        expect(screen.queryByText("前の実行が出力先に残した印を外して続けます。")).toBeNull();
        fireEvent.click(screen.getByRole("button", { name: "出力先を開く" }));
        await settle();
        expect(lastCall(fake.calls, "revealPath")).toEqual({
            jobId: "previous",
            target: "artifact",
            path: OUT,
        });
    });

    it("検証が前の実行の印で断ったときも、案内を出す", async () => {
        setup({
            values: resumeValues,
            jobs: [previousJob("gensfen", gensfenValues, { outcome: "killed" })],
            adjustValidation: (response) => ({
                ...response,
                validation: {
                    ...response.validation,
                    ok: false,
                    errors: [{ code: "output_conflict", args: ["out_dir"], message: LOCKED }],
                },
            }),
        });
        await settle();
        expect(screen.getByText("出力先に、前の実行の印が残っています")).toBeTruthy();
        expect(resumeButton().disabled).toBe(true);
    });

    it("評価値の付け直しの続きからは、設定の欄を出さず、前回の値をそのまま送る", async () => {
        const values: ToolValues = {
            input: ["/data/teachers/gated.psv"],
            output_dir: "/data/teachers-rescored-d9-plain",
            nnue: "/app-data/nnue/plain.nnue",
            search_depth: "9",
        };
        const { fake } = setup({
            tool: "rescore_psv",
            values,
            jobs: [previousJob("rescore_psv", values)],
            files: { "/data/teachers/gated.psv": { bytes: 4000, records: 100 } },
        });
        await settle();
        expect(screen.getByText(/書きかけのファイルは最初からやり直します/)).toBeTruthy();
        expect(
            screen.getByText(/前回と同じ評価の条件で、まだ済んでいないファイルから続けます/),
        ).toBeTruthy();
        expect(screen.queryByLabelText("探索の深さ")).toBeNull();
        expect(screen.queryByRole("button", { name: "静止探索" })).toBeNull();
        expect(valuesOf(fake.calls)).toEqual(values);
        fireEvent.click(resumeButton());
        await settle();
        expect(lastCall(fake.calls, "startJob")).toMatchObject({
            values,
            parentJobId: "previous",
            uses: { nnueIds: ["plain"] },
        });
    });

    it("続きからの引数が今の定義と合わなければ、送らずに実行を止める", async () => {
        const { fake } = setup({
            tool: "shuffle_psv",
            values: { resume: true },
            descriptions: { shuffle_psv: testDescription("shuffle_psv", [], ["resume"]) },
        });
        await settle();
        expect(
            screen.getAllByText(/続きからの設定が、今のツールと合いません/).length,
        ).toBeGreaterThan(0);
        expect(resumeButton().disabled).toBe(true);
        expect(valuesOf(fake.calls)).toBeUndefined();
    });
});
