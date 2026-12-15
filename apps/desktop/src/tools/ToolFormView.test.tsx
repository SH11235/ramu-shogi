import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToolsRuntimeProvider } from "./client";
import type { ToolFormRequest } from "./JobDetailView";
import { ToolFormView } from "./ToolFormView";
import { createTestRuntime, testArg, testDescription } from "./testSupport";
import type { ToolValues } from "./types";

const INPUT = "/data/in.psv";
const OUTPUT = "/data/out.psv";

const description = testDescription("shuffle_psv", [
    testArg("input", {
        required: true,
        value: { kind: "path" },
        ui: { role: "input_file", section: "io" },
    }),
    testArg("output", {
        required: true,
        value: { kind: "path" },
        ui: { role: "output_file", section: "io", dangers: ["overwrites_output"] },
    }),
    testArg("chunk_size", {
        value: { kind: "int" },
        default: ["0"],
        ui: { section: "basic", unit: "records" },
    }),
    testArg("delete_input_after_pass1", {
        value: { kind: "flag", min_values: 0, max_values: 0 },
        ui: { gui: "blocked", dangers: ["deletes_input"] },
    }),
    testArg("job_status_file", { hidden: true, ui: { gui: "internal", section: "job" } }),
]);

function setup(
    values: ToolValues = {},
    files: Record<string, { bytes: number; records: number }> = {},
) {
    const test = createTestRuntime(
        {
            descriptions: { shuffle_psv: description },
            files: { [INPUT]: { bytes: 4000, records: 100 }, ...files },
        },
        vi.fn(async () => {}),
    );
    const request: ToolFormRequest = {
        toolId: "bundled:shuffle_psv",
        values,
        title: null,
        parentJobId: null,
        resume: false,
    };
    const onStarted = vi.fn();
    render(
        <StrictMode>
            <ToolsRuntimeProvider value={test.runtime}>
                <ToolFormView request={request} onBack={() => {}} onStarted={onStarted} />
            </ToolsRuntimeProvider>
        </StrictMode>,
    );
    return { ...test, onStarted };
}

/** 読み込みの結果を描いてから、検証を待つ間だけ時計を進める (描画でかかったタイマーを拾うために分ける)。 */
const settle = async (ms = 500) => {
    await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
    });
    await act(async () => {
        await vi.advanceTimersByTimeAsync(ms);
    });
};

const validateCalls = (calls: { name: string; args: unknown }[]) =>
    calls.filter((call) => call.name === "tools_validate").map((call) => call.args);

describe("ToolFormView", () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it("画面から指定させない引数と内部の引数を並べない", async () => {
        setup();
        await settle();
        expect(screen.getByLabelText("入力ファイル")).toBeTruthy();
        expect(screen.queryByText(/delete-input-after-pass1/)).toBeNull();
        expect(screen.queryByText(/job-status-file/)).toBeNull();
    });

    it("既定値は placeholder で見せ、触るまで values に鍵を作らない", async () => {
        const { fake } = setup();
        await settle();
        const chunk = screen.getByLabelText<HTMLInputElement>("一度にメモリに載せる量");
        expect(chunk.value).toBe("");
        expect(chunk.placeholder).toBe("既定 (0)");
        expect(validateCalls(fake.calls)).toEqual([{ toolId: "bundled:shuffle_psv", values: {} }]);
    });

    it("StrictMode でも、開いたときの検証は 1 回だけ呼ぶ", async () => {
        const { fake } = setup({ input: INPUT });
        await settle();
        expect(validateCalls(fake.calls)).toHaveLength(1);
    });

    it("入力が落ち着いてから 1 回だけ検証し、「既定に戻す」で鍵を消す", async () => {
        const { fake } = setup();
        await settle();
        fake.calls.length = 0;

        const chunk = screen.getByLabelText<HTMLInputElement>("一度にメモリに載せる量");
        fireEvent.change(chunk, { target: { value: "5" } });
        await settle(100);
        fireEvent.change(chunk, { target: { value: "50" } });
        await settle(100);
        fireEvent.change(chunk, { target: { value: "500" } });
        expect(validateCalls(fake.calls)).toHaveLength(0);
        await settle();
        expect(validateCalls(fake.calls)).toEqual([
            { toolId: "bundled:shuffle_psv", values: { chunk_size: "500" } },
        ]);

        fireEvent.click(
            screen.getByRole("button", { name: "一度にメモリに載せる量 を既定に戻す" }),
        );
        await settle();
        expect(validateCalls(fake.calls).at(-1)).toEqual({
            toolId: "bundled:shuffle_psv",
            values: {},
        });
        expect(chunk.value).toBe("");
    });

    it("エラーがある間は実行できず、該当の欄の下にエラーを出す", async () => {
        setup({ input: "/data/missing.psv", output: OUTPUT });
        await settle();
        const run = screen.getByRole<HTMLButtonElement>("button", { name: "実行する" });
        expect(run.disabled).toBe(true);
        expect(screen.getByText("エラーを直すと実行できます。")).toBeTruthy();
        expect(screen.getByRole("alert").textContent).toContain("/data/missing.psv");
    });

    it("上書きが無ければ、そのまま始めてジョブの詳細へ移る", async () => {
        const { fake, onStarted } = setup({ input: INPUT, output: OUTPUT });
        await settle();
        fireEvent.click(screen.getByRole("button", { name: "実行する" }));
        await settle(0);
        const start = fake.calls.find((call) => call.name === "tools_job_start");
        expect(start?.args).toMatchObject({
            toolId: "bundled:shuffle_psv",
            values: { input: INPUT, output: OUTPUT },
            confirmedOverwrites: [],
            parentJobId: null,
        });
        expect(onStarted).toHaveBeenCalledTimes(1);
    });

    it("上書きがあるときは 1 回確かめてから、確かめたパスを付けて始める", async () => {
        const { fake, onStarted } = setup(
            { input: INPUT, output: OUTPUT },
            { [OUTPUT]: { bytes: 4000, records: 100 } },
        );
        await settle();
        expect(screen.getByText("上書きします")).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: "実行する" }));
        expect(fake.calls.some((call) => call.name === "tools_job_start")).toBe(false);

        const dialog = screen.getByRole("alertdialog");
        expect(within(dialog).getByText(OUTPUT)).toBeTruthy();
        fireEvent.click(within(dialog).getByRole("button", { name: "上書きして実行する" }));
        await settle(0);
        const start = fake.calls.find((call) => call.name === "tools_job_start");
        expect(start?.args).toMatchObject({ confirmedOverwrites: [OUTPUT] });
        expect(onStarted).toHaveBeenCalledTimes(1);
    });
});
