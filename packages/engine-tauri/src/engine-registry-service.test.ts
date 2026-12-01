import { invoke } from "@tauri-apps/api/core";
import { expect, it, vi } from "vitest";
import { createEngineRegistryService } from "./engine-registry-service";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

it("設定の読み書きと登録解除にネイティブ側の登録IDを渡す", async () => {
    const registry = createEngineRegistryService();
    const registrationId = "example-engine";
    const options = [{ name: "Skill", value: 13 }];
    await registry.saveOptions(registrationId, options);
    vi.mocked(invoke).mockResolvedValueOnce(options);
    expect(await registry.loadOptions(registrationId)).toEqual(options);
    await registry.delete(registrationId);
    expect(vi.mocked(invoke).mock.calls).toEqual([
        ["usi_engine_save_options", { registrationId, options }],
        ["usi_engine_load_options", { registrationId }],
        ["usi_engine_delete", { registrationId }],
    ]);
});
