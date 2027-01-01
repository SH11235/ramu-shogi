import {
    createEmptyHands,
    createInitialBoard,
    createKifuTree,
    NnueError,
    type NnueMeta,
    type PositionState,
    type PresetConfig,
} from "@shogi/app-core";
import { act, renderHook } from "@testing-library/react";
import { useRef, useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PresetDownloadTask } from "../../../providers/usePresetDownloadTask";
import { useGameControls } from "./useGameControls";
import type { UseKifuNavigationResult } from "./useKifuNavigation";
import { presetDownloadSize, useMatchNnueDownload } from "./useMatchNnueDownload";

const mocks = vi.hoisted(() => ({
    getManifest: vi.fn(),
    download: vi.fn(),
    refreshList: vi.fn(),
    signal: undefined as AbortSignal | undefined,
    shared: undefined as PresetDownloadTask | undefined,
}));
vi.mock("../../../adapters/preset-manager", () => ({
    downloadPreset: (
        config: PresetConfig,
        _storage: unknown,
        _onProgress: unknown,
        options?: { signal?: AbortSignal },
    ) => {
        mocks.signal = options?.signal;
        return mocks.download(config.presetKey);
    },
    createPresetManager: () => ({ getManifest: mocks.getManifest, download: mocks.download }),
}));
vi.mock("../../../providers/NnueContext", async () => {
    const { usePresetDownloadTask } = await import("../../../providers/usePresetDownloadTask");
    return {
        useNnueContextOptional: () => {
            const presetDownload = usePresetDownloadTask(mocks.refreshList);
            mocks.shared = presetDownload;
            return { storage: {}, refreshList: mocks.refreshList, presetDownload };
        },
    };
});
const preset = (key: string): PresetConfig => ({
    presetKey: key,
    displayName: key,
    description: "",
    url: "https://example.com/model",
    size: 1000,
    sha256: "hash",
    license: "MIT",
    releasedAt: "2026-10-11",
    recommendedFvScale: 24,
});
const selection = (key: string) => ({ presetKey: key, nnueId: null });
const missing = () => new NnueError("NNUE_NOT_DOWNLOADED", "missing");

beforeEach(() => {
    vi.clearAllMocks();
    mocks.refreshList.mockResolvedValue(undefined);
    mocks.getManifest.mockResolvedValue({
        presets: [
            preset("COCO"),
            {
                ...preset("RAMU"),
                progressCoefficients: {
                    url: "https://example.com/progress",
                    size: 200,
                    sha256: "coeff",
                },
            },
        ],
    });
});

