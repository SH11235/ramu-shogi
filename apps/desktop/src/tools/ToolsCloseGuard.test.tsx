import { act, fireEvent, render, screen } from "@testing-library/react";
import { type ReactElement, StrictMode } from "react";
import { describe, expect, it, vi } from "vitest";
import type { ToolsSettings } from "./api";
import { ToolsRuntimeProvider } from "./client";
import type { FakeJob, FakeToolsOptions } from "./fakeClient";
import { ToolsCloseGuard } from "./ToolsCloseGuard";
import { createTestRuntime, testDescription, testJob } from "./testSupport";
import { useToolsOverview } from "./useToolsOverview";

function Guard(): ReactElement {
    return <ToolsCloseGuard overview={useToolsOverview()} />;
}

const fakeJob = (jobId: string, state: FakeJob["detail"]["state"]): FakeJob => ({
    detail: testJob({ job_id: jobId, title: `title of ${jobId}`, state }),
    stdout: "",
    stderr: "",
    speed: 0,
});

function setup(options: {
    jobs: FakeJob[];
    onClose?: ToolsSettings["on_close"];
    keepsRunningAfterExit?: boolean;
    failures?: FakeToolsOptions["failures"];
}) {
    const test = createTestRuntime({
        descriptions: { shuffle_psv: testDescription("shuffle_psv", []) },
        jobs: options.jobs,
        keepsRunningAfterExit: options.keepsRunningAfterExit,
        failures: options.failures,
        settings: {
            external_tools_dir: null,
            prefer_external: [],
            on_close: options.onClose ?? "ask",
        },
    });
    render(
        <StrictMode>
            <ToolsRuntimeProvider value={test.runtime}>
                <Guard />
            </ToolsRuntimeProvider>
        </StrictMode>,
    );
    return test;
}

const flush = () => act(async () => {});

async function requestClose(test: ReturnType<typeof setup>) {
    await flush();
    await act(async () => {
        test.fake.requestClose();
    });
    await flush();
}

const callsOf = (test: ReturnType<typeof setup>, name: string) =>
    test.fake.calls.filter((call) => call.name === name).map((call) => call.args);

async function click(name: string) {
    fireEvent.click(screen.getByRole("button", { name }));
    await flush();
}

