import {
    type NnueDownloadProgress,
    NnueError,
    type NnueMeta,
    type NnueStorage,
    PROGRESS_COEFFICIENTS_SIZE,
    type PresetConfig,
    type PresetManifest,
} from "@shogi/app-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    createPresetManager,
    downloadPreset,
    fetchPresetManifest,
    getAllPresetStatuses,
    getPresetStatus,
} from "./preset-manager";

// モック fetch（各テスト後に復元）
const mockFetch = vi.fn();
const fetchCarrier = globalThis as { fetch?: typeof fetch };
let originalFetch: typeof fetch | undefined;

// テスト用のプリセット設定
const createTestPreset = (overrides: Partial<PresetConfig> = {}): PresetConfig => ({
    presetKey: "test-nnue",
    displayName: "Test NNUE",
    description: "Test description",
    url: "https://example.com/test.nnue",
    size: 1024,
    sha256: "abc123def456abc123def456abc123def456abc123def456abc123def456abc1",
    license: "MIT",
    releasedAt: "2024-01-01",
    recommendedFvScale: 16,
    ...overrides,
});

// テスト用の manifest
const createTestManifest = (presets: PresetConfig[] = [createTestPreset()]): PresetManifest => ({
    version: 1,
    updatedAt: "2024-01-01T00:00:00Z",
    presets,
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

/** 保存した中身を覚えているストレージ */
function createMemoryStorage(initial: NnueMeta[]): NnueStorage {
    const metas = new Map(initial.map((meta) => [meta.id, meta]));
    return createMockStorage({
        save: async (id, _data, meta) => void metas.set(id, meta),
        delete: async (id) => void metas.delete(id),
        listMeta: async () => [...metas.values()],
        listByPresetKey: async (key) =>
            [...metas.values()].filter((meta) => meta.presetKey === key),
        updateMeta: async (id, partial) => {
            const meta = metas.get(id);
            if (!meta) throw new Error("not found");
            metas.set(id, { ...meta, ...partial });
        },
    });
}

// fetch モックのセットアップと復元
beforeEach(() => {
    originalFetch = fetchCarrier.fetch;
    fetchCarrier.fetch = mockFetch as typeof fetch;
});

afterEach(() => {
    if (originalFetch) {
        fetchCarrier.fetch = originalFetch;
    } else {
        delete fetchCarrier.fetch;
    }
});

// ReadableStream をモック
function createMockReadableStream(data: Uint8Array): ReadableStream<Uint8Array> {
    let sent = false;
    return new ReadableStream({
        pull(controller) {
            if (!sent) {
                controller.enqueue(data);
                sent = true;
            } else {
                controller.close();
            }
        },
    });
}

describe("fetchPresetManifest", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("manifest.json を正常に取得できる", async () => {
        const manifest = createTestManifest();
        mockFetch.mockResolvedValueOnce({
            ok: true,
            json: () => Promise.resolve(manifest),
        });

        const result = await fetchPresetManifest("https://example.com/manifest.json");

        expect(result).toEqual({
            ...manifest,
            presets: [{ ...manifest.presets[0], listedAt: manifest.updatedAt }],
        });
        expect(mockFetch).toHaveBeenCalledWith("https://example.com/manifest.json", {
            signal: expect.any(AbortSignal),
        });
    });

    it("HTTP エラーで NnueError をスローする", async () => {
        mockFetch.mockResolvedValueOnce({
            ok: false,
            status: 404,
        });

        await expect(fetchPresetManifest("https://example.com/manifest.json")).rejects.toThrow(
            NnueError,
        );
        await expect(
            fetchPresetManifest("https://example.com/manifest.json"),
        ).rejects.toMatchObject({
            code: "NNUE_DOWNLOAD_FAILED",
        });
    });

    it("ネットワークエラーで NnueError をスローする", async () => {
        mockFetch.mockRejectedValueOnce(new Error("Network error"));

        await expect(fetchPresetManifest("https://example.com/manifest.json")).rejects.toThrow(
            NnueError,
        );
    });
});

describe("downloadPreset", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("サイズ超過で NNUE_SIZE_EXCEEDED エラーをスローする", async () => {
        const preset = createTestPreset({ size: 500 * 1024 * 1024 }); // 500MB
        const storage = createMockStorage();

        await expect(downloadPreset(preset, storage)).rejects.toMatchObject({
            code: "NNUE_SIZE_EXCEEDED",
        });
    });

    it("ダウンロード失敗で NNUE_DOWNLOAD_FAILED エラーをスローする", async () => {
        const preset = createTestPreset();
        const storage = createMockStorage();

        mockFetch.mockResolvedValueOnce({
            ok: false,
            status: 500,
        });

        await expect(downloadPreset(preset, storage)).rejects.toMatchObject({
            code: "NNUE_DOWNLOAD_FAILED",
        });
    });

    it("Content-Length 不一致（Content-Encoding なし）で NNUE_SIZE_MISMATCH エラーをスローする", async () => {
        const preset = createTestPreset({ size: 1024 });
        const storage = createMockStorage();

        mockFetch.mockResolvedValueOnce({
            ok: true,
            headers: new Headers({
                "Content-Length": "2048", // 期待と異なるサイズ
            }),
            body: createMockReadableStream(new Uint8Array(1024)),
        });

        await expect(downloadPreset(preset, storage)).rejects.toMatchObject({
            code: "NNUE_SIZE_MISMATCH",
        });
    });

    it("Content-Encoding がある場合は Content-Length チェックをスキップする", async () => {
        const data = new Uint8Array(1024);
        const preset = createTestPreset({ size: 1024, sha256: "wrong-hash" });
        const storage = createMockStorage();

        mockFetch.mockResolvedValueOnce({
            ok: true,
            headers: new Headers({
                "Content-Length": "512", // 圧縮後のサイズ（実際とは異なる）
                "Content-Encoding": "gzip",
            }),
            body: createMockReadableStream(data),
        });

        // Content-Length チェックはスキップされるが、ハッシュ不一致でエラー
        await expect(downloadPreset(preset, storage)).rejects.toMatchObject({
            code: "NNUE_HASH_MISMATCH",
        });
    });

    it("ダウンロード後のサイズ不一致で NNUE_SIZE_MISMATCH エラーをスローする", async () => {
        const preset = createTestPreset({ size: 1024 });
        const storage = createMockStorage();

        // 実際には 512 バイトしかダウンロードされない
        mockFetch.mockResolvedValueOnce({
            ok: true,
            headers: new Headers(),
            body: createMockReadableStream(new Uint8Array(512)),
        });

        await expect(downloadPreset(preset, storage)).rejects.toMatchObject({
            code: "NNUE_SIZE_MISMATCH",
        });
    });

    it("ハッシュ不一致で NNUE_HASH_MISMATCH エラーをスローする", async () => {
        const data = new Uint8Array(1024);
        const preset = createTestPreset({ size: 1024, sha256: "wrong-hash" });
        const storage = createMockStorage();

        mockFetch.mockResolvedValueOnce({
            ok: true,
            headers: new Headers(),
            body: createMockReadableStream(data),
        });

        await expect(downloadPreset(preset, storage)).rejects.toMatchObject({
            code: "NNUE_HASH_MISMATCH",
        });
    });

    it("正常にダウンロードして保存できる", async () => {
        // 正しいハッシュを生成するためのデータ
        const data = new Uint8Array([1, 2, 3, 4]);
        // crypto.subtle.digest で計算したハッシュ
        const hashBuffer = await crypto.subtle.digest("SHA-256", data.buffer);
        const hashArray = Array.from(new Uint8Array(hashBuffer));
        const hash = hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");

        const preset = createTestPreset({ size: 4, sha256: hash });
        const storage = createMockStorage();

        mockFetch.mockResolvedValueOnce({
            ok: true,
            headers: new Headers(),
            body: createMockReadableStream(data),
        });

        const result = await downloadPreset(preset, storage);

        expect(result).toMatchObject({
            displayName: preset.displayName,
            size: 4,
            contentHashSha256: hash,
            source: "preset",
            presetKey: preset.presetKey,
        });
        expect(storage.save).toHaveBeenCalledTimes(1);
    });

    it("進捗ハンドラーが呼ばれる", async () => {
        const data = new Uint8Array([1, 2, 3, 4]);
        const hashBuffer = await crypto.subtle.digest("SHA-256", data.buffer);
        const hashArray = Array.from(new Uint8Array(hashBuffer));
        const hash = hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");

        const preset = createTestPreset({ size: 4, sha256: hash });
        const storage = createMockStorage();
        const progressHandler = vi.fn();

        mockFetch.mockResolvedValueOnce({
            ok: true,
            headers: new Headers(),
            body: createMockReadableStream(data),
        });

        await downloadPreset(preset, storage, progressHandler);

        // 進捗ハンドラーが呼ばれることを確認
        expect(progressHandler).toHaveBeenCalled();

        const calls = progressHandler.mock.calls as [NnueDownloadProgress][];

        // downloading フェーズが呼ばれる
        const downloadingCalls = calls.filter((call) => call[0].phase === "downloading");
        expect(downloadingCalls.length).toBeGreaterThanOrEqual(1);

        // validating フェーズが呼ばれる
        const validatingCalls = calls.filter((call) => call[0].phase === "validating");
        expect(validatingCalls.length).toBe(1);

        // saving フェーズが呼ばれる
        const savingCalls = calls.filter((call) => call[0].phase === "saving");
        expect(savingCalls.length).toBe(1);
    });
});