describe("match download consent", () => {
    it("ignores concurrent start requests without abandoning the first consent", async () => {
        const resolveNnue = vi.fn().mockRejectedValue(missing());
        const { result } = renderHook(() =>
            useMatchNnueDownload({
                manifestUrl: "https://example.com/manifest",
                resolveNnue,
                setMessage: vi.fn(),
            }),
        );
        let pending: Promise<boolean> = Promise.resolve(true);
        let duplicate = true;
        await act(async () => {
            pending = result.current.ensureMatchNnue([selection("RAMU")]);
            duplicate = await result.current.ensureMatchNnue([selection("COCO")]);
        });
        expect(duplicate).toBe(false);
        expect(result.current.presets.map((config) => config.presetKey)).toEqual(["RAMU"]);
        expect(mocks.getManifest).toHaveBeenCalledOnce();
        act(() => result.current.cancel());
        expect(await pending).toBe(false);
    });
    it("does not fetch or ask when selections are already available", async () => {
        const resolveNnue = vi.fn().mockResolvedValue(null);
        const { result } = renderHook(() =>
            useMatchNnueDownload({
                manifestUrl: "https://example.com/manifest",
                resolveNnue,
                setMessage: vi.fn(),
            }),
        );
        let ready = false;
        await act(async () => {
            ready = await result.current.ensureMatchNnue([selection("COCO")]);
        });
        expect(ready).toBe(true);
        expect(mocks.getManifest).not.toHaveBeenCalled();
        expect(mocks.download).not.toHaveBeenCalled();
    });
    it("deduplicates both seats, includes progress size and never downloads before approval", async () => {
        const setMessage = vi.fn();
        const resolveNnue = vi.fn().mockRejectedValue(missing());
        const { result } = renderHook(() =>
            useMatchNnueDownload({
                manifestUrl: "https://example.com/manifest",
                resolveNnue,
                setMessage,
            }),
        );
        let pending: Promise<boolean> = Promise.resolve(true);
        await act(async () => {
            pending = result.current.ensureMatchNnue([selection("RAMU"), selection("RAMU")]);
        });
        expect(result.current.presets).toHaveLength(1);
        expect(presetDownloadSize(result.current.presets[0])).toBe(1200);
        expect(mocks.download).not.toHaveBeenCalled();
        act(() => result.current.cancel());
        expect(await pending).toBe(false);
        expect(setMessage).toHaveBeenLastCalledWith(expect.objectContaining({ type: "error" }));
    });
    it("waits for storage and validation before allowing start", async () => {
        let available = false;
        const resolveNnue = vi.fn(async () => {
            if (!available) throw missing();
            return null;
        });
        mocks.download.mockImplementation(async () => {
            available = true;
        });
        const { result } = renderHook(() =>
            useMatchNnueDownload({
                manifestUrl: "https://example.com/manifest",
                resolveNnue,
                setMessage: vi.fn(),
            }),
        );
        let pending: Promise<boolean> = Promise.resolve(false);
        await act(async () => {
            pending = result.current.ensureMatchNnue([selection("COCO")]);
        });
        await act(async () => {
            await result.current.download();
        });
        expect(await pending).toBe(true);
        expect(mocks.download).toHaveBeenCalledWith("COCO");
        expect(mocks.refreshList).toHaveBeenCalledOnce();
        expect(result.current.presets).toHaveLength(0);
    });
    it("keeps consent pending after failure and retries without redownloading successful files", async () => {
        const available = new Set<string>();
        const resolveNnue = vi.fn(async (value: { presetKey: string | null }) => {
            if (!available.has(value.presetKey ?? "")) throw missing();
            return null;
        });
        let failRamu = true;
        mocks.download.mockImplementation(async (key: string) => {
            if (key === "RAMU" && failRamu) throw new Error("network failed");
            available.add(key);
        });
        const { result } = renderHook(() =>
            useMatchNnueDownload({
                manifestUrl: "https://example.com/manifest",
                resolveNnue,
                setMessage: vi.fn(),
            }),
        );
        let pending: Promise<boolean> = Promise.resolve(false);
        let resolved = false;
        await act(async () => {
            pending = result.current.ensureMatchNnue([selection("COCO"), selection("RAMU")]);
            void pending.then(() => {
                resolved = true;
            });
        });
        await act(async () => {
            await result.current.download();
        });
        expect(resolved).toBe(false);
        expect(result.current.error).toBe("network failed");
        failRamu = false;
        await act(async () => {
            await result.current.download();
        });
        expect(await pending).toBe(true);
        expect(mocks.download.mock.calls.map(([key]) => key)).toEqual(["COCO", "RAMU", "RAMU"]);
    });
    it("continues the same start after a failed download once the replacement has been rendered", async () => {
        mocks.download.mockImplementation(async (key: string) => {
            if (key === "RAMU") throw new Error("network failed");
        });
        const available = new Set<string>();
        mocks.refreshList.mockImplementation(async () => void available.add("COCO"));
        const resolveNnue = vi.fn(async (value: { presetKey: string | null }) => {
            if (!available.has(value.presetKey ?? "")) throw missing();
            return null;
        });
        const { result } = renderHook(() => {
            const [replaced, setReplaced] = useState<string[]>([]);
            const rendered = useRef(replaced);
            rendered.current = replaced;
            const download = useMatchNnueDownload({
                manifestUrl: "https://example.com/manifest",
                resolveNnue,
                setMessage: vi.fn(),
            });
            return { ...download, rendered, setReplaced };
        });
        let pending: Promise<string[] | null> = Promise.resolve(null);
        await act(async () => {
            pending = result.current
                .ensureMatchNnue([selection("COCO"), selection("RAMU")])
                .then((ready) => (ready ? result.current.rendered.current : null));
        });
        await act(async () => {
            await result.current.download();
        });
        expect(result.current.error).toBe("network failed");
        await act(async () => {
            result.current.proceedWith(result.current.setReplaced);
        });
        expect(await pending).toEqual(["RAMU"]);
        expect(result.current.presets).toEqual([]);
    });
    it("does not mistake a damaged or custom model for a missing downloadable preset", async () => {
        const resolveNnue = vi
            .fn()
            .mockRejectedValue(new NnueError("NNUE_RESOLVE_FAILED", "invalid model"));
        const setMessage = vi.fn();
        const { result } = renderHook(() =>
            useMatchNnueDownload({
                manifestUrl: "https://example.com/manifest",
                resolveNnue,
                setMessage,
            }),
        );
        let ready = true;
        await act(async () => {
            ready = await result.current.ensureMatchNnue([selection("COCO")]);
        });
        expect(ready).toBe(false);
        expect(mocks.download).not.toHaveBeenCalled();
        expect(setMessage).toHaveBeenLastCalledWith({
            text: "invalid model",
            type: "error",
            aiUnavailable: true,
        });
    });
});

