import { act, fireEvent, render, screen } from "@testing-library/react";
import { type ReactElement, StrictMode } from "react";
import { describe, expect, it, vi } from "vitest";
import { ToolsRuntimeProvider } from "./client";
import type { FakeJob } from "./fakeClient";
import { ToolsCloseGuard } from "./ToolsCloseGuard";
import { createTestRuntime, testDescription, testJob } from "./testSupport";
import type { ToolsSettings } from "./types";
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
}) {
    const test = createTestRuntime(
        {
            descriptions: { shuffle_psv: testDescription("shuffle_psv", []) },
            jobs: options.jobs,
            keepsRunningAfterExit: options.keepsRunningAfterExit,
            settings: {
                external_tools_dir: null,
                prefer_external: [],
                on_close: options.onClose ?? "ask",
            },
        },
        vi.fn(async () => {}),
    );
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
        test.requestClose();
    });
    await flush();
}

const stopCalls = (test: ReturnType<typeof setup>) =>
    test.fake.calls.filter((call) => call.name === "tools_job_stop").map((call) => call.args);

describe("ToolsCloseGuard", () => {
    it("実行中のジョブが無ければ、何も出さずに閉じる", async () => {
        const test = setup({ jobs: [] });
        await requestClose(test);
        expect(screen.queryByRole("alertdialog")).toBeNull();
        expect(test.closeWindow).toHaveBeenCalledTimes(1);
    });

    it("実行中のジョブがあれば閉じずに聞き、「動かしたまま閉じる」はジョブを止めない", async () => {
        const test = setup({ jobs: [fakeJob("a", "running"), fakeJob("b", "running")] });
        await requestClose(test);
        expect(test.closeWindow).not.toHaveBeenCalled();
        expect(screen.getByRole("alertdialog").textContent).toContain(
            "実行中のジョブが 2 件あります",
        );

        fireEvent.click(screen.getByRole("button", { name: "動かしたまま閉じる" }));
        await flush();
        expect(stopCalls(test)).toEqual([]);
        expect(test.closeWindow).toHaveBeenCalledTimes(1);
    });

    it("閉じるとジョブも止まる OS では「動かしたまま閉じる」を出さない", async () => {
        const test = setup({ jobs: [fakeJob("a", "running")], keepsRunningAfterExit: false });
        await requestClose(test);
        expect(screen.queryByRole("button", { name: "動かしたまま閉じる" })).toBeNull();
        expect(screen.getByRole("button", { name: "止めてから閉じる" })).toBeTruthy();
        expect(screen.queryByRole("checkbox")).toBeTruthy();
    });

    it("「閉じるのをやめる」は閉じず、ジョブも止めない", async () => {
        const test = setup({ jobs: [fakeJob("a", "running")] });
        await requestClose(test);
        fireEvent.click(screen.getByRole("button", { name: "閉じるのをやめる" }));
        await flush();
        expect(screen.queryByRole("alertdialog")).toBeNull();
        expect(stopCalls(test)).toEqual([]);
        expect(test.closeWindow).not.toHaveBeenCalled();
    });

    it("「止めてから閉じる」は区切りで止める依頼を出し、全部止まってから閉じる", async () => {
        const test = setup({ jobs: [fakeJob("a", "running"), fakeJob("b", "stopping")] });
        await requestClose(test);
        fireEvent.click(screen.getByRole("button", { name: "止めてから閉じる" }));
        await flush();
        expect(stopCalls(test)).toEqual([{ jobId: "a", mode: "graceful" }]);
        expect(screen.getByRole("alertdialog").textContent).toContain("ジョブを止めています");
        expect(test.closeWindow).not.toHaveBeenCalled();

        await act(async () => {
            test.fake.advance(1);
        });
        await flush();
        expect(test.closeWindow).toHaveBeenCalledTimes(1);
    });

    it("待たずに強制停止して閉じる", async () => {
        const test = setup({ jobs: [fakeJob("a", "running")] });
        await requestClose(test);
        fireEvent.click(screen.getByRole("button", { name: "止めてから閉じる" }));
        await flush();
        fireEvent.click(screen.getByRole("button", { name: "待たずに強制停止して閉じる" }));
        await flush();
        expect(stopCalls(test)).toContainEqual({ jobId: "a", mode: "force" });
        expect(test.closeWindow).toHaveBeenCalledTimes(1);
    });

    it("「次からも同じにする」を付けると、選んだ閉じ方を既定に保存する", async () => {
        const test = setup({ jobs: [fakeJob("a", "running")] });
        await requestClose(test);
        fireEvent.click(screen.getByRole("checkbox"));
        fireEvent.click(screen.getByRole("button", { name: "動かしたまま閉じる" }));
        await flush();
        const saved = test.fake.calls.find((call) => call.name === "tools_settings_set");
        expect(saved?.args).toMatchObject({ on_close: "keep_running" });
    });

    it("既定が「動かしたまま閉じる」なら聞かずに閉じ、「止めてから閉じる」なら聞かずに止め始める", async () => {
        const keep = setup({ jobs: [fakeJob("a", "running")], onClose: "keep_running" });
        await requestClose(keep);
        expect(keep.closeWindow).toHaveBeenCalledTimes(1);
        expect(stopCalls(keep)).toEqual([]);
    });

    it("既定が「止めてから閉じる」なら、聞かずに止め始める", async () => {
        const stop = setup({ jobs: [fakeJob("a", "running")], onClose: "stop" });
        await requestClose(stop);
        expect(stopCalls(stop)).toEqual([{ jobId: "a", mode: "graceful" }]);
        expect(screen.getByRole("alertdialog").textContent).toContain("ジョブを止めています");
        expect(stop.closeWindow).not.toHaveBeenCalled();
    });
});