describe("getPresetStatus", () => {
    it("ローカルに存在しない場合は not-downloaded を返す", () => {
        const preset = createTestPreset();

        const result = getPresetStatus(preset, [createTestMeta({ presetKey: "another" })]);

        expect(result.status).toBe("not-downloaded");
        expect(result.localMetas).toEqual([]);
    });

    it("SHA-256 が一致する場合は latest を返す", () => {
        const preset = createTestPreset();
        const meta = createTestMeta({ contentHashSha256: preset.sha256 });

        const result = getPresetStatus(preset, [meta]);

        expect(result.status).toBe("latest");
        expect(result.localMetas).toEqual([meta]);
    });

    it("SHA-256 が異なる場合は update-available を返す", () => {
        const preset = createTestPreset();
        const meta = createTestMeta({ contentHashSha256: "different-hash" });

        const result = getPresetStatus(preset, [meta]);

        expect(result.status).toBe("update-available");
        expect(result.localMetas).toEqual([meta]);
    });
});

describe("getAllPresetStatuses", () => {
    it("全プリセットの状態を取得できる", () => {
        const preset1 = createTestPreset({ presetKey: "preset1" });
        const preset2 = createTestPreset({ presetKey: "preset2", sha256: "different-hash" });
        const manifest = createTestManifest([preset1, preset2]);

        const meta1 = createTestMeta({ presetKey: "preset1", contentHashSha256: preset1.sha256 });

        const results = getAllPresetStatuses(manifest, [meta1]);

        expect(results).toHaveLength(2);
        expect(results[0].config.presetKey).toBe("preset1");
        expect(results[0].status).toBe("latest");
        expect(results[1].config.presetKey).toBe("preset2");
        expect(results[1].status).toBe("not-downloaded");
    });
});

