import type { NnueMeta, NnueStorage, PresetManifest } from "@shogi/app-core";
import { act, render, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NnueProvider, type ValidateNnueHeader } from "../providers/NnueContext";
import { UsageTrackingProvider } from "../providers/UsageContext";
import { getDownloadedMeta, usePresetManager } from "./usePresetManager";

// モック fetch（各テスト後に復元）
const mockFetch = vi.fn();

beforeEach(() => {
    vi.stubGlobal("fetch", mockFetch);
});

afterEach(() => {
    vi.unstubAllGlobals();
});

// テスト用の NnueMeta
const createTestMeta = (overrides: Partial<NnueMeta> = {}): NnueMeta => ({
    id: "meta-id-123",
    displayName: "Test NNUE",
    originalFileName: "test.nnue",
    size: 1024,
    contentHashSha256: "abc123def456abc123def456abc123def456abc123def456abc123def456abc1",
    source: "preset",
    presetKey: "test-nnue",
    createdAt: Date.now(),
    verified: false,
    ...overrides,
});

// テスト用の manifest
const createTestManifest = (): PresetManifest => ({
    version: 1,
    updatedAt: "2024-01-01T00:00:00Z",
    presets: [
        {
            presetKey: "test-nnue",
            displayName: "Test NNUE",
            description: "Test description",
            url: "https://example.com/test.nnue",
            size: 1024,
            sha256: "abc123def456abc123def456abc123def456abc123def456abc123def456abc1",
            license: "MIT",
            releasedAt: "2024-01-01",
            recommendedFvScale: 16,
        },
    ],
});

// モックストレージを作成
const createMockStorage = (overrides: Partial<NnueStorage> = {}): NnueStorage => ({
    capabilities: {
        supportsFileImport: true,
        supportsPathImport: false,
        supportsLoad: true,
    },
    save: vi.fn().mockResolvedValue(undefined),
    load: vi.fn().mockResolvedValue(new Uint8Array()),
    loadStream: vi.fn().mockResolvedValue(new ReadableStream()),
    delete: vi.fn().mockResolvedValue(undefined),
    listMeta: vi.fn().mockResolvedValue([]),
    getMeta: vi.fn().mockResolvedValue(null),
    updateMeta: vi.fn().mockResolvedValue(undefined),
    getUsage: vi.fn().mockResolvedValue({ used: 0 }),
    listByContentHash: vi.fn().mockResolvedValue([]),
    listByPresetKey: vi.fn().mockResolvedValue([]),
    ...overrides,
});

const createWrapper =
    (storage: NnueStorage) =>
    ({ children }: { children: ReactNode }) => (
        <NnueProvider storage={storage}>{children}</NnueProvider>
    );

function Screen({
    onRender,
}: {
    onRender: (manager: ReturnType<typeof usePresetManager>) => void;
}) {
    onRender(usePresetManager({ manifestUrl: "https://example.com/manifest.json" }));
    return null;
}

