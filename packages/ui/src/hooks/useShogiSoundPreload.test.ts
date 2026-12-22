import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useShogiSound } from "./useShogiSound";

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

it("先読みを待っている間の手は、犬の声の設定なら通常の駒音に切り替えない", async () => {
    const createBuffer = vi.fn(() => {
        throw new Error("no audio output in tests");
    });
    vi.stubGlobal(
        "AudioContext",
        vi.fn(function createAudioContextStub() {
            return { state: "running", sampleRate: 48000, currentTime: 0, createBuffer };
        }),
    );
    vi.stubGlobal("OfflineAudioContext", vi.fn());
    const fetchMock = vi.fn(() => new Promise<Response>(() => {}));
    vi.stubGlobal("fetch", fetchMock);

    const { result } = renderHook(() => useShogiSound({ dogSoundBaseUrl: "/sounds/dog/v1/" }));
    expect(fetchMock).not.toHaveBeenCalled();

    result.current.playSound("move_opponent", { voice: "dog", scene: "move" });
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(createBuffer).not.toHaveBeenCalled();

    // 通常の駒音なら、この環境でも音の生成まで進む。
    result.current.playSound("move_opponent", { voice: "standard", scene: "move" });
    await vi.waitFor(() => expect(createBuffer).toHaveBeenCalled());
});
