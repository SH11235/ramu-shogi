import { findNnueMetaProblem, type NnueMeta, type NnueStorage } from "@shogi/app-core";
import { t } from "@shogi/i18n";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getNnueErrorMessage } from "../components/nnue/nnueErrorMessage";
import { NnueProvider, type ValidateNnueHeader } from "../providers/NnueContext";
import { useNnueStorage } from "./useNnueStorage";

// Web 用モックストレージ（supportsFileImport=true, supportsLoad=true）
const createWebMockStorage = (): NnueStorage => ({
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
});

// Desktop 用モックストレージ（supportsPathImport=true, supportsLoad=false）
const createDesktopMockStorage = (): NnueStorage => ({
    capabilities: {
        supportsFileImport: false,
        supportsPathImport: true,
        supportsLoad: false,
    },
    save: vi.fn().mockResolvedValue(undefined),
    // load/loadStream は存在しない
    delete: vi.fn().mockResolvedValue(undefined),
    listMeta: vi.fn().mockResolvedValue([]),
    getMeta: vi.fn().mockResolvedValue(null),
    updateMeta: vi.fn().mockResolvedValue(undefined),
    getUsage: vi.fn().mockResolvedValue({ used: 0 }),
    listByContentHash: vi.fn().mockResolvedValue([]),
    listByPresetKey: vi.fn().mockResolvedValue([]),
    importFromPath: vi.fn().mockResolvedValue({
        id: "test-id",
        displayName: "Test",
        originalFileName: "test.nnue",
        size: 1024,
        contentHashSha256: "abc",
        source: "user-uploaded",
        createdAt: Date.now(),
        verified: false,
    }),
});

const createWrapper =
    (storage: NnueStorage, validateNnueHeader?: ValidateNnueHeader) =>
    ({ children }: { children: ReactNode }) => (
        <NnueProvider storage={storage} validateNnueHeader={validateNnueHeader}>
            {children}
        </NnueProvider>
    );

/** 前の処理が終わるまで次を始めないロック */
function stubLocks() {
    let last: Promise<unknown> = Promise.resolve();
    vi.stubGlobal("navigator", {
        locks: {
            request: (_name: string, _options: unknown, work: () => Promise<unknown>) => {
                last = last.then(work);
                return last;
            },
        },
    });
}

afterEach(() => vi.unstubAllGlobals());