describe("createPresetManager", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("manifest をキャッシュする", async () => {
        const manifest = createTestManifest();
        const storage = createMockStorage();

        mockFetch.mockResolvedValue({
            ok: true,
            json: () => Promise.resolve(manifest),
        });

        const manager = createPresetManager({
            manifestUrl: "https://example.com/manifest.json",
            storage,
        });

        // 1回目
        await manager.getManifest();
        expect(mockFetch).toHaveBeenCalledTimes(1);

        // 2回目（キャッシュから）
        await manager.getManifest();
        expect(mockFetch).toHaveBeenCalledTimes(1);

        // 強制リフレッシュ
        await manager.getManifest(true);
        expect(mockFetch).toHaveBeenCalledTimes(2);
    });

    it("clearCache で manifest キャッシュをクリアできる", async () => {
        const manifest = createTestManifest();
        const storage = createMockStorage();

        mockFetch.mockResolvedValue({
            ok: true,
            json: () => Promise.resolve(manifest),
        });

        const manager = createPresetManager({
            manifestUrl: "https://example.com/manifest.json",
            storage,
        });

        await manager.getManifest();
        expect(mockFetch).toHaveBeenCalledTimes(1);

        manager.clearCache();

        await manager.getManifest();
        expect(mockFetch).toHaveBeenCalledTimes(2);
    });

    it("同じ中身でも、利用者が足したファイルは保存済みの配布 AI とみなさない", async () => {
        const preset = createTestPreset();
        const metas = [
            createTestMeta({ id: "mine", source: "user-uploaded", presetKey: undefined }),
            createTestMeta({ id: "other", presetKey: "other-nnue" }),
        ];
        const storage = createMemoryStorage(metas);
        mockFetch.mockResolvedValue({
            ok: true,
            json: () => Promise.resolve(createTestManifest([preset])),
        });
        const manager = createPresetManager({
            manifestUrl: "https://example.com/manifest.json",
            storage,
        });

        expect(await manager.findSaved(preset.presetKey)).toBeNull();
        expect(getPresetStatus(preset, metas).status).toBe("not-downloaded");
        const saved = createTestMeta({ id: "preset" });
        await storage.save(saved.id, new Uint8Array(), saved);
        expect(await manager.findSaved(preset.presetKey)).toEqual(saved);
    });

    it("存在しないプリセットの download で NNUE_NOT_FOUND エラーをスローする", async () => {
        const manifest = createTestManifest([]);
        const storage = createMockStorage();

        mockFetch.mockResolvedValue({
            ok: true,
            json: () => Promise.resolve(manifest),
        });

        const manager = createPresetManager({
            manifestUrl: "https://example.com/manifest.json",
            storage,
        });

        await expect(manager.download("non-existent")).rejects.toMatchObject({
            code: "NNUE_NOT_FOUND",
        });
    });
});