/** 対局の操作に要る最小限の props（局面の更新や時計は記録するだけ）。 */
function gameControlsProps(position: PositionState): Parameters<typeof useGameControls>[0] {
    return {
        positionRef: { current: position },
        navigation: {
            state: { currentPly: 0 },
            tree: createKifuTree(position, "startpos"),
            reset: vi.fn(),
        } as unknown as UseKifuNavigationResult,
        isMatchRunning: false,
        isPaused: false,
        isEditMode: false,
        positionReady: true,
        startSfen: "startpos",
        passRightsSettings: { enabled: false, senteInitialCount: 0, goteInitialCount: 0 },
        sides: { sente: { role: "human" }, gote: { role: "engine", engineId: "builtin" } },
        engineOptions: [{ id: "builtin", kind: "internal" }],
        senteNnueSelection: selection("RAMU"),
        goteNnueSelection: selection("RAMU"),
        matchEndedRef: { current: false },
        turnStartTimeRef: { current: 0 },
        stopTicking: vi.fn(),
        startTicking: vi.fn(),
        resetClocks: vi.fn(),
        stopAllEngines: vi.fn(async () => {}),
        prepareEngines: vi.fn(async () => true),
        ensureMatchNnue: vi.fn(async () => true),
        clearLegalCache: vi.fn(),
        refreshStartSfen: vi.fn(async () => "startpos"),
        setIsMatchRunning: vi.fn(),
        setIsPaused: vi.fn(),
        setIsEditMode: vi.fn(),
        setMatchStartPly: vi.fn(),
        setPosition: vi.fn(),
        setBasePosition: vi.fn(),
        setInitialBoard: vi.fn(),
        setStartSfen: vi.fn(),
        setPositionReady: vi.fn(),
        setLastMove: vi.fn(),
        setSelection: vi.fn(),
        setMessage: vi.fn(),
        setLastAddedBranchInfo: vi.fn(),
        setGameResult: vi.fn(),
        setShowResultDialog: vi.fn(),
        setEditFromSquare: vi.fn(),
        setEditPromoted: vi.fn(),
        setEditOwner: vi.fn(),
        setEditPieceType: vi.fn(),
    } as unknown as Parameters<typeof useGameControls>[0];
}

function deferred<T>() {
    let resolve: (value: T) => void = () => {};
    const promise = new Promise<T>((r) => {
        resolve = r;
    });
    return { promise, resolve };
}