describe("usePresetManager", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    describe("初期状態", () => {
        it("NnueProvider 外では isConfigured が false を返す", () => {
            const { result } = renderHook(() =>
                usePresetManager({ manifestUrl: "https://example.com/manifest.json" }),
            );

            expect(result.current.isConfigured).toBe(false);
            expect(result.current.presets).toEqual([]);
        });

        it("manifestUrl がない場合は isConfigured が false を返す", () => {
            const storage = createMockStorage();
            const { result } = renderHook(() => usePresetManager(), {
                wrapper: createWrapper(storage),
            });

            expect(result.current.isConfigured).toBe(false);
        });

        it("正しく設定されている場合は isConfigured が true を返す", () => {
            const storage = createMockStorage();
            const { result } = renderHook(
                () => usePresetManager({ manifestUrl: "https://example.com/manifest.json" }),
                { wrapper: createWrapper(storage) },
            );

            expect(result.current.isConfigured).toBe(true);
        });
    });

    describe("自動フェッチ", () => {
        it("autoFetch=true の場合、マウント時にプリセット一覧を取得する", async () => {
            const manifest = createTestManifest();
            const storage = createMockStorage();

            mockFetch.mockResolvedValue({
                ok: true,
                json: () => Promise.resolve(manifest),
            });

            const { result } = renderHook(
                () =>
                    usePresetManager({
                        manifestUrl: "https://example.com/manifest.json",
                        autoFetch: true,
                    }),
                { wrapper: createWrapper(storage) },
            );

            expect(result.current.isLoading).toBe(true);

            await waitFor(() => {
                expect(result.current.isLoading).toBe(false);
            });

            expect(result.current.presets).toHaveLength(1);
            expect(result.current.presets[0].config.presetKey).toBe("test-nnue");
        });

        it("autoFetch=false の場合、マウント時にフェッチしない", async () => {
            const storage = createMockStorage();

            const { result } = renderHook(
                () =>
                    usePresetManager({
                        manifestUrl: "https://example.com/manifest.json",
                        autoFetch: false,
                    }),
                { wrapper: createWrapper(storage) },
            );

            // フェッチが呼ばれないことを確認
            expect(mockFetch).not.toHaveBeenCalled();
            expect(result.current.presets).toEqual([]);
        });
    });

    describe("refresh", () => {
        it("refresh でプリセット一覧を再取得できる", async () => {
            const manifest = createTestManifest();
            const storage = createMockStorage();

            mockFetch.mockResolvedValue({
                ok: true,
                json: () => Promise.resolve(manifest),
            });

            const { result } = renderHook(
                () =>
                    usePresetManager({
                        manifestUrl: "https://example.com/manifest.json",
                        autoFetch: false,
                    }),
                { wrapper: createWrapper(storage) },
            );

            expect(result.current.presets).toEqual([]);

            await act(async () => {
                await result.current.refresh();
            });

            expect(result.current.presets).toHaveLength(1);
        });

        it("refresh 失敗時にエラーを設定する", async () => {
            const storage = createMockStorage();

            mockFetch.mockRejectedValue(new Error("Network error"));

            const { result } = renderHook(
                () =>
                    usePresetManager({
                        manifestUrl: "https://example.com/manifest.json",
                        autoFetch: false,
                    }),
                { wrapper: createWrapper(storage) },
            );

            await act(async () => {
                await result.current.refresh();
            });

            expect(result.current.error).not.toBeNull();
            expect(result.current.error?.code).toBe("NNUE_DOWNLOAD_FAILED");
        });
    });

    describe("download", () => {
        it("manager が初期化されていない場合はエラーを返す", async () => {
            const { result } = renderHook(() => usePresetManager());

            await act(async () => {
                await result.current.download("test-nnue");
            });

            expect(result.current.error).not.toBeNull();
            expect(result.current.error?.code).toBe("NNUE_STORAGE_FAILED");
        });

        it("既にダウンロード中の場合はエラーを返す", async () => {
            const manifest = createTestManifest();
            const storage = createMockStorage();

            // ダウンロードが完了しないモック
            let resolveDownload: (() => void) | undefined;
            mockFetch
                .mockResolvedValueOnce({
                    ok: true,
                    json: () => Promise.resolve(manifest),
                })
                .mockImplementationOnce(
                    () =>
                        new Promise((resolve) => {
                            resolveDownload = () =>
                                resolve({
                                    ok: true,
                                    headers: new Headers(),
                                    body: new ReadableStream({
                                        start(controller) {
                                            controller.close();
                                        },
                                    }),
                                });
                        }),
                );

            const { result } = renderHook(
                () =>
                    usePresetManager({
                        manifestUrl: "https://example.com/manifest.json",
                        autoFetch: false,
                    }),
                { wrapper: createWrapper(storage) },
            );

            // 1つ目のダウンロードを開始（完了しない）
            act(() => {
                void result.current.download("test-nnue");
            });

            // downloadingKey が設定されるのを待つ
            await waitFor(() => {
                expect(result.current.downloadingKey).toBe("test-nnue");
            });

            // 2つ目のダウンロードを試みる
            await act(async () => {
                await result.current.download("test-nnue");
            });

            expect(result.current.error?.code).toBe("NNUE_DOWNLOAD_IN_PROGRESS");

            // クリーンアップ
            resolveDownload?.();
        });

        it("同じ中身のファイルを手で足してあっても、配布 AI として別に保存し、手で足した方は変えない", async () => {
            const data = new Uint8Array(1024).fill(7);
            const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
            const sha256 = [...digest].map((b) => b.toString(16).padStart(2, "0")).join("");
            const manifest = createTestManifest();
            manifest.presets[0].sha256 = sha256;
            const mine = createTestMeta({
                id: "mine",
                displayName: "自分の名前",
                source: "user-uploaded",
                presetKey: undefined,
                contentHashSha256: sha256,
                fvScale: 30,
            });
            const metas = new Map([[mine.id, mine]]);
            const storage = createMockStorage({
                save: vi.fn(async (id, _data, meta) => void metas.set(id, meta)),
                listMeta: vi.fn(async () => [...metas.values()]),
                listByContentHash: vi.fn(async () => [...metas.values()]),
                listByPresetKey: vi.fn(async (key) =>
                    [...metas.values()].filter((meta) => meta.presetKey === key),
                ),
            });
            mockFetch.mockImplementation(async (url: string) =>
                url.endsWith("manifest.json")
                    ? { ok: true, json: async () => manifest }
                    : { ok: true, headers: new Headers(), body: new Response(data).body },
            );
            const { result } = renderHook(
                () => usePresetManager({ manifestUrl: "https://example.com/manifest.json" }),
                { wrapper: createWrapper(storage) },
            );
            await waitFor(() => expect(result.current.presets[0]?.status).toBe("not-downloaded"));

            await act(async () => {
                await result.current.download("test-nnue");
            });

            expect(result.current.presets[0].status).toBe("latest");
            expect(metas.get(mine.id)).toEqual(mine);
            expect(storage.delete).not.toHaveBeenCalled();
            expect(storage.updateMeta).not.toHaveBeenCalled();
        });

        it("保存した後の形式の確かめが終わらなくても、ダウンロードを終えて次を始められる", async () => {
            const saved = createTestMeta({ size: 1024 });
            const storage = createMockStorage({
                listByPresetKey: vi.fn().mockResolvedValue([saved]),
                loadStream: vi.fn(async () => new Response(new Uint8Array(1024)).body as never),
            });
            mockFetch.mockResolvedValue({ ok: true, json: async () => createTestManifest() });
            const format = { architecture: "HalfKP" } as NnueMeta["format"];
            const validate = vi
                .fn<ValidateNnueHeader>()
                .mockReturnValueOnce(new Promise(() => {}))
                .mockResolvedValue({ isCompatible: true, format });
            const { result } = renderHook(
                () =>
                    usePresetManager({
                        manifestUrl: "https://example.com/manifest.json",
                        autoFetch: false,
                    }),
                {
                    wrapper: ({ children }: { children: ReactNode }) => (
                        <NnueProvider storage={storage} validateNnueHeader={validate}>
                            {children}
                        </NnueProvider>
                    ),
                },
            );
            const download = async () => {
                let meta: NnueMeta | undefined;
                await act(async () => {
                    void result.current.download("test-nnue").then((value) => {
                        meta = value;
                    });
                });
                await waitFor(() => expect(meta).toEqual(saved));
            };

            await download();
            await waitFor(() => expect(validate).toHaveBeenCalledTimes(1));
            expect(result.current.downloadingKey).toBeNull();

            await download();
            await waitFor(() =>
                expect(storage.updateMeta).toHaveBeenCalledWith(saved.id, { format }),
            );
            expect(validate).toHaveBeenLastCalledWith(expect.any(Uint8Array), saved.size);
        });

        it("重複ファイルがある場合は既存のメタを返す", async () => {
            const manifest = createTestManifest();
            const existingMeta = createTestMeta();
            const storage = createMockStorage({
                listByPresetKey: vi.fn().mockResolvedValue([existingMeta]),
            });

            mockFetch.mockResolvedValue({
                ok: true,
                json: () => Promise.resolve(manifest),
            });

            const onDownloadComplete = vi.fn();

            const { result } = renderHook(
                () =>
                    usePresetManager({
                        manifestUrl: "https://example.com/manifest.json",
                        autoFetch: false,
                        onDownloadComplete,
                    }),
                { wrapper: createWrapper(storage) },
            );

            let downloadResult: NnueMeta | undefined;
            await act(async () => {
                downloadResult = await result.current.download("test-nnue");
            });

            expect(downloadResult).toEqual(existingMeta);
            expect(onDownloadComplete).toHaveBeenCalledWith(existingMeta);
        });
    });

    describe("取り消し", () => {
        it("ダウンロードに失敗したら、失敗の種類だけを計測に送る", async () => {
            const manifest = createTestManifest();
            const storage = createMockStorage();
            mockFetch
                .mockResolvedValueOnce({ ok: true, json: () => Promise.resolve(manifest) })
                .mockRejectedValueOnce(new TypeError("Failed to fetch"));
            const track = vi.fn();
            const { result } = renderHook(
                () =>
                    usePresetManager({
                        manifestUrl: "https://example.com/manifest.json",
                        autoFetch: false,
                    }),
                {
                    wrapper: ({ children }: { children: ReactNode }) => (
                        <UsageTrackingProvider track={track}>
                            <NnueProvider storage={storage}>{children}</NnueProvider>
                        </UsageTrackingProvider>
                    ),
                },
            );

            await act(async () => {
                expect(await result.current.download("test-nnue")).toBeUndefined();
            });

            expect(result.current.failedKey).toBe("test-nnue");
            expect(track).toHaveBeenCalledWith("failure", { kind: "nnue_download" });
        });

        it("ダウンロード中に取り消すと、失敗を出さずに待ちを解く", async () => {
            const manifest = createTestManifest();
            const storage = createMockStorage();
            mockFetch
                .mockResolvedValueOnce({ ok: true, json: () => Promise.resolve(manifest) })
                .mockImplementationOnce(
                    (_url: string, init?: { signal?: AbortSignal }) =>
                        new Promise((_, reject) => {
                            init?.signal?.addEventListener("abort", () =>
                                reject(new DOMException("aborted", "AbortError")),
                            );
                        }),
                );

            const { result } = renderHook(
                () =>
                    usePresetManager({
                        manifestUrl: "https://example.com/manifest.json",
                        autoFetch: false,
                    }),
                { wrapper: createWrapper(storage) },
            );

            let pending: Promise<NnueMeta | undefined> | undefined;
            act(() => {
                pending = result.current.download("test-nnue");
            });
            await waitFor(() => expect(result.current.downloadingKey).toBe("test-nnue"));
            await waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(2));

            await act(async () => {
                result.current.cancelDownload();
                expect(await pending).toBeUndefined();
            });

            expect(result.current.downloadingKey).toBeNull();
            expect(result.current.error).toBeNull();
            expect(result.current.failedKey).toBeNull();
            expect(storage.save).not.toHaveBeenCalled();
        });

        it("保存済みかを確かめる間に取り消したら、保存済みのファイルでも返さない", async () => {
            const manifest = createTestManifest();
            const existingMeta = createTestMeta();
            let release: () => void = () => {};
            const gate = new Promise<void>((resolve) => {
                release = resolve;
            });
            const storage = createMockStorage({
                listByPresetKey: vi.fn(async () => {
                    await gate;
                    return [existingMeta];
                }),
            });
            mockFetch.mockResolvedValue({ ok: true, json: () => Promise.resolve(manifest) });

            const { result } = renderHook(
                () =>
                    usePresetManager({
                        manifestUrl: "https://example.com/manifest.json",
                        autoFetch: false,
                    }),
                { wrapper: createWrapper(storage) },
            );
            let pending: Promise<NnueMeta | undefined> = Promise.resolve(undefined);
            act(() => {
                pending = result.current.download("test-nnue");
            });
            await waitFor(() => expect(storage.listByPresetKey).toHaveBeenCalled());

            await act(async () => {
                result.current.cancelDownload();
                release();
                expect(await pending).toBeUndefined();
            });
            expect(result.current.error).toBeNull();
        });

        it("失敗したときは、どの AI の失敗かを failedKey で示す", async () => {
            const manifest = createTestManifest();
            const storage = createMockStorage();
            mockFetch
                .mockResolvedValueOnce({ ok: true, json: () => Promise.resolve(manifest) })
                .mockRejectedValueOnce(new Error("Network error"));

            const { result } = renderHook(
                () =>
                    usePresetManager({
                        manifestUrl: "https://example.com/manifest.json",
                        autoFetch: false,
                    }),
                { wrapper: createWrapper(storage) },
            );
            await act(async () => {
                await result.current.download("test-nnue");
            });

            expect(result.current.error?.code).toBe("NNUE_DOWNLOAD_FAILED");
            expect(result.current.failedKey).toBe("test-nnue");
            act(() => result.current.clearError());
            expect(result.current.failedKey).toBeNull();
        });
    });

    describe("画面をまたぐダウンロード", () => {
        const url = "https://example.com/manifest.json";
        /** 画面を外しても残る Provider の下で、管理の画面だけを付け外しする。 */
        function setup(storage: NnueStorage, body: ReadableStream<Uint8Array>) {
            mockFetch.mockImplementation(async (target: string) =>
                target === url
                    ? { ok: true, json: async () => createTestManifest() }
                    : { ok: true, headers: new Headers(), body },
            );
            const screenRef: { current: ReturnType<typeof usePresetManager> | null } = {
                current: null,
            };
            const tree = (shown: boolean) => (
                <NnueProvider storage={storage}>
                    {shown ? (
                        <Screen
                            onRender={(manager) => {
                                screenRef.current = manager;
                            }}
                        />
                    ) : null}
                </NnueProvider>
            );
            const view = render(tree(true));
            const current = () => {
                if (!screenRef.current) throw new Error("画面が無い");
                return screenRef.current;
            };
            return { current, show: (shown: boolean) => view.rerender(tree(shown)) };
        }

        it("画面を外して付け直しても進み具合が続き、二重には始められず、やめるが効く", async () => {
            const storage = createMockStorage();
            let push: (bytes: number) => void = () => {};
            const body = new ReadableStream<Uint8Array>({
                start(controller) {
                    push = (bytes) => controller.enqueue(new Uint8Array(bytes));
                },
            });
            const { current, show } = setup(storage, body);
            await waitFor(() => expect(current().hasLoadedPresets).toBe(true));

            let pending: Promise<NnueMeta | undefined> = Promise.resolve(undefined);
            act(() => {
                pending = current().download("test-nnue");
            });
            await waitFor(() =>
                expect(mockFetch).toHaveBeenCalledWith(
                    "https://example.com/test.nnue",
                    expect.anything(),
                ),
            );
            await act(async () => push(256));
            await waitFor(() => expect(current().downloadProgress?.loaded).toBe(256));

            show(false);
            show(true);
            await waitFor(() => expect(current().hasLoadedPresets).toBe(true));
            expect(current().downloadingKey).toBe("test-nnue");
            expect(current().downloadProgress?.loaded).toBe(256);

            await act(async () => {
                expect(await current().download("test-nnue")).toBeUndefined();
            });
            expect(current().error?.code).toBe("NNUE_DOWNLOAD_IN_PROGRESS");
            expect(current().downloadingKey).toBe("test-nnue");
            act(() => current().clearError());

            await act(async () => {
                current().cancelDownload();
                expect(await pending).toBeUndefined();
            });
            expect(current().downloadingKey).toBeNull();
            expect(current().error).toBeNull();
            expect(storage.save).not.toHaveBeenCalled();
        });

        it("画面を外している間に端末の一覧が増えたら、付け直した画面の状態も保存済みになる", async () => {
            const saved: NnueMeta[] = [];
            const storage = createMockStorage({ listMeta: vi.fn(async () => [...saved]) });
            const { current, show } = setup(storage, new ReadableStream());
            await waitFor(() => expect(current().presets[0]?.status).toBe("not-downloaded"));

            show(false);
            saved.push(createTestMeta());
            show(true);

            await waitFor(() => expect(current().presets[0]?.status).toBe("latest"));
        });
    });

    describe("clearError", () => {
        it("エラーをクリアできる", async () => {
            const storage = createMockStorage();

            mockFetch.mockRejectedValue(new Error("Network error"));

            const { result } = renderHook(
                () =>
                    usePresetManager({
                        manifestUrl: "https://example.com/manifest.json",
                        autoFetch: false,
                    }),
                { wrapper: createWrapper(storage) },
            );

            await act(async () => {
                await result.current.refresh();
            });

            expect(result.current.error).not.toBeNull();

            act(() => {
                result.current.clearError();
            });

            expect(result.current.error).toBeNull();
        });
    });
});

