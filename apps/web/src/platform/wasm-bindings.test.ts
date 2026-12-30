import { beforeEach, expect, it, vi } from "vitest";

const { init, probe, reload, imported } = vi.hoisted(() => ({
    init: vi.fn(),
    probe: vi.fn(),
    reload: vi.fn(),
    imported: vi.fn(),
}));
vi.mock("@shogi/engine-wasm", () => {
    imported();
    return {
        defaultWasmModuleUrl: new URL("https://example.com/engine.wasm"),
        ensureWasmModule: init,
    };
});
vi.mock("./stale-deploy-reload", () => ({
    isStaleAssetError: () => false,
    assetReturnsNotOk: probe,
    reloadForStaleDeploy: reload,
}));
beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
});

it("読み込みは最初の利用まで待ち、同時に使う場合も初期化を共有する", async () => {
    const { loadWasmBindings } = await import("./wasm-bindings");
    expect(imported).not.toHaveBeenCalled();
    const first = loadWasmBindings();
    expect(loadWasmBindings()).toBe(first);
    await first;
    expect(init).toHaveBeenCalledTimes(1);
    expect(probe).not.toHaveBeenCalled();
});

it.each([true, false])(
    "Wasm の初期化に失敗し、読み直しもできなければ失敗を伝える (欠損 %s)",
    async (missing) => {
        const { loadWasmBindings } = await import("./wasm-bindings");
        init.mockRejectedValueOnce(new Error("compile failed"));
        probe.mockResolvedValueOnce(missing);
        reload.mockReturnValueOnce(false);
        await expect(loadWasmBindings()).rejects.toThrow("compile failed");
        expect(probe).toHaveBeenCalledTimes(1);
        expect(reload).toHaveBeenCalledTimes(missing ? 1 : 0);
        reload.mockReset();
    },
);

it("アセットが消えていて読み直しを待つ間は、失敗を伝えない", async () => {
    const { loadWasmBindings } = await import("./wasm-bindings");
    init.mockRejectedValueOnce(new Error("compile failed"));
    probe.mockResolvedValueOnce(true);
    reload.mockReturnValueOnce(true);
    const settled = vi.fn();
    loadWasmBindings().then(settled, settled);
    await vi.waitFor(() => expect(reload).toHaveBeenCalledWith(true));
    await new Promise((resolve) => setTimeout(resolve));
    expect(settled).not.toHaveBeenCalled();
    // 画面を移って予約が消えたあとに盤を使うと、読み込みからやり直す
    await loadWasmBindings();
    expect(init).toHaveBeenCalledTimes(2);
});