describe("match download consent when the start is abandoned", () => {
    it("settles at once while the manifest is still loading and stays silent when it arrives", async () => {
        const manifest = deferred<unknown>();
        mocks.getManifest.mockReturnValue(manifest.promise);
        const setMessage = vi.fn();
        const resolveNnue = vi.fn().mockRejectedValue(missing());
        const { result } = renderHook(() =>
            useMatchNnueDownload({
                manifestUrl: "https://example.com/manifest",
                resolveNnue,
                setMessage,
            }),
        );
        const controller = new AbortController();
        let pending: Promise<boolean> = Promise.resolve(true);
        await act(async () => {
            pending = result.current.ensureMatchNnue([selection("RAMU")], controller.signal);
        });
        controller.abort();
        expect(await pending).toBe(false);

        await act(async () => {
            manifest.resolve({ presets: [preset("RAMU")] });
            await manifest.promise;
        });
        expect(result.current.presets).toEqual([]);
        expect(setMessage).not.toHaveBeenCalled();
    });

    it("closes the consent dialog without a notice when the start is abandoned", async () => {
        const setMessage = vi.fn();
        const resolveNnue = vi.fn().mockRejectedValue(missing());
        const { result } = renderHook(() =>
            useMatchNnueDownload({
                manifestUrl: "https://example.com/manifest",
                resolveNnue,
                setMessage,
            }),
        );
        const controller = new AbortController();
        let pending: Promise<boolean> = Promise.resolve(true);
        await act(async () => {
            pending = result.current.ensureMatchNnue([selection("RAMU")], controller.signal);
        });
        expect(result.current.presets.map((config) => config.presetKey)).toEqual(["RAMU"]);
        act(() => controller.abort());
        expect(await pending).toBe(false);
        expect(result.current.presets).toEqual([]);
        expect(setMessage).not.toHaveBeenCalledWith(expect.objectContaining({ type: "error" }));
    });

    it("ダウンロード中に開始そのものをやめたら、ダウンロードも止めて確認へ戻さずに閉じる", async () => {
        const setMessage = vi.fn();
        const resolveNnue = vi.fn().mockRejectedValue(missing());
        mocks.download.mockImplementationOnce(
            () =>
                new Promise((_, reject) => {
                    const abort = () => reject(new DOMException("aborted", "AbortError"));
                    if (mocks.signal?.aborted) abort();
                    mocks.signal?.addEventListener("abort", abort);
                }),
        );
        const { result } = renderHook(() =>
            useMatchNnueDownload({
                manifestUrl: "https://example.com/manifest",
                resolveNnue,
                setMessage,
            }),
        );
        const controller = new AbortController();
        let pending: Promise<boolean> = Promise.resolve(true);
        await act(async () => {
            pending = result.current.ensureMatchNnue([selection("RAMU")], controller.signal);
        });
        let downloading: Promise<void> = Promise.resolve();
        await act(async () => {
            downloading = result.current.download();
            await vi.waitFor(() => expect(mocks.download).toHaveBeenCalledWith("RAMU"));
        });
        await act(async () => {
            controller.abort();
            await downloading;
        });

        expect(mocks.signal?.aborted).toBe(true);
        expect(await pending).toBe(false);
        expect(result.current.presets).toEqual([]);
        expect(result.current.busy).toBe(false);
        expect(setMessage).not.toHaveBeenCalledWith(expect.objectContaining({ type: "error" }));
    });

    it.each([
        ["同じ AI", "COCO", true],
        ["この対局で使わない AI", "RAMU", false],
    ])(
        "別の画面で始めた%sのダウンロードを待ち、やめたときは対局で使う AI の分だけ止める",
        async (_, runningKey, stops) => {
            const resolveNnue = vi.fn().mockRejectedValue(missing());
            const { result } = renderHook(() =>
                useMatchNnueDownload({
                    manifestUrl: "https://example.com/manifest",
                    resolveNnue,
                    setMessage: vi.fn(),
                }),
            );
            let signal: AbortSignal | undefined;
            let elsewhere: Promise<unknown> = Promise.resolve();
            act(() => {
                const started = mocks.shared?.start(
                    runningKey,
                    (running) =>
                        new Promise((_, reject) => {
                            signal = running;
                            running.addEventListener("abort", () =>
                                reject(new DOMException("aborted", "AbortError")),
                            );
                        }),
                );
                elsewhere = started?.catch(() => {}) ?? Promise.reject(new Error("始まらない"));
            });
            let pending: Promise<boolean> = Promise.resolve(true);
            await act(async () => {
                pending = result.current.ensureMatchNnue([selection("COCO")]);
            });
            let downloading: Promise<void> = Promise.resolve();
            await act(async () => {
                downloading = result.current.download();
            });
            expect(result.current.busy).toBe(true);
            expect(mocks.download).not.toHaveBeenCalled();

            await act(async () => {
                result.current.stop();
                await downloading;
            });
            expect(signal?.aborted).toBe(stops);
            expect(result.current.presets).toHaveLength(1);
            expect(result.current.error).toBeNull();
            act(() => mocks.shared?.cancel());
            await act(async () => elsewhere);
            act(() => result.current.cancel());
            expect(await pending).toBe(false);
        },
    );

    it.each([
        { name: "未ダウンロードと分かっても", settle: () => Promise.reject(missing()) },
        { name: "端末にあると分かっても", settle: () => Promise.resolve(null) },
    ])(
        "端末の AI を確かめる間に画面を離れたら、$name、通信も開始も知らせもしない",
        async ({ settle }) => {
            let release: () => void = () => {};
            const checked = new Promise<void>((resolve) => {
                release = resolve;
            });
            const setMessage = vi.fn();
            const { result, unmount } = renderHook(() =>
                useMatchNnueDownload({
                    manifestUrl: "https://example.com/manifest",
                    resolveNnue: () => checked.then(settle),
                    setMessage,
                }),
            );
            let pending: Promise<boolean> = Promise.resolve(true);
            act(() => {
                pending = result.current.ensureMatchNnue([selection("COCO")]);
            });
            unmount();
            release();
            expect(await pending).toBe(false);
            expect(mocks.getManifest).not.toHaveBeenCalled();
            expect(setMessage).not.toHaveBeenCalled();
        },
    );

    it("ほかの AI のダウンロードを待つ間に画面を離れたら、終わっても次のダウンロードを始めない", async () => {
        const { result, unmount } = renderHook(() =>
            useMatchNnueDownload({
                manifestUrl: "https://example.com/manifest",
                resolveNnue: vi.fn().mockRejectedValue(missing()),
                setMessage: vi.fn(),
            }),
        );
        let save: () => void = () => {};
        act(() => {
            void mocks.shared?.start(
                "RAMU",
                () =>
                    new Promise((resolve) => {
                        save = () => resolve({ id: "ramu" } as NnueMeta);
                    }),
            );
        });
        let pending: Promise<boolean> = Promise.resolve(true);
        await act(async () => {
            pending = result.current.ensureMatchNnue([selection("COCO")]);
        });
        let downloading: Promise<void> = Promise.resolve();
        await act(async () => {
            downloading = result.current.download();
        });
        unmount();
        expect(await pending).toBe(false);
        save();
        await downloading;
        expect(mocks.download).not.toHaveBeenCalled();
    });
    it("別の画面で始めた同じ AI の保存が済んだら、取り直さずに対局を始める", async () => {
        let available = false;
        const resolveNnue = vi.fn(async () => {
            if (!available) throw missing();
            return null;
        });
        const { result } = renderHook(() =>
            useMatchNnueDownload({
                manifestUrl: "https://example.com/manifest",
                resolveNnue,
                setMessage: vi.fn(),
            }),
        );
        let save: () => void = () => {};
        act(() => {
            void mocks.shared?.start(
                "COCO",
                () =>
                    new Promise((resolve) => {
                        save = () => {
                            available = true;
                            resolve({ id: "coco" } as NnueMeta);
                        };
                    }),
            );
        });
        let pending: Promise<boolean> = Promise.resolve(false);
        await act(async () => {
            pending = result.current.ensureMatchNnue([selection("COCO")]);
        });
        let downloading: Promise<void> = Promise.resolve();
        await act(async () => {
            downloading = result.current.download();
        });
        await act(async () => {
            save();
            await downloading;
        });
        expect(await pending).toBe(true);
        expect(mocks.download).not.toHaveBeenCalled();
    });

    it("lets quitting a paused game return at once, and no dialog or clock follows the late check", async () => {
        const manifest = deferred<unknown>();
        mocks.getManifest.mockReturnValue(manifest.promise);
        const resolveNnue = vi.fn().mockRejectedValue(missing());
        const startTicking = vi.fn();
        const position = {
            board: createInitialBoard(),
            hands: createEmptyHands(),
            turn: "sente" as const,
            ply: 1,
        };
        const { result } = renderHook(() => {
            const download = useMatchNnueDownload({
                manifestUrl: "https://example.com/manifest",
                resolveNnue,
                setMessage: vi.fn(),
                silentOnDecline: true,
            });
            const controls = useGameControls({
                ...gameControlsProps(position),
                isPaused: true,
                startTicking,
                ensureMatchNnue: download.ensureMatchNnue,
            });
            return { download, controls };
        });
        let resuming: Promise<void> = Promise.resolve();
        await act(async () => {
            resuming = result.current.controls.resumeAutoPlay();
        });
        // 再開が評価関数の確認を待っている間に「対局をやめる」を確定する。
        await act(async () => {
            await result.current.controls.cancelPendingStart();
        });
        await resuming;
        expect(resolveNnue).toHaveBeenCalled();

        await act(async () => {
            manifest.resolve({ presets: [preset("RAMU")] });
            await manifest.promise;
        });
        expect(result.current.download.presets).toEqual([]);
        expect(startTicking).not.toHaveBeenCalled();
    });
});