describe("複数のタブでの保存", () => {
    const data = new Uint8Array([1, 2, 3, 4]);

    async function setup() {
        mockFetch.mockReset();
        const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
        const sha256 = [...digest].map((b) => b.toString(16).padStart(2, "0")).join("");
        mockFetch.mockImplementation(async () => ({
            ok: true,
            headers: new Headers(),
            body: createMockReadableStream(data),
        }));
        const old = createTestMeta({
            id: "old",
            contentHashSha256: "old",
            releasedAt: "2023-12-01",
        });
        const mine = createTestMeta({
            id: "mine",
            source: "user-uploaded",
            presetKey: undefined,
            contentHashSha256: sha256,
        });
        return {
            preset: createTestPreset({ size: data.length, sha256 }),
            storage: createMemoryStorage([old, mine]),
        };
    }
    const idsOf = async (storage: NnueStorage) => (await storage.listMeta()).map(({ id }) => id);

    afterEach(() => vi.unstubAllGlobals());

    it("Web Locks が無くても、同時に保存した 2 つのタブが互いの新しいファイルを消さない", async () => {
        vi.stubGlobal("navigator", {});
        const { preset, storage } = await setup();
        // 2 つのタブに同じ時点の一覧を見せる。
        const { listByPresetKey } = storage;
        let listing = 0;
        let release: () => void = () => {};
        const bothListing = new Promise<void>((resolve) => {
            release = resolve;
        });
        storage.listByPresetKey = async (key) => {
            if (++listing === 2) release();
            await bothListing;
            return listByPresetKey(key);
        };

        const [first, second] = await Promise.all([
            downloadPreset(preset, storage),
            downloadPreset(preset, storage),
        ]);

        expect(new Set(await idsOf(storage))).toEqual(new Set(["mine", first.id, second.id]));
    });

    it("Web Locks があれば 1 つずつ保存し、後のタブは先に保存されたものを使う", async () => {
        const names: string[] = [];
        const last = new Map<string, Promise<unknown>>();
        vi.stubGlobal("navigator", {
            locks: {
                request: (
                    name: string,
                    _options: unknown,
                    work: (lock: unknown) => Promise<unknown>,
                ) => {
                    names.push(name);
                    const turn = (last.get(name) ?? Promise.resolve()).then(() => work({ name }));
                    last.set(name, turn);
                    return turn;
                },
            },
        });
        const { preset, storage } = await setup();

        const [first, second] = await Promise.all([
            downloadPreset(preset, storage),
            downloadPreset(preset, storage),
        ]);

        expect(second).toEqual(first);
        expect(await idsOf(storage)).toEqual(["mine", first.id]);
        expect(names.filter((name) => name === "shogi-nnue-preset:test-nnue")).toHaveLength(2);
    });

    it("ほかのタブの保存を待つ間に取り消すと、保存せずに終わる", async () => {
        const request = vi.fn(
            (_name: string, { signal }: { signal: AbortSignal }) =>
                new Promise((_, reject) => {
                    signal.addEventListener("abort", () => reject(signal.reason));
                }),
        );
        vi.stubGlobal("navigator", { locks: { request } });
        const { preset, storage } = await setup();
        const controller = new AbortController();
        const phases: string[] = [];
        const pending = downloadPreset(preset, storage, ({ phase }) => phases.push(phase), {
            signal: controller.signal,
        });
        await vi.waitFor(() => expect(request).toHaveBeenCalledOnce());
        expect(request.mock.calls[0][1].signal.aborted).toBe(false);
        controller.abort();

        await expect(pending).rejects.toMatchObject({ name: "AbortError" });
        expect(request).toHaveBeenCalledOnce();
        expect(phases).not.toContain("saving");
        expect(await idsOf(storage)).toEqual(["old", "mine"]);
    });
});

