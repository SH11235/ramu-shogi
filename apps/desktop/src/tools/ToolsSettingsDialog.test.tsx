import { act, render, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { describe, expect, it } from "vitest";
import { ToolsRuntimeProvider } from "./client";
import type { FakeToolsOptions } from "./fakeClient";
import { ToolsSettingsDialog } from "./ToolsSettingsDialog";
import { createTestRuntime, testDescription } from "./testSupport";
import { useToolList } from "./toolList";

function Dialog(): ReactElement {
    return <ToolsSettingsDialog open onOpenChange={() => {}} toolList={useToolList()} />;
}

async function setup(options: Pick<FakeToolsOptions, "keepsRunningAfterExit" | "failures">) {
    const test = createTestRuntime({
        descriptions: { shuffle_psv: testDescription("shuffle_psv", []) },
        ...options,
    });
    render(
        <ToolsRuntimeProvider value={test.runtime}>
            <Dialog />
        </ToolsRuntimeProvider>,
    );
    await act(async () => {});
    await act(async () => {});
    return test;
}

const keepRunning = () => screen.queryByRole("button", { name: "動かしたまま閉じる" });

describe("ToolsSettingsDialog の閉じ方", () => {
    it("閉じた後も続けられる OS でだけ、「動かしたまま閉じる」を選べる", async () => {
        await setup({ keepsRunningAfterExit: true });
        expect(screen.getByRole("button", { name: "毎回聞く" })).toBeTruthy();
        expect(keepRunning()).not.toBeNull();
    });

    it("続けられない OS では出さない", async () => {
        await setup({ keepsRunningAfterExit: false });
        expect(screen.getByRole("button", { name: "毎回聞く" })).toBeTruthy();
        expect(keepRunning()).toBeNull();
    });

    it("続けられるかを確かめられなかったときも出さない", async () => {
        await setup({ keepsRunningAfterExit: true, failures: { platform: new Error("boom") } });
        expect(screen.getByRole("button", { name: "毎回聞く" })).toBeTruthy();
        expect(keepRunning()).toBeNull();
    });
});