describe("useNnueStorage", () => {
    describe("Web storage (supportsFileImport=true, supportsLoad=true)", () => {
        it("capabilities が正しく返される", () => {
            const storage = createWebMockStorage();
            const { result } = renderHook(() => useNnueStorage(), {
                wrapper: createWrapper(storage),
            });

            expect(result.current.capabilities).toEqual({
                supportsFileImport: true,
                supportsPathImport: false,
                supportsLoad: true,
            });
            expect(typeof result.current.importFromBlob).toBe("function");
        });
        it("保存確定後の一覧失敗で再追加せず、同じデータは既存の ID を使う", async () => {
            const storage = createWebMockStorage();
            let stored: NnueMeta | undefined;
            const save = vi
                .fn(async (_id: string, _bytes: Blob | Uint8Array, meta: NnueMeta) => {
                    stored = meta;
                })
                .mockRejectedValueOnce(new Error("before commit"));
            storage.save = save;
            storage.listByContentHash = vi.fn(async (hash: string) =>
                stored && stored.contentHashSha256 === hash ? [stored] : [],
            );
            const { result } = renderHook(() => useNnueStorage(), {
                wrapper: createWrapper(storage),
            });
            await waitFor(() => expect(result.current.isLoading).toBe(false));
            const file = new File([new Uint8Array([1])], "retry-placeholder.bin");
            await act(async () => {
                await expect(result.current.importFromFile(file, 24, "retry")).rejects.toThrow();
            });
            expect(stored).toBeUndefined();

            vi.mocked(storage.listMeta).mockRejectedValueOnce(new Error("list after commit"));
            await act(async () => {
                const meta = await result.current.importFromFile(file, 24, "retry");
                expect(meta).toBe(stored);
            });
            expect(result.current.error?.code).toBe("NNUE_STORAGE_FAILED");

            await act(async () => {
                const reused = await result.current.importFromFile(file, 24, "retry");
                expect(reused.id).toBe(stored?.id);
            });
            expect(save).toHaveBeenCalledTimes(2);
            const hashes = vi.mocked(storage.listByContentHash).mock.calls.map(([hash]) => hash);
            expect(hashes).toHaveLength(3);
            expect(new Set(hashes).size).toBe(1);
        });

        it("同じ中身のファイルを追加しても、設定を変えずに既にある印を付ける", async () => {
            const storage = createWebMockStorage();
            const saved: NnueMeta[] = [];
            storage.save = vi.fn(async (_id: string, _bytes: Blob | Uint8Array, meta: NnueMeta) => {
                saved.push(meta);
            });
            storage.listByContentHash = vi.fn(async (hash: string) =>
                saved.filter((meta) => meta.contentHashSha256 === hash),
            );
            const { result } = renderHook(() => useNnueStorage(), {
                wrapper: createWrapper(storage),
            });
            const file = new File([new Uint8Array([1, 2, 3])], "net.bin");
            await act(async () => {
                const first = await result.current.importFromFile(file, 30, "最初の名前");
                expect(first.alreadyExists).toBeUndefined();
                const second = await result.current.importFromFile(file, 24, "別の名前", {
                    bucketMode: "kingrank9",
                });
                expect(second).toEqual({ ...first, alreadyExists: true });
            });
            expect(storage.save).toHaveBeenCalledOnce();
            expect(storage.updateMeta).not.toHaveBeenCalled();
        });

        it("2 つのタブで同じファイルを同時に追加しても、AI は 1 つだけ増える", async () => {
            stubLocks();
            const storage = createWebMockStorage();
            const saved: NnueMeta[] = [];
            storage.save = vi.fn(async (_id: string, _bytes: Blob | Uint8Array, meta: NnueMeta) => {
                await new Promise((resolve) => setTimeout(resolve));
                saved.push(meta);
            });
            storage.listByContentHash = vi.fn(async () => [...saved]);
            storage.listMeta = vi.fn(async () => [...saved]);
            const open = () =>
                renderHook(() => useNnueStorage(), { wrapper: createWrapper(storage) }).result;
            const tabs = [open(), open()];
            await act(async () => {
                await Promise.all(
                    tabs.map((tab) => tab.current.importFromFile(new File(["x"], "net.bin"), 24)),
                );
            });
            expect(saved).toHaveLength(1);
            for (const tab of tabs) expect(tab.current.nnueList).toEqual(saved);
        });

        it("1 つのタブで形式の確認が終わらなくても、ほかのタブの追加は終わる", async () => {
            stubLocks();
            const storage = createWebMockStorage();
            const validate = vi.fn(() => new Promise<never>(() => {}));
            const stuck = renderHook(() => useNnueStorage(), {
                wrapper: createWrapper(storage, validate),
            }).result;
            const other = renderHook(() => useNnueStorage(), {
                wrapper: createWrapper(storage),
            }).result;
            await act(async () => {
                void stuck.current.importFromBlob(new Blob(["x"]), "stuck.bin", 24);
                await vi.waitFor(() => expect(validate).toHaveBeenCalledOnce());
            });
            await act(async () => {
                void other.current.importFromFile(new File(["y"], "net.bin"), 24);
                await vi.waitFor(() => expect(storage.save).toHaveBeenCalledOnce());
            });
            expect(stuck.current.isLoading).toBe(true);
            expect(other.current.isLoading).toBe(false);
        });

        it("途中で削除に失敗したら、端末に残っているものを取り直して見せる", async () => {
            const storage = createWebMockStorage();
            let list = [{ id: "net", createdAt: 0 } as NnueMeta];
            storage.listMeta = vi.fn(async () => [...list]);
            storage.delete = vi.fn(async () => {
                list = [];
                throw new Error("locked");
            });
            const { result } = renderHook(() => useNnueStorage(), {
                wrapper: createWrapper(storage),
            });
            await waitFor(() => expect(result.current.nnueList).toHaveLength(1));
            await act(async () => {
                await expect(result.current.deleteNnue("net")).rejects.toMatchObject({
                    code: "NNUE_DELETE_FAILED",
                });
            });
            expect(result.current.nnueList).toEqual([]);
            expect(result.current.error?.code).toBe("NNUE_DELETE_FAILED");
        });

        it("同じ中身の配布 AI と利用者のファイルがあれば、設定を変えられる利用者のファイルを返す", async () => {
            const storage = createWebMockStorage();
            const saved = (id: string, source: NnueMeta["source"]) => ({ id, source }) as NnueMeta;
            storage.listByContentHash = vi.fn(async () => [
                saved("coco", "preset"),
                saved("mine", "user-uploaded"),
            ]);
            const { result } = renderHook(() => useNnueStorage(), {
                wrapper: createWrapper(storage),
            });
            await act(async () => {
                const meta = await result.current.importFromFile(new File(["x"], "net.bin"), 24);
                expect(meta).toMatchObject({ id: "mine", alreadyExists: true });
            });
        });
    });

    it("設定は 1 度にまとめて保存し、失敗したら理由を付けて投げる", async () => {
        const storage = createWebMockStorage();
        const { result } = renderHook(() => useNnueStorage(), { wrapper: createWrapper(storage) });
        const settings = { displayName: "名前", fvScale: 24, layerStacks: undefined };
        await act(async () => result.current.updateSettings("net", settings));
        expect(vi.mocked(storage.updateMeta).mock.calls).toEqual([["net", settings]]);

        vi.mocked(storage.updateMeta).mockClear();
        await act(async () => result.current.updateSettings("net", { displayName: "別の名前" }));
        await act(async () => result.current.updateSettings("net", {}));
        expect(vi.mocked(storage.updateMeta).mock.calls).toEqual([
            ["net", { displayName: "別の名前" }],
        ]);

        vi.mocked(storage.updateMeta).mockRejectedValueOnce(new Error("disk full"));
        await act(async () => {
            await expect(result.current.updateSettings("net", settings)).rejects.toMatchObject({
                code: "NNUE_STORAGE_FAILED",
            });
        });
        expect(result.current.error?.code).toBe("NNUE_STORAGE_FAILED");
    });

    describe("Desktop storage (supportsPathImport=true, supportsLoad=false)", () => {
        it("取り込んだ後に設定を保存できなければ、設定の無い AI を残さない", async () => {
            const storage = createDesktopMockStorage();
            storage.updateMeta = vi.fn().mockRejectedValue(new Error("disk full"));
            const { result } = renderHook(() => useNnueStorage(), {
                wrapper: createWrapper(storage),
            });
            await act(async () => {
                await expect(
                    result.current.importFromPath("/models/nn.bin", 28),
                ).rejects.toMatchObject({ code: "NNUE_STORAGE_FAILED" });
            });
            expect(storage.delete).toHaveBeenCalledWith("test-id");
        });

        it("非対応の DenseConcat をパスから追加すると互換性エラーを表示する", async () => {
            const storage = createDesktopMockStorage();
            storage.importFromPath = vi.fn().mockRejectedValue("NNUE_INCOMPATIBLE");
            const { result } = renderHook(() => useNnueStorage(), {
                wrapper: createWrapper(storage),
            });
            await waitFor(() => expect(result.current.isLoading).toBe(false));
            await act(async () => {
                await expect(
                    result.current.importFromPath("/models/dense.bin", 14),
                ).rejects.toMatchObject({
                    code: "NNUE_INCOMPATIBLE",
                });
            });
            const { error } = result.current;
            expect(error && getNnueErrorMessage(error)).toBe(t("core.nnue.incompatibleError"));
        });

        it("内蔵方式の評価関数はパスから追加するときに古い手動設定も外す", async () => {
            const storage = createDesktopMockStorage();
            const layerStacks = { bucketMode: "kingrank9" } as const;
            storage.importFromPath = vi.fn().mockResolvedValue({
                id: "embedded",
                format: { architecture: "LayerStacks", embeddedRouting: true },
                layerStacks,
            });
            const { result } = renderHook(() => useNnueStorage(), {
                wrapper: createWrapper(storage),
            });
            await act(async () => {
                const meta = await result.current.importFromPath(
                    "/models/nn.bin",
                    28,
                    undefined,
                    layerStacks,
                );
                expect(meta.layerStacks).toBeUndefined();
                expect(findNnueMetaProblem(meta)).toBeNull();
            });
            expect(storage.updateMeta).toHaveBeenCalledWith("embedded", {
                fvScale: 28,
                layerStacks: undefined,
            });
        });

        it("同じ中身のファイルをパスから追加しても、設定を変えずに既にある印を付ける", async () => {
            const storage = createDesktopMockStorage();
            const existing: NnueMeta = {
                id: "existing",
                displayName: "Progress model",
                originalFileName: "nn.bin",
                size: 1024,
                contentHashSha256: "abc",
                source: "user-uploaded",
                createdAt: 1,
                verified: true,
                fvScale: 28,
                layerStacks: {
                    bucketMode: "progresskpabsq16",
                    progressBuckets: 8,
                    progressCoeffBase64: "saved-coefficients",
                },
            };
            storage.listMeta = vi.fn(async () => [existing]);
            storage.importFromPath = vi.fn().mockResolvedValue(existing);
            const { result } = renderHook(() => useNnueStorage(), {
                wrapper: createWrapper(storage),
            });

            await act(async () => {
                const imported = await result.current.importFromPath("/models/nn.bin", 16, "別名", {
                    bucketMode: "kingrank9",
                });
                expect(imported).toEqual({ ...existing, alreadyExists: true });
            });
            expect(storage.updateMeta).not.toHaveBeenCalled();
        });

        it("capabilities が正しく返される", () => {
            const storage = createDesktopMockStorage();
            const { result } = renderHook(() => useNnueStorage(), {
                wrapper: createWrapper(storage),
            });

            expect(result.current.capabilities).toEqual({
                supportsFileImport: false,
                supportsPathImport: true,
                supportsLoad: false,
            });
        });
    });

    describe("NnueProvider 外での使用", () => {
        it("capabilities が null を返す", () => {
            const { result } = renderHook(() => useNnueStorage());

            expect(result.current.capabilities).toBeNull();
        });
    });
});
