import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ToolValues } from "./api";
import { ToolsRuntimeProvider } from "./client";
import type { FakeToolsOptions } from "./fakeClient";
import type { ToolFormRequest } from "./JobDetailView";
import { ToolFormView } from "./ToolFormView";
import { createTestRuntime, testArg, testDescription } from "./testSupport";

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
    failures: FakeToolsOptions["failures"] = {},
) {
    const test = createTestRuntime({
        descriptions: { shuffle_psv: description },
        files: { [INPUT]: { bytes: 4000, records: 100 }, ...files },
        failures,
    });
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

/** 確認の欄の主ボタン (狭い幅の帯にも同じ名前のボタンがある)。 */
const runButton = () => screen.getAllByRole<HTMLButtonElement>("button", { name: "実行する" })[0];

const validateCalls = (calls: { name: string; args: unknown }[]) =>
    calls.filter((call) => call.name === "validate").map((call) => call.args);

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
        expect(chunk.placeholder).toBe("既定 (全部を一度に載せる)");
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
        const run = runButton();
        expect(run.disabled).toBe(true);
        expect(screen.getByText("エラーを直すと実行できます。")).toBeTruthy();
        const alert = screen.getByRole("alert");
        expect(alert.textContent).toContain("「入力ファイル」に指定した入力が見つかりません。");
        expect(alert.textContent).toContain("/data/missing.psv");
    });

    it("確認の欄のエラーを押すと、該当の欄へ移る", async () => {
        setup({ input: "/data/missing.psv", output: OUTPUT });
        await settle();
        const scrolled = vi.fn();
        Element.prototype.scrollIntoView = scrolled;
        fireEvent.click(
            screen.getByRole("button", {
                name: "「入力ファイル」に指定した入力が見つかりません。",
            }),
        );
        expect(scrolled).toHaveBeenCalled();
        expect(document.activeElement).toBe(screen.getByLabelText("入力ファイル"));
    });

    it("前の設定から戻せなかった値は欄で知らせ、直すまで実行させない", async () => {
        setup({ input: INPUT, output: OUTPUT, chunk_size: ["1", "2"] });
        await settle();
        expect(screen.getByText(/前の設定の値「1、2」はこの欄に入れられません/)).toBeTruthy();
        const run = screen.getAllByRole<HTMLButtonElement>("button", { name: "実行する" })[0];
        expect(run.disabled).toBe(true);
        fireEvent.change(screen.getByLabelText("一度にメモリに載せる量"), {
            target: { value: "5" },
        });
        await settle();
        expect(screen.queryByText(/前の設定の値/)).toBeNull();
        expect(run.disabled).toBe(false);
    });

    it("上書きが無ければ、そのまま始めてジョブの詳細へ移る", async () => {
        const { fake, onStarted } = setup({ input: INPUT, output: OUTPUT });
        await settle();
        fireEvent.click(runButton());
        await settle(0);
        const start = fake.calls.find((call) => call.name === "startJob");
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
        fireEvent.click(runButton());
        expect(fake.calls.some((call) => call.name === "startJob")).toBe(false);

        const dialog = screen.getByRole("alertdialog");
        expect(within(dialog).getByText(OUTPUT)).toBeTruthy();
        fireEvent.click(within(dialog).getByRole("button", { name: "上書きして実行する" }));
        await settle(0);
        const start = fake.calls.find((call) => call.name === "startJob");
        expect(start?.args).toMatchObject({ confirmedOverwrites: [OUTPUT] });
        expect(onStarted).toHaveBeenCalledTimes(1);
    });

    it("確認を出した後に入力が変わったら、前の確認では始めない", async () => {
        const { fake } = setup(
            { input: INPUT, output: OUTPUT },
            { [OUTPUT]: { bytes: 4000, records: 100 } },
        );
        await settle();
        fireEvent.click(runButton());
        expect(screen.getByRole("alertdialog")).toBeTruthy();
        fireEvent.change(screen.getByLabelText("一度にメモリに載せる量"), {
            target: { value: "7" },
        });
        // 入力が変わった時点で、前の入力に対する確認は閉じる (検証の応答を待たない)。
        expect(screen.queryByRole("alertdialog")).toBeNull();
        expect(runButton().disabled).toBe(true);
        await settle();
        expect(fake.calls.some((call) => call.name === "startJob")).toBe(false);
    });

    it("起動を上書きの未確認で断られたら、確かめ直して対象のパスをもう一度出す", async () => {
        const { fake, onStarted } = setup({ input: INPUT, output: OUTPUT });
        await settle();
        // 検証の後に、出力先にファイルができた。
        fake.addFile(OUTPUT, { bytes: 10, records: 1 });
        fireEvent.click(runButton());
        await settle();
        expect(onStarted).not.toHaveBeenCalled();
        expect(
            screen.getAllByText(/出力先に、確かめた後でファイルができました/).length,
        ).toBeGreaterThan(0);
        expect(screen.getByText("上書きします")).toBeTruthy();

        fireEvent.click(runButton());
        const dialog = screen.getByRole("alertdialog");
        fireEvent.click(within(dialog).getByRole("button", { name: "上書きして実行する" }));
        await settle(0);
        expect(onStarted).toHaveBeenCalledTimes(1);
    });

    it("起動の応答を待つ間は、開き直したフォームからも 2 つ目を始めない", async () => {
        let resolveStart: (value: { job_id: string }) => void = () => {};
        const first = setup({ input: INPUT, output: OUTPUT });
        const original = first.runtime.client.startJob;
        const startCalls = vi.fn();
        first.runtime.client.startJob = (request) => {
            startCalls(request);
            return new Promise((resolve) => {
                resolveStart = resolve;
            });
        };
        await settle();
        fireEvent.click(runButton());
        expect(startCalls).toHaveBeenCalledTimes(1);

        // 同じ窓口でフォームを開き直す。
        cleanup();
        const onStarted = vi.fn();
        render(
            <StrictMode>
                <ToolsRuntimeProvider value={first.runtime}>
                    <ToolFormView
                        request={{
                            toolId: "bundled:shuffle_psv",
                            values: { input: INPUT, output: OUTPUT },
                            title: null,
                            parentJobId: null,
                            resume: false,
                        }}
                        onBack={() => {}}
                        onStarted={onStarted}
                    />
                </ToolsRuntimeProvider>
            </StrictMode>,
        );
        await settle();
        fireEvent.click(runButton());
        expect(startCalls).toHaveBeenCalledTimes(1);
        expect(screen.getAllByText(/前の実行の開始を待っています/).length).toBeGreaterThan(0);

        // 前の応答が届いても、開き直した画面を勝手にジョブの詳細へ移さない。
        await act(async () => resolveStart({ job_id: "late" }));
        expect(first.onStarted).not.toHaveBeenCalled();
        expect(onStarted).not.toHaveBeenCalled();
        first.runtime.client.startJob = original;
    });

    it("登録済みのエンジンを選ぶと、保存済みのオプションも送り、読めなければ実行させない", async () => {
        const tournament = testDescription("tournament", [
            testArg("engines", {
                value: { repeatable: true },
                ui: { role: "engine_executable", section: "basic" },
            }),
            testArg("engine_usi_options", {
                value: { repeatable: true },
                ui: { role: "indexed_usi_option", section: "basic" },
            }),
        ]);
        const open = (engineOptions: Parameters<typeof createTestRuntime>[0]["engineOptions"]) => {
            const test = createTestRuntime({
                descriptions: { tournament },
                engineOptions,
            });
            render(
                <ToolsRuntimeProvider value={test.runtime}>
                    <ToolFormView
                        request={{
                            toolId: "bundled:tournament",
                            values: {
                                engines: ["engine:bundled", "engine:reg-suisho"],
                                engine_usi_options: ["1:BookFile=mine.db"],
                            },
                            title: null,
                            parentJobId: null,
                            resume: false,
                        }}
                        onBack={() => {}}
                        onStarted={() => {}}
                    />
                </ToolsRuntimeProvider>,
            );
            return test;
        };
        const { fake } = open({
            "reg-suisho": {
                engineDir: "/engines/suisho",
                options: [
                    { name: "EvalDir", value: "eval", isPath: true },
                    { name: "BookFile", value: "no_book", isPath: false },
                ],
            },
        });
        await settle();
        expect(validateCalls(fake.calls).at(-1)).toEqual({
            toolId: "bundled:tournament",
            values: {
                engines: ["engine:bundled", "engine:reg-suisho"],
                // 保存済みの分が先、利用者が書いた分が後 (ツールは後の同じ名前を優先する)。
                engine_usi_options: [
                    "1:EvalDir=/engines/suisho/eval",
                    "1:BookFile=no_book",
                    "1:BookFile=mine.db",
                ],
            },
        });
        expect(screen.getByText(/登録したエンジンの保存済みのオプションも渡します/)).toBeTruthy();
        cleanup();

        // 登録が消えていて読めないときは、検証も実行もしない。
        const missing = open({});
        await settle();
        expect(validateCalls(missing.fake.calls)).toEqual([]);
        expect(
            screen.getAllByText(/登録したエンジンの設定を読めませんでした/).length,
        ).toBeGreaterThan(0);
        expect(runButton().disabled).toBe(true);
    });

    it("もう一度実行では、前に足した保存済みのオプションを欄に入れず、今の保存値で 1 回だけ送る", async () => {
        const tournament = testDescription("tournament", [
            testArg("engines", {
                value: { repeatable: true },
                ui: { role: "engine_executable", section: "basic" },
            }),
            testArg("engine_usi_options", {
                value: { repeatable: true },
                ui: { role: "indexed_usi_option", section: "basic" },
            }),
        ]);
        const test = createTestRuntime({
            descriptions: { tournament },
            engineOptions: {
                "reg-suisho": {
                    engineDir: "/engines/suisho",
                    options: [
                        { name: "EvalDir", value: "eval2", isPath: true },
                        { name: "BookFile", value: "no_book", isPath: false },
                    ],
                },
            },
        });
        render(
            <ToolsRuntimeProvider value={test.runtime}>
                <ToolFormView
                    request={{
                        toolId: "bundled:tournament",
                        // 前の実行で送った値 (保存済みの分が先頭に足されている)。
                        values: {
                            engines: ["engine:bundled", "engine:reg-suisho"],
                            engine_usi_options: [
                                "1:EvalDir=/engines/suisho/eval",
                                "1:BookFile=no_book",
                                "1:BookFile=mine.db",
                            ],
                        },
                        title: null,
                        parentJobId: "previous",
                        resume: false,
                    }}
                    onBack={() => {}}
                    onStarted={() => {}}
                />
            </ToolsRuntimeProvider>,
        );
        await settle();
        const last = validateCalls(test.fake.calls).at(-1) as
            | { values: Record<string, unknown> }
            | undefined;
        expect(last?.values.engine_usi_options).toEqual([
            "1:EvalDir=/engines/suisho/eval2",
            "1:BookFile=no_book",
            "1:BookFile=mine.db",
        ]);
    });

    it("ジョブの記録に足した分があれば、同じ名前を後から保存しても、利用者が書いた分は残して送る", async () => {
        const tournament = testDescription("tournament", [
            testArg("engines", {
                value: { repeatable: true },
                ui: { role: "engine_executable", section: "basic" },
            }),
            testArg("engine_usi_options", {
                value: { repeatable: true },
                ui: { role: "indexed_usi_option", section: "basic" },
            }),
        ]);
        const test = createTestRuntime({
            descriptions: { tournament },
            engineOptions: {
                // 前の実行のあとで BookFile を保存した。
                "reg-suisho": {
                    engineDir: "/engines/suisho",
                    options: [
                        { name: "EvalDir", value: "eval2", isPath: true },
                        { name: "BookFile", value: "no_book", isPath: false },
                    ],
                },
            },
        });
        render(
            <ToolsRuntimeProvider value={test.runtime}>
                <ToolFormView
                    request={{
                        toolId: "bundled:tournament",
                        values: {
                            engines: ["engine:bundled", "engine:reg-suisho"],
                            engine_usi_options: [
                                "1:EvalDir=/engines/suisho/eval",
                                "1:BookFile=custom.db",
                            ],
                        },
                        title: null,
                        parentJobId: "previous",
                        resume: false,
                        savedEngineOptions: {
                            engine_usi_options: ["1:EvalDir=/engines/suisho/eval"],
                        },
                    }}
                    onBack={() => {}}
                    onStarted={() => {}}
                />
            </ToolsRuntimeProvider>,
        );
        await settle();
        const last = validateCalls(test.fake.calls).at(-1) as
            | { values: Record<string, unknown> }
            | undefined;
        expect(last?.values.engine_usi_options).toEqual([
            "1:EvalDir=/engines/suisho/eval2",
            "1:BookFile=no_book",
            "1:BookFile=custom.db",
        ]);

        fireEvent.click(runButton());
        await settle(0);
        const start = test.fake.calls.find((call) => call.name === "startJob");
        expect(start?.args).toMatchObject({
            uses: {
                savedEngineOptions: {
                    engine_usi_options: ["1:EvalDir=/engines/suisho/eval2", "1:BookFile=no_book"],
                },
            },
        });
    });
});
