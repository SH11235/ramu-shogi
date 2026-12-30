import { expect, it, vi } from "vitest";
import { ensureWasmModule } from "./index";

const init = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("../pkg/engine_wasm.js", async (importOriginal) => ({
    ...(await importOriginal<object>()),
    default: init,
}));

it("初期化に失敗したら次の呼び出しでやり直し、成功したら使い回す", async () => {
    init.mockRejectedValueOnce(new Error("404"));
    await expect(ensureWasmModule()).rejects.toThrow("404");
    await ensureWasmModule();
    await ensureWasmModule();
    expect(init).toHaveBeenCalledTimes(2);
});