describe("配布 AI の版の整理", () => {
    const data = new Uint8Array([1, 2, 3, 4]);
    const january = "2026-01-01T00:00:00Z";
    const february = "2026-02-01T00:00:00Z";
    let sha256 = "";
    /** 使っている評価関数の ID（ほかのロックはそのまま渡す） */
    const inUse = new Set<string>();

    beforeEach(async () => {
        inUse.clear();
        vi.stubGlobal("navigator", {
            locks: {
                request: (
                    name: string,
                    options: { ifAvailable?: boolean },
                    work: (lock: unknown) => Promise<unknown>,
                ) => {
                    const used = [...inUse].some((id) => name === `shogi-nnue-in-use:${id}`);
                    return work(options.ifAvailable && used ? null : { name });
                },
            },
        });
        const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
        sha256 = [...digest].map((b) => b.toString(16).padStart(2, "0")).join("");
        mockFetch.mockReset();
        mockFetch.mockImplementation(async () => ({
            ok: true,
            headers: new Headers(),
            body: createMockReadableStream(data),
        }));
    });
    afterEach(() => vi.unstubAllGlobals());

    const idsOf = async (storage: NnueStorage) => (await storage.listMeta()).map(({ id }) => id);
    const createPreset = (overrides: Partial<PresetConfig> = {}) =>
        createTestPreset({ size: data.length, sha256, listedAt: january, ...overrides });
    /** 配布中のものと違う版 */
    const createVersion = (overrides: Partial<NnueMeta>) =>
        createTestMeta({
            id: "saved",
            contentHashSha256: "other",
            releasedAt: "2024-01-01",
            fvScale: 16,
            ...overrides,
        });
    /** 配布一覧が 1 つの版だけの manager */
    const createManager = (preset: PresetConfig, storage: NnueStorage) => {
        const { listedAt = january, ...config } = preset;
        mockFetch.mockImplementation(async (url: string) =>
            url === "https://example.com/manifest.json"
                ? {
                      ok: true,
                      json: async () => ({ version: 1, updatedAt: listedAt, presets: [config] }),
                  }
                : { ok: true, headers: new Headers(), body: createMockReadableStream(data) },
        );
        return createPresetManager({ manifestUrl: "https://example.com/manifest.json", storage });
    };

    it("古い一覧のタブで更新しても、新しい版を消さず、古い版を足さない", async () => {
        const newer = createVersion({ id: "newer", listedAt: february });
        const storage = createMemoryStorage([newer]);

        expect(await downloadPreset(createPreset(), storage)).toEqual(newer);
        expect(await idsOf(storage)).toEqual(["newer"]);
        expect(getPresetStatus(createPreset(), [newer]).status).toBe("latest");
        expect(await createManager(createPreset(), storage).findSaved("test-nnue")).toEqual(newer);
    });

    it("端末の版が新しくても、そのままでは使えないなら、配布中の版も保存する", async () => {
        const broken = createVersion({ id: "broken", listedAt: february, fvScale: undefined });
        const storage = createMemoryStorage([broken]);

        const meta = await downloadPreset(createPreset(), storage);

        expect(meta).toMatchObject({ contentHashSha256: sha256, listedAt: january });
        expect(await idsOf(storage)).toEqual(["broken", meta.id]);
    });

    it.each([
        ["載っていた一覧が古い版", { listedAt: "2025-12-01T00:00:00Z" }, true],
        ["リリース日が古い版", { releasedAt: "2023-12-01" }, true],
        ["リリース日が同じで、載っていた一覧が分からない版", {}, true],
        ["載っていた一覧もリリース日も分からない版", { releasedAt: undefined }, true],
        ["載っていた一覧の日時もリリース日も同じ版", { listedAt: january }, false],
    ])("%s を、保存の後で消すか: %j → %s", async (_name, version, removed) => {
        const storage = createMemoryStorage([createVersion(version)]);
        const meta = await downloadPreset(createPreset(), storage);
        expect(await idsOf(storage)).toEqual(removed ? [meta.id] : ["saved", meta.id]);
    });

    it("係数が読めなくなった同じ版は、保存し直したら消す", async () => {
        const layerStacks = { bucketMode: "progresskpabs", progressBuckets: 9 } as const;
        const storage = createMemoryStorage([
            createVersion({ contentHashSha256: sha256, layerStacks }),
        ]);
        const preset = createPreset({
            layerStacks: {
                ...layerStacks,
                progressCoeffBase64: btoa("\0".repeat(PROGRESS_COEFFICIENTS_SIZE)),
            },
        });
        const meta = await downloadPreset(preset, storage);
        expect(await idsOf(storage)).toEqual([meta.id]);
    });

    it("古い版を消せなくても、保存した AI のダウンロードは成功にする", async () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        const storage = createMemoryStorage([createVersion({ releasedAt: "2023-12-01" })]);
        storage.delete = () => Promise.reject(new Error("busy"));

        const meta = await downloadPreset(createPreset(), storage);

        expect(await idsOf(storage)).toEqual(["saved", meta.id]);
        warn.mockRestore();
    });

    it("エンジンが使っている古い版は残し、使い終わった後の整理で消す", async () => {
        const storage = createMemoryStorage([createVersion({ releasedAt: "2023-12-01" })]);
        inUse.add("saved");
        const manager = createManager(createPreset(), storage);
        const meta = await manager.download("test-nnue");
        await manager.tidy();
        expect(await idsOf(storage)).toEqual(["saved", meta.id]);

        inUse.clear();
        expect(await manager.tidy()).toBe(true);
        expect(await idsOf(storage)).toEqual([meta.id]);
        expect(await manager.tidy()).toBe(false);
    });

    it("リリース日を変えずに差し替えた配布で、日時の無い古い版が残っていれば、整理で消す", async () => {
        const storage = createMemoryStorage([
            createVersion({ id: "old" }),
            createVersion({ id: "current", contentHashSha256: sha256, listedAt: january }),
        ]);
        expect(await createManager(createPreset({ listedAt: february }), storage).tidy()).toBe(
            true,
        );
        expect(await idsOf(storage)).toEqual(["current"]);
    });

    it("整理では、配布中の版が端末に無ければ何も消さず、新しい版や新旧の分からない版も消さない", async () => {
        const old = createVersion({ id: "old", releasedAt: "2023-12-01" });
        const alone = createMemoryStorage([old]);
        expect(await createManager(createPreset(), alone).tidy()).toBe(false);
        expect(await idsOf(alone)).toEqual(["old"]);

        const storage = createMemoryStorage([
            createVersion({ id: "listed", contentHashSha256: sha256, listedAt: january }),
            createVersion({ id: "newer", listedAt: february }),
            createVersion({ id: "unknown", listedAt: january }),
        ]);
        expect(await createManager(createPreset(), storage).tidy()).toBe(false);
        expect(await idsOf(storage)).toEqual(["listed", "newer", "unknown"]);
    });

    it("整理で、配布中と同じ版に今の一覧の日時を付け、古い一覧の日時には戻さない", async () => {
        const storage = createMemoryStorage([createVersion({ contentHashSha256: sha256 })]);
        const listedAt = async () => (await storage.listMeta())[0].listedAt;

        await createManager(createPreset({ listedAt: february }), storage).tidy();
        expect(await listedAt()).toBe(february);
        await createManager(createPreset({ listedAt: january }), storage).tidy();
        expect(await listedAt()).toBe(february);
    });
});

