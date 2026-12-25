import { act, fireEvent, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { JobDetail, ToolDescribe, ToolValues } from "./api";
import { ToolsRuntimeProvider } from "./client";
import { type FakeJob, type FakeToolsOptions, fakeRequest } from "./fakeClient";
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

function setup(
    options: {
        values?: ToolValues;
        jobs?: FakeJob[];
        failures?: FakeToolsOptions["failures"];
    } = {},
) {
    const test = createTestRuntime({
        descriptions,
        failures: options.failures,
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
                        parentJobId: options.values ? "previous" : null,
                        resume: false,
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
const valuesOf = (calls: { name: string; args: unknown }[]) =>
    (
        calls.filter((call) => call.name === "validate").at(-1)?.args as
            | { values: ToolValues }
            | undefined
    )?.values;

describe("GensfenFormView", () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it("もう一度では元の生成と同じ親の別フォルダを提案する", async () => {
        const { fake } = setup({ values: previousValues });
        await settle();
        const values = valuesOf(fake.calls);
        expect(values?.out_dir).toMatch(/^\/data\/gen\/\d{8}-\d{4}-gensfen-plain$/);
        expect(values?.nodes).toBe("5000");
    });

    it("評価関数・1 手の思考・出力先が決まるまで、検証を呼ばずに入力を促す", async () => {
        const { fake } = setup();
        await settle();
        expect(screen.queryByRole("alert")).toBeNull();
        expect((screen.getByLabelText("出力先のフォルダ") as HTMLInputElement).value).toBe("");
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
        fireEvent.click(screen.getByRole("button", { name: "USI エンジンを起動する" }));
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

    it("前の生成の記録を読めなくても、出力先の提案なしで設定画面を開く", async () => {
        const { fake } = setup({
            jobs: [previousJob({})],
            failures: { getJob: { code: "jobRecordUnreadable", message: "broken", detail: null } },
        });
        await settle();
        expect(screen.getByLabelText("評価関数")).toBeTruthy();
        fireEvent.change(screen.getByLabelText("評価関数"), { target: { value: "plain" } });
        fireEvent.change(screen.getByLabelText("1 手の思考"), { target: { value: "5000" } });
        await settle();
        expect((screen.getByLabelText("出力先のフォルダ") as HTMLInputElement).value).toBe("");
        expect(valuesOf(fake.calls)).toBeUndefined();
    });

    it("生成の方法で使えない引数は「詳細」に並べず、片側ごとの指定は汎用のフォームに任せる", async () => {
        setup({ values: { ...previousValues, usi_options_black: ["Threads=2"] } });
        await settle();
        // 専用の画面の欄 (生成の方法) が無く、汎用のフォームで開いている。
        expect(screen.queryByRole("button", { name: "USI エンジンを起動する" })).toBeNull();
    });

    it("評価関数の場所を読めなかったら、理由を出して実行させない", async () => {
        setup({
            values: { ...previousValues, out_dir: "/data/gen/c" },
            failures: { nnuePaths: { code: "nnueNotFound", message: "gone", detail: null } },
        });
        await settle();
        expect(screen.queryByText("確かめています")).toBeNull();
        expect(
            screen.getAllByText(/選んだ評価関数・エンジンの設定を読めませんでした/).length,
        ).toBeGreaterThan(0);
        expect(screen.getByRole("button", { name: "もう一度確かめる" })).toBeTruthy();
    });
});
