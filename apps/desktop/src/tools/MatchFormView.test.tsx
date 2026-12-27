import { act, fireEvent, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ToolDescribe, ToolValues } from "./api";
import { ToolsRuntimeProvider } from "./client";
import { type FakeToolsOptions, fakeRequest } from "./fakeClient";
import { MatchFormView } from "./MatchFormView";
import fixtures from "./preview/describeFixtures.json";
import { createTestRuntime, testJob, testNnue } from "./testSupport";

const descriptions = fixtures as unknown as Record<string, ToolDescribe>;
const nnues = [
    testNnue("new", { displayName: "new-net.nnue", lastUsedAt: 2, fvScale: 16 }),
    testNnue("base", {
        displayName: "base-net.nnue",
        lastUsedAt: 1,
        layerStacks: { bucketMode: "progresskpabsq16", progressBuckets: 8 },
    }),
];

function setup(
    options: {
        values?: ToolValues;
        nnues?: typeof nnues;
        inputs?: string[];
        conflict?: boolean;
        failures?: FakeToolsOptions["failures"];
    } = {},
) {
    const test = createTestRuntime({
        descriptions: { tournament: descriptions.tournament },
        nnues: options.nnues ?? nnues,
        failures: options.failures,
        adjustValidation: (report) => {
            if (options.conflict) {
                report.validation.ok = false;
                report.validation.errors = [
                    {
                        code: "output_conflict",
                        args: ["out_dir"],
                        message: "Use another --out-dir",
                    },
                ];
            }
            const plan = report.validation.plan;
            if (plan && options.inputs)
                plan.inputs = options.inputs.map((path) => ({
                    path,
                    bytes: 1024,
                    records: null,
                }));
            return report;
        },
        jobs: [
            {
                detail: testJob({
                    job_id: "previous",
                    tool_id: "bundled:tournament",
                    tool_name: "tournament",
                    state: "finished",
                    outcome: "completed",
                    request: fakeRequest({ values: { out_dir: "/runs/old-run" } }),
                }),
                stdout: "",
                stderr: "",
                speed: 0,
            },
        ],
    });
    const onStarted = vi.fn();
    const onOpenGeneric = vi.fn();
    render(
        <StrictMode>
            <ToolsRuntimeProvider value={test.runtime}>
                <MatchFormView
                    request={{
                        toolId: "bundled:tournament",
                        values: options.values ?? {},
                        title: null,
                        parentJobId: null,
                        resume: false,
                    }}
                    onBack={() => {}}
                    onStarted={onStarted}
                    onOpenGeneric={onOpenGeneric}
                />
            </ToolsRuntimeProvider>
        </StrictMode>,
    );
    return { ...test, onStarted, onOpenGeneric };
}

const settle = async (ms = 500) => {
    for (let i = 0; i < 4; i++) {
        await act(async () => {
            await vi.advanceTimersByTimeAsync(0);
        });
    }
    await act(async () => {
        await vi.advanceTimersByTimeAsync(ms);
    });
};

function valuesOf(call: { args: unknown } | undefined): ToolValues {
    if (!call) throw new Error("the command was not called");
    return (call.args as { values: ToolValues }).values;
}

const runButton = () =>
    screen.getAllByRole<HTMLButtonElement>("button", { name: "対局を始める" })[0];

