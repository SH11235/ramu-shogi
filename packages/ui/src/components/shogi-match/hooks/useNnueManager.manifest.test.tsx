import { createDefaultNnueSelection, type NnueStorage } from "@shogi/app-core";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PRESET_MANIFEST_TIMEOUT_MS } from "../../../adapters/preset-manager";
import { NnueProvider } from "../../../providers/NnueContext";
import { useNnueManager } from "./useNnueManager";

// AI の一覧（manifest）の応答が返らない通信。期限で打ち切られる。
const hangingFetch = (_url: string, init?: { signal?: AbortSignal }) =>
    new Promise((_, reject) => {
        init?.signal?.addEventListener("abort", () =>
            reject(new DOMException("aborted", "AbortError")),
        );
    });

const storage: NnueStorage = {
    capabilities: { supportsFileImport: true, supportsPathImport: false, supportsLoad: true },
    save: vi.fn(),
    load: vi.fn(),
    loadStream: vi.fn(),
    delete: vi.fn(),
    listMeta: vi.fn(async () => []),
    getMeta: vi.fn(async () => null),
    updateMeta: vi.fn(),
    getUsage: vi.fn(async () => ({ used: 0 })),
    listByContentHash: vi.fn(async () => []),
    listByPresetKey: vi.fn(async () => []),
};

const wrapper = ({ children }: { children: ReactNode }) => (
    <NnueProvider storage={storage}>{children}</NnueProvider>
);

const renderManager = (onRender: () => void = () => {}) =>
    renderHook(
        () => {
            onRender();
            return useNnueManager({
                defaultNnueSelection: createDefaultNnueSelection("ramu"),
                manifestUrl: "https://example.test/nnue/manifest.json",
                restartEngineForNnue: async () => {},
            });
        },
        { wrapper },
    );

const passManifestDeadline = async () => {
    await act(async () => {
        await vi.advanceTimersByTimeAsync(PRESET_MANIFEST_TIMEOUT_MS + 100);
    });
};

describe("useNnueManager: AI の一覧を取得できなかったとき", () => {
    beforeEach(() => {
        localStorage.clear();
        vi.useFakeTimers();
        vi.stubGlobal("fetch", vi.fn(hangingFetch));
    });
    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    it("期限切れの空の一覧を根拠に、保存済みの選択を簡易 AI へ替えない", async () => {
        const COCO = JSON.stringify({ presetKey: "coco", nnueId: null });
        localStorage.setItem("shogi:senteNnueSelection", COCO);
        localStorage.setItem("shogi:goteNnueSelection", COCO);
        localStorage.setItem("shogi:analysisNnueSelection", COCO);
        const { result } = renderManager();
        expect(result.current.isPresetsLoading).toBe(true);
        await passManifestDeadline();
        expect(result.current.isPresetsLoading).toBe(false);

        expect(result.current.senteNnueSelection.presetKey).toBe("coco");
        expect(result.current.goteNnueSelection.presetKey).toBe("coco");
        expect(result.current.analysisNnueSelection.presetKey).toBe("coco");
        expect(localStorage.getItem("shogi:goteNnueSelection")).toBe(COCO);
    });

    it("初めて開いたときも、期限切れの後に再描画が続かない", async () => {
        let renders = 0;
        const { result } = renderManager(() => {
            renders += 1;
        });
        await passManifestDeadline();
        const settled = renders;
        await act(async () => {
            await vi.advanceTimersByTimeAsync(1000);
        });

        expect(renders).toBe(settled);
        expect(result.current.goteNnueSelection.presetKey).toBe("ramu");
    });
});
