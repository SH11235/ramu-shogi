import type { EngineRegistryService, EngineSessionService } from "@shogi/engine-tauri";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { ActiveEngineSettingsPanel } from "./ActiveEngineSettingsPanel";

it("対局中にすべての項目を初期値へ戻し、同じ値をセッションに反映して保存する", async () => {
    const registry: EngineRegistryService = {
        list: vi.fn(),
        probe: vi.fn(),
        save: vi.fn(),
        delete: vi.fn(),
        loadOptions: vi.fn().mockResolvedValue([
            { name: "Skill", value: 15 },
            { name: "Ponder", value: true },
        ]),
        saveOptions: vi.fn().mockResolvedValue(undefined),
    };
    const session: EngineSessionService = {
        setOption: vi.fn().mockResolvedValue(undefined),
        sendButton: vi.fn(),
    };
    render(
        <ActiveEngineSettingsPanel
            open
            onOpenChange={vi.fn()}
            registryService={registry}
            sessionService={session}
            engine={{
                label: "先手 Sample",
                sessionId: "live",
                registration: {
                    id: "sample",
                    path: "sample",
                    displayName: "Sample",
                    author: "",
                    options: [
                        { type: "spin", name: "Skill", min: 1, max: 20, default: 8 },
                        { type: "check", name: "Ponder", default: false },
                    ],
                },
            }}
        />,
    );
    const skill = await screen.findByRole<HTMLInputElement>("spinbutton");
    expect(skill.value).toBe("15");
    fireEvent.click(screen.getByRole("button", { name: "デフォルトに戻す" }));
    expect(skill.value).toBe("8");
    expect(screen.getByRole("switch").getAttribute("aria-checked")).toBe("false");
    fireEvent.click(screen.getByRole("button", { name: "デフォルトとして保存" }));
    expect(registry.saveOptions).toHaveBeenCalledWith("sample", [
        { name: "Skill", value: 8 },
        { name: "Ponder", value: false },
    ]);
    await waitFor(() => {
        expect(session.setOption).toHaveBeenCalledWith("live", "Skill", 8);
        expect(session.setOption).toHaveBeenCalledWith("live", "Ponder", false);
    });
});
