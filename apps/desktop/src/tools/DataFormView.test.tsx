import { act, fireEvent, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ToolDescribe, ToolValues } from "./api";
import { ToolsRuntimeProvider } from "./client";
import { DataFormView, inputTotals } from "./DataFormView";
import { DATA_TOOLS } from "./dataModel";
import fixtures from "./preview/describeFixtures.json";
import { createTestRuntime, testNnue } from "./testSupport";

const descriptions = fixtures as unknown as Record<string, ToolDescribe>;
const INPUT = "/data/teachers/gated.psv";

function setup(
    tool: string,
    values: ToolValues = {},
    options: Partial<Parameters<typeof createTestRuntime>[0]> = {},
    pickedPath: string | null = null,
    parentJobId: string | null = null,
) {
    const test = createTestRuntime(
        {
            descriptions,
            files: { [INPUT]: { bytes: 4_000_000, records: 100_000 } },
            nnues: [testNnue("plain")],
            ...options,
        },
        pickedPath,
    );
    const onStarted = vi.fn();
    render(
        <StrictMode>
            <ToolsRuntimeProvider value={test.runtime}>
                <DataFormView
                    request={{
                        toolId: `bundled:${tool}`,
                        values,
                        title: null,
                        parentJobId,
                        resume: false,
                    }}
                    spec={DATA_TOOLS[tool]}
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

const runButton = () => screen.getAllByRole<HTMLButtonElement>("button", { name: "実行する" })[0];
const lastCall = (calls: { name: string; args: unknown }[], name: string) =>
    calls.filter((call) => call.name === name).at(-1)?.args;

describe("DataFormView", () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it.each([true, false])("内部評価の倍率は引数定義に従う (対応 %s)", async (supported) => {
        const tool = descriptions.rescore_psv;
        const scale = descriptions.gensfen.command.args.find((arg) => arg.id === "fv_scale");
        if (!scale) throw new Error("missing scale");
        const args = tool.command.args.filter((arg) => arg.id !== "fv_scale");
        if (supported) args.push(scale);
        const { fake } = setup(
            "rescore_psv",
            { input: [INPUT], output_dir: "/out", nnue: "/app-data/nnue/plain.nnue" },
            {
                nnues: [testNnue("plain", { fvScale: 32 })],
                descriptions: { rescore_psv: { ...tool, command: { ...tool.command, args } } },
            },
        );
        await settle();
        expect(runButton().disabled).toBe(!supported);
        if (supported) {
            expect(lastCall(fake.calls, "validate")).toMatchObject({ values: { fv_scale: "32" } });
        } else {
            expect(lastCall(fake.calls, "validate")).toBeUndefined();
            expect(document.querySelector("aside")?.textContent).toContain("FV_SCALE");
        }
    });

    it("保存した振り分けを送り、ツールが返した不一致を表示する", async () => {
        const { fake } = setup(
            "rescore_psv",
            { input: [INPUT], output_dir: "/out", nnue: "/app-data/nnue/plain.nnue" },
            {
                nnues: [
                    testNnue("plain", {
                        layerStacks: { bucketMode: "progresskpabs", progressBuckets: 8 },
                    }),
                ],
                adjustValidation: (report) => ({
                    ...report,
                    validation: {
                        ...report.validation,
                        ok: false,
                        errors: [
                            {
                                code: "invalid_value",
                                args: ["ls_progress_buckets"],
                                message: "stored buckets: 9",
                            },
                        ],
                    },
                }),
            },
        );
        await settle();
        expect(lastCall(fake.calls, "validate")).toMatchObject({
            values: { ls_progress_buckets: "8" },
        });
        expect(screen.getAllByText(/stored buckets: 9/).length).toBeGreaterThan(0);
        expect(runButton().disabled).toBe(true);
    });

    it("入力が無い間は検証を呼ばず、入力を促す", async () => {
        const { fake } = setup("shuffle_psv");
        await settle();
        expect(screen.queryByRole("alert")).toBeNull();
        expect(screen.getAllByText("必須の項目を入れると実行できます。").length).toBeGreaterThan(0);
        expect(runButton().disabled).toBe(true);
        expect(fake.calls.filter((call) => call.name === "validate")).toEqual([]);
    });

    it("入力を入れると、隣の名前の出力先を提案し、大きさと局面数を出す", async () => {
        const { fake } = setup("shuffle_psv");
        await settle();
        fireEvent.change(screen.getByLabelText("入力ファイル"), { target: { value: INPUT } });
        await settle();
        expect(screen.getByLabelText<HTMLInputElement>("出力ファイル").value).toBe(
            "/data/teachers/gated-shuffled.psv",
        );
        expect(lastCall(fake.calls, "validate")).toEqual({
            toolId: "bundled:shuffle_psv",
            values: { input: INPUT, output: "/data/teachers/gated-shuffled.psv" },
        });
        expect(screen.getAllByText("3.8 MiB、100,000 局面").length).toBeGreaterThan(0);
        expect(screen.getByText(/全部をメモリに載せて混ぜます/)).toBeTruthy();
        expect(runButton().disabled).toBe(false);
    });

    it("一度に載せる量が入力より小さいと、一時ファイルを使うことを設定の隣で言う", async () => {
        setup("shuffle_psv", { input: INPUT, chunk_size: "1000" });
        await settle();
        expect(screen.getByText(/一時ファイルに分けてから混ぜます/)).toBeTruthy();
    });

    it("出力先を自分で入れたら、入力を変えても提案で上書きしない", async () => {
        setup("shuffle_psv");
        await settle();
        fireEvent.change(screen.getByLabelText("出力ファイル"), {
            target: { value: "/out/mine.psv" },
        });
        fireEvent.change(screen.getByLabelText("入力ファイル"), { target: { value: INPUT } });
        await settle();
        expect(screen.getByLabelText<HTMLInputElement>("出力ファイル").value).toBe("/out/mine.psv");
    });

    it("相対パスの入力は、検証を呼ぶ前に欄で知らせる", async () => {
        const { fake } = setup("shuffle_psv");
        await settle();
        fireEvent.change(screen.getByLabelText("入力ファイル"), { target: { value: "gated.psv" } });
        await settle();
        expect(screen.getByText("入力は絶対パスで指定してください。")).toBeTruthy();
        expect(fake.calls.filter((call) => call.name === "validate")).toEqual([]);
    });

    it("実行すると、組み立てた values でジョブを始める", async () => {
        const { fake, onStarted } = setup("shuffle_psv", { input: INPUT });
        await settle();
        fireEvent.click(runButton());
        await settle();
        expect(lastCall(fake.calls, "startJob")).toMatchObject({
            toolId: "bundled:shuffle_psv",
            values: { input: INPUT, output: "/data/teachers/gated-shuffled.psv" },
            uses: { nnueIds: [] },
        });
        expect(onStarted).toHaveBeenCalledOnce();
    });

    it("フォルダで指すと、読むファイル名の欄を出し、入力フォルダの隣に出力先を提案する", async () => {
        const { fake } = setup("merge_psv");
        await settle();
        fireEvent.click(screen.getByRole("button", { name: "フォルダで指す" }));
        fireEvent.change(screen.getByLabelText("入力フォルダ"), {
            target: { value: "/data/teachers/shards" },
        });
        await settle();
        expect(screen.getByLabelText("フォルダの中で読むファイル名")).toBeTruthy();
        expect(lastCall(fake.calls, "validate")).toEqual({
            toolId: "bundled:merge_psv",
            values: {
                input_dir: "/data/teachers/shards",
                output: "/data/teachers/shards-merged.psv",
            },
        });
    });

    it("複数の入力は「ファイルを選ぶ」で足せて、手で書くこともできる", async () => {
        const { fake } = setup("rescore_psv", {}, {}, "/data/teachers/picked.bin");
        await settle();
        fireEvent.change(screen.getByLabelText("入力ファイル 1"), {
            target: { value: "/data/teachers/shards/*.bin" },
        });
        fireEvent.click(screen.getByRole("button", { name: "ファイルを選ぶ" }));
        await settle();
        expect(screen.getByLabelText<HTMLInputElement>("入力ファイル 2").value).toBe(
            "/data/teachers/picked.bin",
        );
        fireEvent.change(screen.getByLabelText("評価関数"), { target: { value: "plain" } });
        await settle();
        expect(lastCall(fake.calls, "validate")).toEqual({
            toolId: "bundled:rescore_psv",
            values: {
                input: ["/data/teachers/shards/*.bin", "/data/teachers/picked.bin"],
                output_dir: "/data/teachers/shards-rescored-static-plain",
                nnue: "/app-data/nnue/plain.nnue",
            },
        });
    });

    it("評価値の付け直しは、評価の方法を 1 つ選び、その方法の欄だけを出す", async () => {
        const { fake } = setup("rescore_psv", {
            input: [INPUT],
            output_dir: "/data/out",
            nnue: "/app-data/nnue/plain.nnue",
        });
        await settle();
        expect(screen.queryByLabelText("探索の深さ")).toBeNull();
        fireEvent.click(screen.getByRole("button", { name: "深さを決めて探索" }));
        expect(screen.queryByText(/探索の深さは/)).toBeNull();
        expect(runButton().disabled).toBe(true);
        fireEvent.change(screen.getByLabelText("探索の深さ"), { target: { value: "0" } });
        expect(screen.getByText(/探索の深さは/)).toBeTruthy();
        fireEvent.change(screen.getByLabelText("探索の深さ"), { target: { value: "3" } });
        await settle();
        expect(lastCall(fake.calls, "validate")).toMatchObject({
            values: { search_depth: "3", nnue: "/app-data/nnue/plain.nnue" },
        });

        fireEvent.click(screen.getByRole("button", { name: "USI エンジンで探索" }));
        await settle();
        const values = (lastCall(fake.calls, "validate") as { values: ToolValues }).values;
        expect(values).toMatchObject({
            engine: "engine:bundled",
            usi_options: ["EvalFile=/app-data/nnue/plain.nnue"],
        });
        expect(values).not.toHaveProperty("search_depth");
        expect(values).not.toHaveProperty("nnue");
        expect(screen.getByText(/出力先の名前には、評価の方法と評価関数が入ります/)).toBeTruthy();
    });

    it("使う評価関数の id を、ジョブの開始に添える", async () => {
        const { fake } = setup("rescore_psv", {
            input: [INPUT],
            output_dir: "/data/out",
            nnue: "/app-data/nnue/plain.nnue",
        });
        await settle();
        fireEvent.click(runButton());
        await settle();
        expect(lastCall(fake.calls, "startJob")).toMatchObject({ uses: { nnueIds: ["plain"] } });
    });

    it("既にある出力は、上書きを確かめてから始める", async () => {
        const { fake } = setup(
            "shuffle_psv",
            { input: INPUT, output: "/data/teachers/old.psv" },
            {
                files: {
                    [INPUT]: { bytes: 4000, records: 100 },
                    "/data/teachers/old.psv": { bytes: 4000, records: 100 },
                },
            },
        );
        await settle();
        fireEvent.click(runButton());
        await settle();
        expect(fake.calls.filter((call) => call.name === "startJob")).toEqual([]);
        fireEvent.click(screen.getByRole("button", { name: "上書きして実行する" }));
        await settle();
        expect(lastCall(fake.calls, "startJob")).toMatchObject({
            confirmedOverwrites: ["/data/teachers/old.psv"],
        });
    });

    it("出力の見積もりが空きを超えるときは、実行させない", async () => {
        setup(
            "shuffle_psv",
            { input: INPUT },
            {
                adjustValidation: (response) => ({
                    ...response,
                    free_space: [{ path: "/data", available_bytes: 1000 }],
                }),
            },
        );
        await settle();
        expect(screen.getAllByText(/空きが足りません/).length).toBeGreaterThan(0);
        expect(runButton().disabled).toBe(true);
    });

    it("評価の方法を変えると出力先の提案の名前も変わり、自分で入れた後は追従しない", async () => {
        setup("rescore_psv", { input: [INPUT], nnue: "/app-data/nnue/plain.nnue" });
        await settle();
        const output = () => screen.getByLabelText<HTMLInputElement>("出力先のフォルダ").value;
        expect(output()).toBe("/data/teachers-rescored-static-plain");
        fireEvent.click(screen.getByRole("button", { name: "静止探索" }));
        await settle();
        expect(output()).toBe("/data/teachers-rescored-qsearch-plain");
        fireEvent.click(screen.getByRole("button", { name: "深さを決めて探索" }));
        fireEvent.change(screen.getByLabelText("探索の深さ"), { target: { value: "9" } });
        await settle();
        expect(output()).toBe("/data/teachers-rescored-d9-plain");

        fireEvent.change(screen.getByLabelText("出力先のフォルダ"), {
            target: { value: "/out/mine" },
        });
        fireEvent.click(screen.getByRole("button", { name: "静止探索" }));
        await settle();
        expect(output()).toBe("/out/mine");
    });

    it("もう一度実行では前の出力先を避け、同じ出力先に戻すと実行させない", async () => {
        const previous = "/data/teachers-rescored-static-plain";
        const { fake } = setup(
            "rescore_psv",
            { input: [INPUT], output_dir: previous, nnue: "/app-data/nnue/plain.nnue" },
            {},
            null,
            "old-job",
        );
        await settle();
        const output = screen.getByLabelText<HTMLInputElement>("出力先のフォルダ");
        expect(output.value).toBe("/data/teachers-rescored-static-plain-2");
        expect(screen.getByText(/前の実行とは別の出力先を入れてあります/)).toBeTruthy();
        expect(runButton().disabled).toBe(false);

        fake.calls.length = 0;
        fireEvent.change(output, { target: { value: previous } });
        await settle();
        expect(screen.queryByText(/前の実行とは別の出力先/)).toBeNull();
        expect(screen.queryByText(/新しく作ります/)).toBeNull();
        expect(screen.getByText(/前の実行と同じ出力先には実行できません/)).toBeTruthy();
        expect(runButton().disabled).toBe(true);
        expect(fake.calls.filter((call) => call.name === "validate")).toEqual([]);
    });

    it("前の設定の評価関数が一覧に無ければ、選び直すまで実行させない", async () => {
        setup("preprocess_psv", {
            input: INPUT,
            output: "/data/out.psv",
            nnue: "/app-data/nnue/deleted.nnue",
        });
        await settle();
        expect(
            screen.getByText("選んだ評価関数が見つかりません。選び直してください。"),
        ).toBeTruthy();
        expect(runButton().disabled).toBe(true);
    });

    it("評価関数の場所を読めなかったら、理由を出して確かめ直せる", async () => {
        const { fake } = setup(
            "rescore_psv",
            { input: [INPUT], output_dir: "/data/out", nnue: "/app-data/nnue/plain.nnue" },
            { failures: { nnuePaths: { code: "nnueNotFound", message: "gone", detail: null } } },
        );
        await settle();
        expect(screen.queryByText("確かめています")).toBeNull();
        expect(
            screen.getAllByText(/選んだ評価関数・エンジンの設定を読めませんでした/).length,
        ).toBeGreaterThan(0);
        expect(runButton().disabled).toBe(true);
        const before = fake.calls.filter((call) => call.name === "nnuePaths").length;
        fireEvent.click(screen.getByRole("button", { name: "もう一度確かめる" }));
        await settle();
        expect(fake.calls.filter((call) => call.name === "nnuePaths").length).toBeGreaterThan(
            before,
        );
    });

    it("この画面で表せない設定は、汎用のフォームで開く", async () => {
        setup("merge_psv", { input: "/a.bin", input_dir: "/d" });
        await settle();
        expect(screen.getByLabelText("入力フォルダ")).toBeTruthy();
        expect(screen.queryByRole("button", { name: "フォルダで指す" })).toBeNull();
    });
});

describe("inputTotals", () => {
    // rescore_psv が --validate-only で実際に出した計画の形 (評価関数も入力に載り、局面数は null)。
    const plan = {
        inputs: [
            { path: "/nnue/hao.bin", bytes: 64_217_066, records: null },
            { path: "/work/a.psv", bytes: 16_000, records: 400 },
            { path: "/work/b.psv", bytes: 8_000, records: 200 },
        ],
        inputs_truncated: false,
        outputs: [
            { path: "/out/a.psv", kind: "file", exists: false, on_existing: "overwrite" },
            { path: "/out/b.psv", kind: "file", exists: false, on_existing: "overwrite" },
            { path: "/out", kind: "dir", exists: false, on_existing: "skip" },
        ],
        temp_dirs: [],
        estimated_memory_bytes: 64_217_066,
        estimated_output_bytes: 24_000,
        estimated_temp_bytes: null,
    };

    it("評価関数のファイルを、教師データの件数と局面数に数えない", () => {
        const values = { input: ["/work/*.psv"], output_dir: "/out", nnue: "/nnue/hao.bin" };
        expect(inputTotals(plan, values, DATA_TOOLS.rescore_psv)).toEqual({
            files: 2,
            bytes: 24_000,
            records: 600,
            truncated: false,
        });
    });

    it("値とは別のパスに解決されて載る入力 (エンジンの実行ファイル) も、局面数に数えない", () => {
        const values = { input: ["/work/*.psv"], output_dir: "/out", engine: "engine:bundled" };
        const withEngine = {
            ...plan,
            inputs: [
                { path: "/dist/rshogi-usi", bytes: 9_000_000, records: null },
                ...plan.inputs.slice(1),
            ],
        };
        expect(inputTotals(withEngine, values, DATA_TOOLS.rescore_psv)?.records).toBe(600);
    });

    it("局面数の分からない入力だけのときは、大きさ ÷ 40 で数える", () => {
        const unknown = {
            ...plan,
            inputs: [{ path: "/work/a.psv", bytes: 16_000, records: null }],
        };
        expect(
            inputTotals(unknown, { input: "/work/a.psv" }, DATA_TOOLS.shuffle_psv),
        ).toMatchObject({
            files: 1,
            records: 400,
        });
        expect(inputTotals(null, {}, DATA_TOOLS.shuffle_psv)).toBeNull();
    });
});