describe("ダウンロードの取り消しと通信の停止", () => {
    const setup = async () => {
        const resolveNnue = vi.fn().mockRejectedValue(missing());
        const hook = renderHook(() =>
            useMatchNnueDownload({
                manifestUrl: "https://example.com/manifest",
                resolveNnue,
                setMessage: vi.fn(),
            }),
        );
        let approved: Promise<boolean> = Promise.resolve(false);
        await act(async () => {
            approved = hook.result.current.ensureMatchNnue([selection("COCO")]);
        });
        return { hook, approved };
    };

    it("やめると、失敗を出さずにダウンロードするかの確認へ戻る", async () => {
        mocks.download.mockImplementationOnce(
            () =>
                new Promise((_, reject) => {
                    const abort = () => reject(new DOMException("aborted", "AbortError"));
                    if (mocks.signal?.aborted) abort();
                    mocks.signal?.addEventListener("abort", abort);
                }),
        );
        const { hook } = await setup();
        let finished: Promise<void> = Promise.resolve();
        await act(async () => {
            finished = hook.result.current.download();
            await vi.waitFor(() => expect(mocks.download).toHaveBeenCalled());
        });
        expect(hook.result.current.busy).toBe(true);
        await act(async () => {
            hook.result.current.stop();
            await finished;
        });
        expect(hook.result.current.busy).toBe(false);
        expect(hook.result.current.error).toBeNull();
        expect(hook.result.current.presets.map((p) => p.presetKey)).toEqual(["COCO"]);
    });

    it("通信が止まって打ち切られたら、知らせを出して再試行できる状態に戻す", async () => {
        mocks.download.mockRejectedValueOnce(
            new NnueError(
                "NNUE_DOWNLOAD_STALLED",
                "通信が止まったため、ダウンロードを中断しました",
            ),
        );
        const { hook } = await setup();
        await act(async () => {
            await hook.result.current.download();
        });
        expect(hook.result.current.busy).toBe(false);
        expect(hook.result.current.error).toBe("通信が止まったため、ダウンロードを中断しました");
        expect(hook.result.current.presets).toHaveLength(1);
    });
});