describe("MatchFormView", () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it("前の対局評価の記録を読めなくても、出力先の提案なしで設定画面を開く", async () => {
        setup({
            failures: { getJob: { code: "jobRecordUnreadable", message: "broken", detail: null } },
        });
        await settle();
        expect(screen.getByLabelText<HTMLInputElement>("対局者 1 の呼び名").value).toBe("new-net");
        expect(screen.getByLabelText<HTMLInputElement>("出力先のフォルダ").value).toBe("");
    });

    it("出力先が重なると画面の項目名を示し、ツールの原文は閉じておく", async () => {
        setup({ conflict: true });
        await settle();
        expect(
            screen.getAllByText("「出力先のフォルダ」は使えません。別の場所を指定してください。")
                .length,
        ).toBeGreaterThan(0);
        for (const text of screen.getAllByText(/--out-dir/)) {
            expect(text.closest("details")?.open).toBe(false);
        }
    });

    it("同じエンジンをまとめて開始局面集と評価関数を見せる", async () => {
        setup({ inputs: ["/engine", "/engine", "/engine", "/openings"] });
        await settle();
        expect(screen.getAllByText("/engine")).toHaveLength(1);
        expect(screen.getByText("/openings")).toBeTruthy();
        expect(document.querySelectorAll("dl.tools-summary-columns")).toHaveLength(2);
        expect(
            screen
                .getByText(/new-net\.nnue.*base-net\.nnue/)
                .previousElementSibling?.classList.contains("whitespace-nowrap"),
        ).toBe(true);
        expect(screen.getByText(/new-net\.nnue.*base-net\.nnue/)).toBeTruthy();
    });

    it("開いたままの設定が検証を通り、使う評価関数の id を付けて始める", async () => {
        const { fake, onStarted } = setup();
        await settle();
        expect(screen.getByLabelText<HTMLInputElement>("対局者 1 の呼び名").value).toBe("new-net");
        expect(screen.getByLabelText<HTMLInputElement>("対局者 2 の呼び名").value).toBe("base-net");
        expect(runButton().disabled).toBe(false);

        fireEvent.click(runButton());
        await settle(0);
        const start = fake.calls.find((call) => call.name === "startJob");
        expect(start?.args).toMatchObject({
            toolId: "bundled:tournament",
            uses: { nnueIds: ["new", "base"] },
            values: {
                engines: ["engine:bundled", "engine:bundled"],
                engine_labels: ["new-net", "base-net"],
                engine_usi_options: [
                    "0:EvalFile=/app-data/nnue/new.nnue",
                    "0:FV_SCALE=16",
                    "1:EvalFile=/app-data/nnue/base.nnue",
                    "1:LS_BUCKET_MODE=progresskpabsq16",
                    "1:LS_PROGRESS_BUCKETS=8",
                    "1:LS_PROGRESS_COEFF=/app-data/nnue/base.progress",
                ],
                nodes: "1000000",
            },
        });
        const values = valuesOf(start);
        expect(values.games).toBeUndefined();
        expect(values.single_game).toBeUndefined();
        expect(String(values.out_dir)).toMatch(/^\/runs\/\d{8}-\d{4}-new-net-vs-base-net$/);
        expect(onStarted).toHaveBeenCalledTimes(1);
    });

    it("終わり方を「1 局だけ」に替えると、対局数の欄を出さず排他な引数を送らない", async () => {
        const { fake } = setup();
        await settle();
        fireEvent.change(screen.getByLabelText("対局数"), { target: { value: "50" } });
        fireEvent.click(screen.getByRole("button", { name: "1 局だけ" }));
        await settle();
        expect(screen.queryByLabelText("対局数")).toBeNull();
        const last = fake.calls.filter((call) => call.name === "validate").at(-1);
        const values = valuesOf(last);
        expect(values.single_game).toBe(true);
        expect(values.games).toBeUndefined();
        expect(runButton().disabled).toBe(false);
    });

    it("評価関数が無いときは、選ぶまで始められない", async () => {
        const { fake } = setup({ nnues: [] });
        await settle();
        expect(screen.getByText(/評価関数がまだありません/)).toBeTruthy();
        // まだ選んでいないだけの欄は赤くせず、主ボタンの隣の 1 行で促す。
        expect(screen.queryByText("評価関数を選んでください。")).toBeNull();
        expect(screen.queryByRole("alert")).toBeNull();
        expect(screen.getAllByText("必須の項目を入れると実行できます。").length).toBeGreaterThan(0);
        expect(runButton().disabled).toBe(true);
        expect(fake.calls.some((call) => call.name === "startJob")).toBe(false);
    });

    it("呼び名が重なる間は始められず、対局者の行で知らせる", async () => {
        setup();
        await settle();
        for (const number of [1, 2]) {
            fireEvent.change(screen.getByLabelText(`対局者 ${number} の呼び名`), {
                target: { value: "same" },
            });
        }
        await settle();
        expect(screen.getByText("呼び名がほかの対局者と重なっています。")).toBeTruthy();
        expect(runButton().disabled).toBe(true);
    });

    it("この画面で表せない設定は落とさず、全部の設定へ案内する", async () => {
        const values = {
            engines: ["engine:bundled", "engine:bundled"],
            engine_labels: ["a", "b"],
            nodes: "1000",
            engine_nodes: ["0:500"],
            out_dir: "/runs/x",
        };
        const { onOpenGeneric } = setup({ values });
        await settle();
        fireEvent.click(screen.getByRole("button", { name: "全部の設定で開く" }));
        expect(onOpenGeneric).toHaveBeenCalledWith(values);
    });

    it("この画面の欄が決める USI オプションを詳細に書くと、欄で知らせて始めさせない", async () => {
        const base = {
            engines: ["engine:bundled", "engine:bundled"],
            engine_labels: ["a", "b"],
            nodes: "1000",
            out_dir: "/runs/x",
        };
        const { fake } = setup({
            values: { ...base, usi_options: ["Threads=4", "BookFile=no_book", "EvalFile=/x.nnue"] },
        });
        await settle();
        const alerts = screen.getAllByRole("alert").map((alert) => alert.textContent ?? "");
        expect(alerts.some((text) => /Threads、EvalFile は、この画面の欄/.test(text))).toBe(true);
        expect(alerts.join("")).not.toContain("BookFile");
        expect(runButton().disabled).toBe(true);
        fireEvent.click(runButton());
        await settle(0);
        expect(fake.calls.some((call) => call.name === "startJob")).toBe(false);
    });

    it("画面の欄と重ならない USI オプションは、そのまま送って始められる", async () => {
        const { fake } = setup({
            values: {
                engines: ["engine:bundled", "engine:bundled"],
                engine_labels: ["a", "b"],
                nodes: "1000",
                out_dir: "/runs/x",
                usi_options: ["BookFile=no_book"],
            },
        });
        await settle();
        expect(runButton().disabled).toBe(false);
        const last = fake.calls.filter((call) => call.name === "validate").at(-1);
        expect(valuesOf(last).usi_options).toEqual(["BookFile=no_book"]);
    });

    it("1 局だけのときは「同時に進める対局」を出さない", async () => {
        setup();
        await settle();
        expect(screen.getByLabelText("同時に進める対局")).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: "1 局だけ" }));
        await settle();
        expect(screen.queryByLabelText("同時に進める対局")).toBeNull();
    });
});