describe("getDownloadedMeta", () => {
    it("localMetas が空の場合は null を返す", () => {
        const result = getDownloadedMeta({
            config: {
                presetKey: "test",
                displayName: "Test",
                description: "Test",
                url: "https://example.com/test.nnue",
                size: 1024,
                sha256: "hash123",
                license: "MIT",
                releasedAt: "2024-01-01",
                recommendedFvScale: 16,
            },
            status: "not-downloaded",
            localMetas: [],
        });

        expect(result.meta).toBeNull();
        expect(result.isLatest).toBe(false);
    });

    it("最新のハッシュと一致するメタがある場合はそれを返す", () => {
        const latestMeta = createTestMeta({ contentHashSha256: "hash123", createdAt: 1000 });
        const oldMeta = createTestMeta({
            id: "old",
            contentHashSha256: "old-hash",
            createdAt: 2000,
        });

        const result = getDownloadedMeta({
            config: {
                presetKey: "test",
                displayName: "Test",
                description: "Test",
                url: "https://example.com/test.nnue",
                size: 1024,
                sha256: "hash123",
                license: "MIT",
                releasedAt: "2024-01-01",
                recommendedFvScale: 16,
            },
            status: "latest",
            localMetas: [oldMeta, latestMeta],
        });

        expect(result.meta).toEqual(latestMeta);
        expect(result.isLatest).toBe(true);
    });

    it("最新のハッシュと一致しない場合は最新の作成日時のものを返す", () => {
        const oldMeta = createTestMeta({
            id: "old",
            contentHashSha256: "old-hash",
            createdAt: 1000,
        });
        const newerMeta = createTestMeta({
            id: "newer",
            contentHashSha256: "newer-hash",
            createdAt: 2000,
        });

        const result = getDownloadedMeta({
            config: {
                presetKey: "test",
                displayName: "Test",
                description: "Test",
                url: "https://example.com/test.nnue",
                size: 1024,
                sha256: "different-hash", // どちらとも一致しない
                license: "MIT",
                releasedAt: "2024-01-01",
                recommendedFvScale: 16,
            },
            status: "update-available",
            localMetas: [oldMeta, newerMeta],
        });

        expect(result.meta).toEqual(newerMeta);
        expect(result.isLatest).toBe(false);
    });
});