describe("LayerStacks preset coefficients", () => {
    it.each([
        { corrupt: false, bucketMode: "progresskpabs" as const, progressBuckets: 9 },
        { corrupt: true, bucketMode: "progresskpabs" as const, progressBuckets: 9 },
        { corrupt: false, bucketMode: "progresskpabsq16" as const, progressBuckets: 8 },
        { corrupt: true, bucketMode: "progresskpabsq16" as const, progressBuckets: 8 },
    ])(
        "validates companion for $bucketMode (corrupt=$corrupt)",
        async ({ corrupt, bucketMode, progressBuckets }) => {
            mockFetch.mockReset();
            const data = new Uint8Array(16);
            const coefficients = new Uint8Array(PROGRESS_COEFFICIENTS_SIZE);
            const hash = async (bytes: Uint8Array<ArrayBuffer>) =>
                Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)))
                    .map((b) => b.toString(16).padStart(2, "0"))
                    .join("");
            const preset = createTestPreset({
                size: data.length,
                sha256: await hash(data),
                layerStacks: { bucketMode, progressBuckets },
                progressCoefficients: {
                    url: "https://example.com/progress.bin",
                    size: coefficients.length,
                    sha256: corrupt ? "bad" : await hash(coefficients),
                },
            });
            mockFetch.mockResolvedValueOnce({
                ok: true,
                headers: new Headers(),
                body: createMockReadableStream(data),
            });
            mockFetch.mockResolvedValueOnce({
                ok: true,
                body: createMockReadableStream(coefficients),
            });
            const storage = createMockStorage();
            if (corrupt) {
                await expect(downloadPreset(preset, storage)).rejects.toMatchObject({
                    code: "NNUE_HASH_MISMATCH",
                });
                expect(storage.save).not.toHaveBeenCalled();
                expect(storage.delete).not.toHaveBeenCalled();
            } else {
                const meta = await downloadPreset(preset, storage);
                expect(meta.layerStacks?.progressBuckets).toBe(progressBuckets);
                expect(meta.layerStacks?.bucketMode).toBe(bucketMode);
                expect(atob(meta.layerStacks?.progressCoeffBase64 ?? "").length).toBe(
                    coefficients.length,
                );
            }
        },
    );
});

