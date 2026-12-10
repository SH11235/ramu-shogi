import { invoke } from "@tauri-apps/api/core";
import { beforeEach, expect, it, vi } from "vitest";
import { createEngineRegistryService } from "./engine-registry-service";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

beforeEach(() => {
    vi.mocked(invoke).mockReset();
});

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

it("先の保存が失敗しても最後に選んだ値を保存してから読み直す", async () => {
    const registry = createEngineRegistryService();
    let rejectFirst = (_reason: Error) => {};
    vi.mocked(invoke).mockReturnValueOnce(
        new Promise<void>((_resolve, reject) => {
            rejectFirst = reject;
        }),
    );
    const first = registry.saveOptions("a", [{ name: "Skill", value: 13 }]);
    const second = registry.saveOptions("a", [{ name: "Skill", value: 17 }]);
    const reading = registry.loadOptions("a");
    expect(invoke).toHaveBeenCalledTimes(1);
    const rejected = expect(first).rejects.toThrow("disk");
    rejectFirst(new Error("disk"));
    await Promise.all([rejected, second, reading]);
    expect(vi.mocked(invoke).mock.calls.map(([name]) => name)).toEqual([
        "usi_engine_save_options",
        "usi_engine_save_options",
        "usi_engine_load_options",
    ]);
    expect(vi.mocked(invoke).mock.calls[1]?.[1]).toEqual({
        registrationId: "a",
        options: [{ name: "Skill", value: 17 }],
    });
});

it("他のエンジンの保存は待たず、登録解除は自身の保存を待つ", async () => {
    const registry = createEngineRegistryService();
    let finish = () => {};
    vi.mocked(invoke).mockReturnValueOnce(
        new Promise<void>((resolve) => {
            finish = resolve;
        }),
    );
    const writing = registry.saveOptions("a", []);
    const deleting = registry.delete("a");
    await registry.saveOptions("b", []);
    expect(invoke).toHaveBeenCalledTimes(2);
    finish();
    await Promise.all([writing, deleting]);
    expect(invoke).toHaveBeenLastCalledWith("usi_engine_delete", { registrationId: "a" });
});

it("コード付きの失敗は、コードと診断を持つ Error にして返す", async () => {
    vi.mocked(invoke).mockRejectedValueOnce({
        code: "processSpawnFailed",
        message: "Failed to spawn engine: denied",
        detail: "denied",
    });
    const failure = await createEngineRegistryService()
        .probe("engine.exe")
        .catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(Error);
    expect(failure).toMatchObject({
        code: "processSpawnFailed",
        detail: "denied",
        message: "Failed to spawn engine: denied",
    });
});