describe("止めたときに、保存できた AI を残す", () => {
    it("最後の AI を保存した後の確認中に止めると、対局を始めずに、ダウンロードの要らない確認へ戻る", async () => {
        let available = false;
        let releaseCheck: () => void = () => {};
        const resolveNnue = vi.fn(async () => {
            if (!available) throw missing();
            // 保存した後の最後の確認を待たせる。
            await new Promise<void>((resolve) => {
                releaseCheck = resolve;
            });
            return null;
        });
        mocks.download.mockImplementationOnce(async () => {
            available = true;
        });
        const setMessage = vi.fn();
        const hook = renderHook(() =>
            useMatchNnueDownload({
                manifestUrl: "https://example.com/manifest",
                resolveNnue,
                setMessage,
            }),
        );
        let approved: Promise<boolean> = Promise.resolve(true);
        await act(async () => {
            approved = hook.result.current.ensureMatchNnue([selection("COCO")]);
        });
        let finished: Promise<void> = Promise.resolve();
        await act(async () => {
            finished = hook.result.current.download();
            await vi.waitFor(() => expect(mocks.refreshList).toHaveBeenCalled());
        });
        await act(async () => {
            hook.result.current.stop();
            releaseCheck();
            await finished;
        });

        expect(hook.result.current.busy).toBe(false);
        expect(hook.result.current.error).toBeNull();
        expect(hook.result.current.presets.map((p) => p.presetKey)).toEqual(["COCO"]);
        let settled = false;
        void approved.then(() => {
            settled = true;
        });
        await act(async () => {});
        expect(settled).toBe(false);
        expect(hook.result.current.ready).toBe(true);

        // そろっているので、閉じても未ダウンロードとは知らせない。
        setMessage.mockClear();
        act(() => hook.result.current.cancel());
        expect(await approved).toBe(false);
        expect(setMessage).not.toHaveBeenCalled();
        expect(hook.result.current.ready).toBe(false);
    });

    it("保存したあとの最後の確認で読み取りに失敗したら、準備ができたとは出さず、取り直さずに再試行させる", async () => {
        let available = false;
        const resolveNnue = vi.fn(async () => {
            if (!available) throw missing();
            throw new NnueError("NNUE_STORAGE_FAILED", "読み取りに失敗しました");
        });
        mocks.download.mockImplementationOnce(async () => {
            available = true;
        });
        const hook = renderHook(() =>
            useMatchNnueDownload({
                manifestUrl: "https://example.com/manifest",
                resolveNnue,
                setMessage: vi.fn(),
            }),
        );
        await act(async () => {
            void hook.result.current.ensureMatchNnue([selection("COCO")]);
        });
        await act(async () => {
            await hook.result.current.download();
        });
        expect(hook.result.current.error).toBe("読み取りに失敗しました");
        expect(hook.result.current.ready).toBe(false);

        await act(async () => {
            await hook.result.current.download();
        });
        expect(mocks.download).toHaveBeenCalledOnce();
        expect(hook.result.current.ready).toBe(false);
    });

    it("保存したあとの読み取りが返らなくても、止めればすぐ確認へ戻り、遅れて返った結果では始めない", async () => {
        let available = false;
        let releaseCheck: () => void = () => {};
        const resolveNnue = vi.fn(async () => {
            if (!available) throw missing();
            await new Promise<void>((resolve) => {
                releaseCheck = resolve;
            });
            return null;
        });
        mocks.download.mockImplementationOnce(async () => {
            available = true;
        });
        const hook = renderHook(() =>
            useMatchNnueDownload({
                manifestUrl: "https://example.com/manifest",
                resolveNnue,
                setMessage: vi.fn(),
            }),
        );
        let approved: Promise<boolean> = Promise.resolve(true);
        await act(async () => {
            approved = hook.result.current.ensureMatchNnue([selection("COCO")]);
        });
        let finished: Promise<void> = Promise.resolve();
        await act(async () => {
            finished = hook.result.current.download();
            await vi.waitFor(() => expect(resolveNnue).toHaveBeenCalledTimes(2));
        });
        await act(async () => {
            hook.result.current.stop();
            await finished;
        });
        expect(hook.result.current.busy).toBe(false);
        expect(hook.result.current.error).toBeNull();
        expect(hook.result.current.ready).toBe(false);

        let settled = false;
        void approved.then(() => {
            settled = true;
        });
        await act(async () => {
            releaseCheck();
        });
        expect(settled).toBe(false);
        expect(hook.result.current.ready).toBe(true);
    });

    it("準備完了の確認から始め直して読み取りに失敗したら、準備完了を取り消して失敗を出す", async () => {
        let available = false;
        let failRead = false;
        let releaseCheck: () => void = () => {};
        const resolveNnue = vi.fn(async () => {
            if (!available) throw missing();
            if (failRead) throw new NnueError("NNUE_STORAGE_FAILED", "読み取りに失敗しました");
            await new Promise<void>((resolve) => {
                releaseCheck = resolve;
            });
            return null;
        });
        mocks.download.mockImplementationOnce(async () => {
            available = true;
        });
        const hook = renderHook(() =>
            useMatchNnueDownload({
                manifestUrl: "https://example.com/manifest",
                resolveNnue,
                setMessage: vi.fn(),
            }),
        );
        let approved: Promise<boolean> = Promise.resolve(true);
        await act(async () => {
            approved = hook.result.current.ensureMatchNnue([selection("COCO")]);
        });
        let finished: Promise<void> = Promise.resolve();
        await act(async () => {
            finished = hook.result.current.download();
            await vi.waitFor(() => expect(resolveNnue).toHaveBeenCalledTimes(2));
        });
        await act(async () => {
            hook.result.current.stop();
            await finished;
            releaseCheck();
        });
        expect(hook.result.current.ready).toBe(true);

        failRead = true;
        await act(async () => {
            await hook.result.current.download();
        });
        expect(hook.result.current.ready).toBe(false);
        expect(hook.result.current.error).toBe("読み取りに失敗しました");
        expect(mocks.download).toHaveBeenCalledOnce();
        let settled = false;
        void approved.then(() => {
            settled = true;
        });
        await act(async () => {});
        expect(settled).toBe(false);
    });

    it("先手用を保存した後に後手用を止めると、一覧を更新し、確認には残りだけを出す", async () => {
        const saved = new Set<string>();
        const resolveNnue = vi.fn(async ({ presetKey }: { presetKey: string | null }) => {
            if (!presetKey || !saved.has(presetKey)) throw missing();
            return null;
        });
        mocks.download.mockImplementation(async (key: string) => {
            if (key === "COCO") {
                saved.add(key);
                return;
            }
            await new Promise((_, reject) => {
                const abort = () => reject(new DOMException("aborted", "AbortError"));
                if (mocks.signal?.aborted) abort();
                mocks.signal?.addEventListener("abort", abort);
            });
        });
        const hook = renderHook(() =>
            useMatchNnueDownload({
                manifestUrl: "https://example.com/manifest",
                resolveNnue,
                setMessage: vi.fn(),
            }),
        );
        await act(async () => {
            void hook.result.current.ensureMatchNnue([selection("COCO"), selection("RAMU")]);
        });
        let finished: Promise<void> = Promise.resolve();
        await act(async () => {
            finished = hook.result.current.download();
            await vi.waitFor(() => expect(mocks.download).toHaveBeenCalledWith("RAMU"));
        });
        await act(async () => {
            hook.result.current.stop();
            await finished;
        });

        expect(mocks.refreshList).toHaveBeenCalled();
        expect(hook.result.current.busy).toBe(false);
        expect(hook.result.current.error).toBeNull();
        expect(hook.result.current.presets.map((p) => p.presetKey)).toEqual(["RAMU"]);
        // ダイアログの明細は、求めた AI の並びのまま出す。
        expect(hook.result.current.requested.map((p) => p.presetKey)).toEqual(["COCO", "RAMU"]);
        expect(hook.result.current.ready).toBe(false);
        mocks.download.mockReset();
    });
});