describe("LayerStacks preset updates", () => {
    it("detects routing and companion-only changes with an unchanged NNUE hash", () => {
        const meta = createTestMeta({
            layerStacks: {
                bucketMode: "progresskpabs",
                progressBuckets: 9,
                progressCoeffBase64: "coefficients",
            },
            progressCoefficientsSha256: "old",
        });
        const preset = createTestPreset({
            layerStacks: { bucketMode: "progresskpabs", progressBuckets: 9 },
            progressCoefficients: {
                url: "https://example.com/coeff",
                size: PROGRESS_COEFFICIENTS_SIZE,
                sha256: "new",
            },
        });
        expect(getPresetStatus(preset, [meta]).status).toBe("update-available");
        if (preset.progressCoefficients) preset.progressCoefficients.sha256 = "old";
        expect(getPresetStatus(preset, [meta]).status).toBe("latest");
        preset.layerStacks = { bucketMode: "kingrank9" };
        expect(getPresetStatus(preset, [meta]).status).toBe("update-available");
    });
});

/** 応答（またはデータ）が届かないまま止まる fetch。signal で中断されたら AbortError で終わる。 */
function hangingFetch(_url: string, init?: { signal?: AbortSignal }): Promise<never> {
    return new Promise((_, reject) => {
        init?.signal?.addEventListener("abort", () =>
            reject(new DOMException("aborted", "AbortError")),
        );
    });
}

/** 先頭の数バイトだけ返して、続きが届かない本体。 */
function stallingBody(first: Uint8Array): ReadableStream<Uint8Array> {
    let sent = false;
    return new ReadableStream({
        pull(controller) {
            if (sent) return new Promise(() => {});
            controller.enqueue(first);
            sent = true;
        },
    });
}

