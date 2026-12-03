import type {
    EngineRegistryService,
    OptionValue,
    PreviewSessionService,
} from "@shogi/engine-tauri";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { EngineManagerPanel } from "./EngineManagerPanel";

function services() {
    const registry: EngineRegistryService = {
        list: vi.fn().mockResolvedValue([
            {
                id: "sample",
                displayName: "Sample",
                author: "",
                path: "sample",
                options: [{ name: "Skill", type: "spin", min: 1, max: 20, default: 8 }],
            },
        ]),
        loadOptions: vi.fn().mockResolvedValue([]),
        saveOptions: vi.fn().mockResolvedValue(undefined),
        probe: vi.fn(),
        save: vi.fn(),
        delete: vi.fn(),
    };
    const preview: PreviewSessionService = {
        start: vi.fn().mockResolvedValue("session"),
        setOption: vi.fn(),
        sendButton: vi.fn(),
        dispose: vi.fn().mockResolvedValue(undefined),
        getStatus: () => ({ state: "ready", registrationId: "sample", sessionId: "session" }),
    };
    return { registry, preview };
}

it("オプションを変えた直後に閉じても保存を取り消さない", async () => {
    const { registry, preview } = services();
    const view = render(
        <EngineManagerPanel
            registryService={registry}
            previewSessionService={preview}
            onOpenNnueLibrary={vi.fn()}
        />,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Sample" }));
    await screen.findByText("接続済み");
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "17" } });
    view.unmount();
    expect(registry.saveOptions).toHaveBeenCalledWith("sample", [{ name: "Skill", value: 17 }]);
    expect(preview.setOption).not.toHaveBeenCalled();
});

it("登録を切り替えた直後は前のエンジンの設定値を編集させない", async () => {
    const { registry, preview } = services();
    const [first] = await registry.list();
    vi.mocked(registry.list).mockResolvedValue([
        first,
        { ...first, id: "second", displayName: "Second" },
    ]);
    let finish = (_values: OptionValue[]) => {};
    vi.mocked(registry.loadOptions)
        .mockResolvedValueOnce([{ name: "Other", value: 5 }])
        .mockReturnValueOnce(
            new Promise<OptionValue[]>((resolve) => {
                finish = resolve;
            }),
        );
    render(
        <EngineManagerPanel
            registryService={registry}
            previewSessionService={preview}
            onOpenNnueLibrary={vi.fn()}
        />,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Sample" }));
    await screen.findByText("接続済み");
    fireEvent.click(screen.getByRole("button", { name: "Second" }));
    expect(screen.queryByRole("spinbutton")).toBeNull();
    await act(async () => {
        finish([{ name: "Skill", value: 10 }]);
    });
    fireEvent.change(await screen.findByRole("spinbutton"), { target: { value: "18" } });
    expect(registry.saveOptions).toHaveBeenCalledWith("second", [{ name: "Skill", value: 18 }]);
});