describe("ToolsCloseGuard", () => {
    it("実行中のジョブが無ければ、確認を出さずに閉じる", async () => {
        const test = setup({ jobs: [fakeJob("done", "interrupted")] });
        await requestClose(test);
        expect(test.fake.closed()).toBe(true);
        expect(screen.queryByRole("alertdialog")).toBeNull();
    });

    it("確認の command が失敗する設定でも、ジョブが無ければ閉じられる", async () => {
        const test = setup({
            jobs: [],
            failures: { proceedClose: new Error("boom"), stopAllForClose: "x" },
        });
        await requestClose(test);
        expect(test.fake.closed()).toBe(true);
    });

    it("「動かしたまま閉じる」は、止めずに閉じる", async () => {
        const test = setup({ jobs: [fakeJob("a", "running")] });
        await requestClose(test);
        expect(screen.getByText("title of a")).toBeTruthy();
        await click("動かしたまま閉じる");
        expect(callsOf(test, "stopAllForClose")).toEqual([]);
        expect(test.fake.closed()).toBe(true);
    });

    it("「閉じるのをやめる」は、何も呼ばずに確認を消す", async () => {
        const test = setup({ jobs: [fakeJob("a", "running")] });
        await requestClose(test);
        await click("閉じるのをやめる");
        expect(screen.queryByRole("alertdialog")).toBeNull();
        expect(test.fake.closed()).toBe(false);
        expect(callsOf(test, "proceedClose")).toEqual([]);
        expect(callsOf(test, "stopAllForClose")).toEqual([]);
    });

    it("閉じるとジョブも止まる OS では、「動かしたまま閉じる」と次からの既定を出さない", async () => {
        const test = setup({ jobs: [fakeJob("a", "running")], keepsRunningAfterExit: false });
        await requestClose(test);
        expect(screen.queryByRole("button", { name: "動かしたまま閉じる" })).toBeNull();
        expect(screen.queryByRole("checkbox")).toBeNull();
        expect(screen.getByRole("button", { name: "止めてから閉じる" })).toBeTruthy();
    });

    it("「止めてから閉じる」は、止まり終わるのを待ってから閉じる", async () => {
        const test = setup({ jobs: [fakeJob("a", "running")], keepsRunningAfterExit: false });
        await requestClose(test);
        await click("止めてから閉じる");
        expect(callsOf(test, "stopAllForClose")).toEqual([{ mode: "graceful" }]);
        expect(screen.getByText("ジョブを止めています")).toBeTruthy();
        expect(test.fake.closed()).toBe(false);

        await act(async () => test.fake.advance(1));
        await flush();
        expect(callsOf(test, "markSeen")).toEqual([{ jobIds: ["a"] }]);
        expect(test.fake.calls.at(-1)?.name).toBe("proceedClose");
        expect(test.fake.closed()).toBe(true);
    });

    it("止める依頼が失敗したら、理由を出して閉じない", async () => {
        const test = setup({
            jobs: [fakeJob("a", "running")],
            failures: { stopAllForClose: new Error("no permission") },
        });
        await requestClose(test);
        await click("止めてから閉じる");
        expect(screen.getByRole("alert").textContent).toContain("no permission");
        expect(test.fake.closed()).toBe(false);
        // 閉じ込めない: やめる操作は残っている。
        await click("閉じるのをやめる");
        expect(screen.queryByRole("alertdialog")).toBeNull();
    });

    it("待っているジョブがツールだけ残った状態になっても、終わったと確かめるまで閉じない", async () => {
        const test = setup({ jobs: [fakeJob("a", "running")] });
        await requestClose(test);
        await click("止めてから閉じる");
        await act(async () => {
            const job = test.fake.job("a");
            if (job) job.detail.state = "orphaned";
            test.fake.notifyUpdated("a");
        });
        await flush();
        expect(test.fake.closed()).toBe(false);
        expect(screen.getByRole("alertdialog")).toBeTruthy();
    });

    it("「待たずに強制停止して閉じる」は、強制停止が終わってから閉じる", async () => {
        const test = setup({ jobs: [fakeJob("a", "running"), fakeJob("b", "launching")] });
        await requestClose(test);
        await click("止めてから閉じる");
        await click("待たずに強制停止して閉じる");
        expect(callsOf(test, "stopAllForClose")).toEqual([{ mode: "graceful" }, { mode: "force" }]);
        expect(test.fake.job("a")?.detail.outcome).toBe("killed");
        expect(test.fake.closed()).toBe(true);
    });

    it("閉じる command が失敗したら、理由を出す", async () => {
        const test = setup({
            jobs: [fakeJob("a", "running")],
            failures: { proceedClose: new Error("window is busy") },
        });
        await requestClose(test);
        await click("動かしたまま閉じる");
        expect(screen.getByRole("alert").textContent).toContain("window is busy");
        expect(test.fake.closed()).toBe(false);
    });

    it("既定が「止めてから閉じる」なら、聞かずに止め始める", async () => {
        const test = setup({ jobs: [fakeJob("a", "running")], onClose: "stop" });
        await requestClose(test);
        expect(callsOf(test, "stopAllForClose")).toEqual([{ mode: "graceful" }]);
        expect(screen.getByText("ジョブを止めています")).toBeTruthy();
    });

    it("「次からは聞かずに」を入れて選ぶと、選んだ閉じ方を既定として保存する", async () => {
        const test = setup({ jobs: [fakeJob("a", "running")] });
        await requestClose(test);
        fireEvent.click(screen.getByRole("checkbox"));
        await click("動かしたまま閉じる");
        expect(test.fake.calls.map((call) => call.name).slice(-2)).toEqual([
            "setSettings",
            "proceedClose",
        ]);
        expect(callsOf(test, "setSettings")).toEqual([
            {
                settings: {
                    external_tools_dir: null,
                    prefer_external: [],
                    on_close: "keep_running",
                },
            },
        ]);
    });

    it("進みを記録できなくなったジョブは穏やかに止められないと伝え、強制停止で閉じられる", async () => {
        const test = setup({
            jobs: [fakeJob("a", "running"), fakeJob("lost", "orphaned")],
            keepsRunningAfterExit: false,
        });
        await requestClose(test);
        await click("止めてから閉じる");
        expect(screen.getByRole("alert").textContent).toContain("強制停止してください");
        expect(screen.queryByRole("button", { name: "もう一度止める" })).toBeNull();
        // ほかのジョブには頼み済みで、止まっても、残ったジョブがある間は閉じない。
        expect(test.fake.job("a")?.detail.state).toBe("stopping");
        await act(async () => test.fake.advance(1));
        await flush();
        expect(test.fake.closed()).toBe(false);

        await click("待たずに強制停止して閉じる");
        expect(test.fake.job("lost")?.detail.outcome).toBe("killed");
        expect(test.fake.closed()).toBe(true);
    });

    it("停止を頼めなかったジョブがあれば件数を出し、もう一度頼める", async () => {
        const test = setup({
            jobs: [fakeJob("a", "running")],
            failures: {
                stopAllForClose: { code: "stopFailed", message: "failed", detail: '["a"]' },
            },
        });
        await requestClose(test);
        await click("止めてから閉じる");
        expect(screen.getByRole("alert").textContent).toContain("1 件のジョブに停止を頼めません");
        await click("もう一度止める");
        expect(callsOf(test, "stopAllForClose")).toEqual([
            { mode: "graceful" },
            { mode: "graceful" },
        ]);
        expect(test.fake.closed()).toBe(false);
    });

    it("実行中のジョブが残っていて閉じるのを断られたら、止めるか待つように伝える", async () => {
        const test = setup({
            jobs: [fakeJob("a", "running")],
            failures: {
                proceedClose: { code: "jobsStillRunning", message: "still running", detail: null },
            },
        });
        await requestClose(test);
        await click("動かしたまま閉じる");
        expect(screen.getByRole("alert").textContent).toContain("まだ動いているジョブがある");
        expect(test.fake.closed()).toBe(false);
        expect(screen.getByRole("button", { name: "止めてから閉じる" })).toBeTruthy();
    });

    it("開始の途中のジョブしか無いときも、その開始が片付いたら閉じる", async () => {
        vi.useFakeTimers();
        try {
            const test = setup({ jobs: [], keepsRunningAfterExit: false });
            test.fake.setStarting(1);
            await requestClose(test);
            await click("止めてから閉じる");
            expect(test.fake.closed()).toBe(false);
            expect(screen.getByRole("alert").textContent).toContain("まだ動いているジョブがある");

            test.fake.setStarting(0);
            await act(async () => {
                await vi.advanceTimersByTimeAsync(1000);
            });
            await flush();
            expect(test.fake.closed()).toBe(true);
        } finally {
            vi.useRealTimers();
        }
    });

    it("開始の途中だったジョブが始まったら、それも止めてから閉じる", async () => {
        vi.useFakeTimers();
        try {
            const test = setup({ jobs: [fakeJob("a", "running")], keepsRunningAfterExit: false });
            test.fake.setStarting(1);
            await requestClose(test);
            await click("止めてから閉じる");
            await act(async () => test.fake.advance(1));
            await flush();
            expect(test.fake.closed()).toBe(false);

            test.fake.setStarting(0);
            await act(async () => {
                await vi.advanceTimersByTimeAsync(1000);
            });
            await flush();
            expect(test.fake.closed()).toBe(true);
        } finally {
            vi.useRealTimers();
        }
    });

    it("画面を付け直しても、閉じる確認の用意は有効なままになる", async () => {
        const test = setup({ jobs: [fakeJob("a", "running")] });
        await flush();
        const ready = callsOf(test, "closeHandlerReady");
        expect(ready.at(-1)).toEqual({ ready: true });
    });
});