describe("通信が止まったとき・取り消したとき", () => {
    beforeEach(() => {
        mockFetch.mockReset();
        vi.useFakeTimers();
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it("manifest の応答が期限までに来なければ NNUE_DOWNLOAD_STALLED で終わる", async () => {
        mockFetch.mockImplementationOnce(hangingFetch);
        const result = expect(
            fetchPresetManifest("https://example.com/manifest.json", 1000),
        ).rejects.toMatchObject({ code: "NNUE_DOWNLOAD_STALLED" });
        await vi.advanceTimersByTimeAsync(1000);
        await result;
    });

    it("本体の応答が来なければ、データの届かない時間で打ち切る", async () => {
        mockFetch.mockImplementationOnce(hangingFetch);
        const storage = createMockStorage();
        const result = expect(
            downloadPreset(createTestPreset(), storage, undefined, { stallMs: 1000 }),
        ).rejects.toMatchObject({ code: "NNUE_DOWNLOAD_STALLED" });
        await vi.advanceTimersByTimeAsync(1000);
        await result;
        expect(storage.save).not.toHaveBeenCalled();
    });

    it("途中でデータが届かなくなったら打ち切り、何も保存しない", async () => {
        mockFetch.mockResolvedValueOnce({
            ok: true,
            headers: new Headers(),
            body: stallingBody(new Uint8Array(8)),
        });
        const storage = createMockStorage();
        const result = expect(
            downloadPreset(createTestPreset(), storage, undefined, { stallMs: 1000 }),
        ).rejects.toMatchObject({ code: "NNUE_DOWNLOAD_STALLED" });
        await vi.advanceTimersByTimeAsync(999);
        await vi.advanceTimersByTimeAsync(1);
        await result;
        expect(storage.save).not.toHaveBeenCalled();
    });

    it("データが届いている間は、合計の時間が長くても打ち切らない", async () => {
        vi.useRealTimers();
        const data = new Uint8Array([1, 2, 3, 4]);
        const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", data)))
            .map((b) => b.toString(16).padStart(2, "0"))
            .join("");
        let index = 0;
        mockFetch.mockResolvedValueOnce({
            ok: true,
            headers: new Headers(),
            body: new ReadableStream<Uint8Array>({
                async pull(controller) {
                    if (index >= data.length) return controller.close();
                    await new Promise((resolve) => setTimeout(resolve, 30));
                    controller.enqueue(data.subarray(index, index + 1));
                    index += 1;
                },
            }),
        });
        const storage = createMockStorage();
        const meta = await downloadPreset(
            createTestPreset({ size: 4, sha256: hash }),
            storage,
            undefined,
            { stallMs: 50 },
        );
        expect(meta.size).toBe(4);
        expect(storage.save).toHaveBeenCalledTimes(1);
    });

    it("進行度係数のデータが届かなくなっても打ち切る", async () => {
        // 本体のハッシュ計算は時計で進まないので、実時間で待つ。
        vi.useRealTimers();
        const data = new Uint8Array(16);
        const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", data)))
            .map((b) => b.toString(16).padStart(2, "0"))
            .join("");
        mockFetch.mockResolvedValueOnce({
            ok: true,
            headers: new Headers(),
            body: createMockReadableStream(data),
        });
        mockFetch.mockResolvedValueOnce({ ok: true, body: stallingBody(new Uint8Array(8)) });
        const storage = createMockStorage();
        const preset = createTestPreset({
            size: data.length,
            sha256: hash,
            layerStacks: { bucketMode: "progresskpabsq16", progressBuckets: 8 },
            progressCoefficients: {
                url: "https://example.com/progress.bin",
                size: PROGRESS_COEFFICIENTS_SIZE,
                sha256: "unused",
            },
        });
        await expect(
            downloadPreset(preset, storage, undefined, { stallMs: 50 }),
        ).rejects.toMatchObject({ code: "NNUE_DOWNLOAD_STALLED" });
        expect(storage.save).not.toHaveBeenCalled();
    });

    it("取り消すと AbortError で終わり、何も保存しない", async () => {
        mockFetch.mockResolvedValueOnce({
            ok: true,
            headers: new Headers(),
            body: stallingBody(new Uint8Array(8)),
        });
        const storage = createMockStorage();
        const controller = new AbortController();
        const result = downloadPreset(createTestPreset(), storage, undefined, {
            signal: controller.signal,
            stallMs: 1000,
        });
        const settled = expect(result).rejects.toMatchObject({ name: "AbortError" });
        await vi.advanceTimersByTimeAsync(10);
        controller.abort();
        await settled;
        expect(storage.save).not.toHaveBeenCalled();
    });
});
