import { cleanup, fireEvent, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { preloadDogSounds } from "./dogSound";
import { normalizeSoundVoice, useShogiSound } from "./useShogiSound";

vi.mock("./dogSound", () => ({
    preloadDogSounds: vi.fn(),
    playDogSound: vi.fn(),
    playDogEndSound: vi.fn(),
}));

const BASE = "/sounds/dog/v1/";

describe("useShogiSound: 犬の声の先読み", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.mocked(preloadDogSounds).mockClear();
    });
    afterEach(() => {
        cleanup();
        vi.useRealTimers();
    });

    it("画面を開いた時点では読まず、最初の操作で 1 回だけ読む", () => {
        renderHook(() => useShogiSound({ dogSoundBaseUrl: BASE }));
        expect(preloadDogSounds).not.toHaveBeenCalled();

        fireEvent.pointerDown(document.body);
        fireEvent.keyDown(document.body);
        vi.runAllTimers();
        expect(preloadDogSounds).toHaveBeenCalledExactlyOnceWith(BASE);
    });

    it("操作がなくても時間が経てば読む", () => {
        renderHook(() => useShogiSound({ dogSoundBaseUrl: BASE }));
        vi.runAllTimers();
        expect(preloadDogSounds).toHaveBeenCalledExactlyOnceWith(BASE);
    });

    it("画面を離れたら読まない", () => {
        const { unmount } = renderHook(() => useShogiSound({ dogSoundBaseUrl: BASE }));
        unmount();
        fireEvent.pointerDown(document.body);
        vi.runAllTimers();
        expect(preloadDogSounds).not.toHaveBeenCalled();
    });
});

describe("normalizeSoundVoice", () => {
    it("keeps known voices and falls back for anything else", () => {
        expect(normalizeSoundVoice("standard", "dog")).toBe("standard");
        expect(normalizeSoundVoice("dog", "standard")).toBe("dog");
        expect(normalizeSoundVoice("cat", "dog")).toBe("dog");
        expect(normalizeSoundVoice(undefined, "dog")).toBe("dog");
    });
});
