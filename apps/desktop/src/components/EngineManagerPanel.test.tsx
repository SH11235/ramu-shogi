import type {
    EngineRegistration,
    EngineRegistryService,
    PreviewSessionService,
} from "@shogi/engine-tauri";
import { open } from "@tauri-apps/plugin-dialog";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { EngineManagerPanel } from "./EngineManagerPanel";

vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));

function renderManager(initialEngines: EngineRegistration[] = [], listError?: Error) {
    const engines: EngineRegistration[] = [...initialEngines];
    const registry = {
        list: vi.fn(async () => {
            if (listError) throw listError;
            return [...engines];
        }),
        probe: vi.fn(async () => ({ name: "YaneuraOu", author: "engine author", options: [] })),
        save: vi.fn(async (engine: EngineRegistration) => {
            engines.push(engine);
        }),
        delete: vi.fn(),
        loadOptions: vi.fn(async () => []),
        saveOptions: vi.fn(),
    } satisfies EngineRegistryService;
    const preview = {
        start: vi.fn(),
        setOption: vi.fn(),
        sendButton: vi.fn(),
        getStatus: () => ({ state: "idle" }) as const,
        dispose: vi.fn(),
    } satisfies PreviewSessionService;
    const openLibrary = vi.fn();
    render(
        <EngineManagerPanel
            registryService={registry}
            previewSessionService={preview}
            onOpenNnueLibrary={openLibrary}
        />,
    );
    return { registry, preview, openLibrary };
}

afterEach(() => {
    cleanup();
    vi.clearAllMocks();
});

it("NNUE は既存の評価関数ライブラリで管理する", async () => {
    const { openLibrary, registry } = renderManager();
    await screen.findByText("外部 USI エンジンは未登録です。");
    fireEvent.click(screen.getByRole("button", { name: "評価関数ライブラリを開く" }));
    expect(openLibrary).toHaveBeenCalledTimes(1);
    expect(open).not.toHaveBeenCalled();
    expect(registry.probe).not.toHaveBeenCalled();
});

it("外部 USI に NNUE を選ぶと、起動前に評価関数の登録先を示す", async () => {
    vi.mocked(open).mockResolvedValueOnce("weights.NNUE");
    const { registry } = renderManager();
    fireEvent.click(screen.getByRole("button", { name: "実行ファイルを登録…" }));
    expect((await screen.findByRole("alert")).textContent).toContain("評価関数ライブラリ");
    expect(registry.probe).not.toHaveBeenCalled();
});

it("評価関数の .bin を選ぶと、起動エラーと評価関数ライブラリへの案内を表示する", async () => {
    vi.mocked(open).mockResolvedValueOnce("RAMU.bin");
    const { registry } = renderManager();
    registry.probe.mockRejectedValueOnce(new Error("実行できません"));
    fireEvent.click(screen.getByRole("button", { name: "実行ファイルを登録…" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("実行できません");
    expect(alert.textContent).toContain("評価関数ライブラリ");
    expect(registry.save).not.toHaveBeenCalled();
});

it.each(["YaneuraOu.exe", "YaneuraOu.bin"])(
    "%s を登録し、登録済みの名前から設定を開く",
    async (path) => {
        vi.mocked(open).mockResolvedValueOnce(path);
        const { registry, preview } = renderManager();
        fireEvent.click(screen.getByRole("button", { name: "実行ファイルを登録…" }));
        fireEvent.click(await screen.findByRole("button", { name: /YaneuraOu/ }));
        expect(registry.probe).toHaveBeenCalledWith(path);
        await waitFor(() => expect(preview.start).toHaveBeenCalledTimes(1));
        expect(registry.save).toHaveBeenCalledTimes(1);
        expect(open).toHaveBeenCalledTimes(1);
    },
);

it("登録の一覧を読み込めないときは、未登録と表示せずに理由を示す", async () => {
    renderManager([], new Error("登録済みエンジンの一覧を読み込めません"));
    expect((await screen.findByRole("alert")).textContent).toContain("読み込めません");
    expect(screen.queryByText("外部 USI エンジンは未登録です。")).toBeNull();
});

it("削除に失敗したときは理由を示し、登録を残す", async () => {
    const { registry } = renderManager([
        {
            id: "engine-a",
            path: "YaneuraOu.exe",
            displayName: "YaneuraOu",
            author: "engine author",
            options: [],
        },
    ]);
    registry.delete.mockRejectedValueOnce(new Error("登録済みエンジンの一覧を読み込めません"));
    fireEvent.click(await screen.findByRole("button", { name: /YaneuraOu/ }));
    fireEvent.click(await screen.findByRole("button", { name: "削除" }));
    const dialog = await screen.findByRole("alertdialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "削除" }));
    expect((await screen.findByRole("alert")).textContent).toContain("読み込めません");
    expect(screen.getByRole("button", { name: /YaneuraOu/ })).toBeTruthy();
});

it("一覧のエラーは、登録の操作を取り消しても表示し続ける", async () => {
    vi.mocked(open).mockResolvedValueOnce(null);
    renderManager([], new Error("登録済みエンジンの一覧を読み込めません"));
    await screen.findByRole("alert");
    fireEvent.click(screen.getByRole("button", { name: "実行ファイルを登録…" }));
    await waitFor(() => expect(open).toHaveBeenCalledTimes(1));
    expect(screen.getByRole("alert").textContent).toContain("読み込めません");
});
