import type { NnueMeta } from "@shogi/app-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TauriNnueStorageOptions } from "./nnue-storage";
import { createTauriNnueStorage } from "./nnue-storage";

type BufferLike = {
    from: (data: string, encoding?: "binary") => { toString: (encoding: "base64") => string };
};

const fallbackBtoa = (data: string): string => {
    const bufferCtor = (globalThis as { Buffer?: BufferLike }).Buffer;
    if (!bufferCtor) {
        throw new Error("Buffer is not available for base64 encoding");
    }
    return bufferCtor.from(data, "binary").toString("base64");
};

const encodeBase64 = (data: string): string => (globalThis.btoa ?? fallbackBtoa)(data);

const bytesToBase64 = (bytes: Uint8Array): string => {
    let binary = "";
    for (const byte of bytes) {
        binary += String.fromCharCode(byte);
    }
    return encodeBase64(binary);
};

function createLocalStorageMock(): Storage {
    const store = new Map<string, string>();
    return {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => {
            store.set(key, value);
        },
        removeItem: (key: string) => {
            store.delete(key);
        },
        clear: () => {
            store.clear();
        },
        key: (index: number) => Array.from(store.keys())[index] ?? null,
        get length() {
            return store.size;
        },
    };
}

describe("nnue-storage", () => {
    let originalLocalStorage: Storage | undefined;
    let originalBtoa: typeof btoa | undefined;

    beforeEach(() => {
        originalLocalStorage = globalThis.localStorage;
        originalBtoa = globalThis.btoa;
        globalThis.localStorage = createLocalStorageMock();
        if (!globalThis.btoa) {
            globalThis.btoa = fallbackBtoa;
        }
    });

    afterEach(() => {
        if (originalLocalStorage) {
            globalThis.localStorage = originalLocalStorage;
        } else {
            delete (globalThis as { localStorage?: Storage }).localStorage;
        }
        if (originalBtoa) {
            globalThis.btoa = originalBtoa;
        } else {
            delete (globalThis as { btoa?: typeof btoa }).btoa;
        }
        vi.clearAllMocks();
    });

    it("stores progress coefficients beside NNUE and hydrates them after reopening", async () => {
        const base64 = "AA".repeat(700000);
        const meta: NnueMeta = {
            id: "layer-stacks",
            displayName: "LS",
            originalFileName: "ls.nnue",
            size: 1,
            contentHashSha256: "hash",
            source: "user-uploaded",
            createdAt: 0,
            verified: false,
            layerStacks: {
                bucketMode: "progresskpabs",
                progressBuckets: 9,
                progressCoeffBase64: base64,
            },
        };
        const mockInvoke = vi
            .fn()
            .mockImplementation(async (command: string) =>
                command === "read_nnue_progress"
                    ? base64
                    : command === "list_nnue_files"
                      ? [meta.id]
                      : undefined,
            );
        const storage = createTauriNnueStorage({
            invoke: mockInvoke as TauriNnueStorageOptions["invoke"],
        });
        await storage.save(meta.id, new Uint8Array([0]), meta);
        expect(mockInvoke).toHaveBeenCalledWith("save_nnue_progress", {
            args: { id: meta.id, base64 },
        });
        const saved = localStorage.getItem("shogi-nnue-meta") ?? "";
        expect(saved.length).toBeLessThan(1000);
        expect(saved).not.toContain("progressCoeffBase64");
        const reopened = createTauriNnueStorage({
            invoke: mockInvoke as TauriNnueStorageOptions["invoke"],
        });
        expect((await reopened.getMeta(meta.id))?.layerStacks?.progressCoeffBase64).toBe(base64);
        await reopened.updateMeta(meta.id, { layerStacks: { bucketMode: "kingrank9" } });
        expect(mockInvoke).toHaveBeenCalledWith("save_nnue_progress", {
            args: { id: meta.id, base64: null },
        });
    });

    it("keeps models visible when a coefficient sidecar cannot be read", async () => {
        const meta: NnueMeta = {
            id: "broken",
            displayName: "Broken coefficient",
            originalFileName: "ls.nnue",
            size: 1,
            contentHashSha256: "hash",
            source: "user-uploaded",
            createdAt: 0,
            verified: false,
            layerStacks: { bucketMode: "progresskpabs", progressBuckets: 9 },
        };
        localStorage.setItem(
            "shogi-nnue-meta",
            JSON.stringify([{ ...meta, progressCoefficientsStored: true }]),
        );
        let sidecar: string | null = null;
        const mockInvoke = vi
            .fn()
            .mockImplementation(async (command: string, input?: { args: { base64: string } }) => {
                if (command === "save_nnue_progress") sidecar = input?.args.base64 ?? null;
                if (command === "read_nnue_progress") {
                    if (sidecar === null) throw new Error("corrupt sidecar");
                    return sidecar;
                }
                return command === "list_nnue_files" ? [meta.id] : undefined;
            });
        const storage = createTauriNnueStorage({
            invoke: mockInvoke as TauriNnueStorageOptions["invoke"],
        });
        expect((await storage.listMeta())[0].id).toBe(meta.id);
        expect((await storage.getMeta(meta.id))?.layerStacks?.progressCoeffBase64).toBeUndefined();
        await storage.updateMeta(meta.id, {
            layerStacks: {
                bucketMode: "progresskpabs",
                progressBuckets: 9,
                progressCoeffBase64: "replacement",
            },
        });
        expect((await storage.getMeta(meta.id))?.layerStacks?.progressCoeffBase64).toBe(
            "replacement",
        );
    });

    describe("設定の保存", () => {
        const layerStacks = { bucketMode: "progresskpabs", progressBuckets: 9 } as const;
        const before: NnueMeta = {
            id: "net",
            displayName: "前の名前",
            originalFileName: "net.nnue",
            size: 1,
            contentHashSha256: "hash",
            source: "user-uploaded",
            createdAt: 0,
            verified: false,
            fvScale: 16,
            layerStacks: { ...layerStacks, progressCoeffBase64: "old" },
        };
        const changes = {
            displayName: "新しい名前",
            fvScale: 24,
            layerStacks: { ...layerStacks, progressCoeffBase64: "new" },
        };

        /** 係数のファイルを 1 つ持つ Desktop の代わり。 */
        async function setup() {
            const file = { coefficients: null as string | null, failWrite: false };
            const invoke = vi.fn(
                async (command: string, input?: { args?: { base64?: string | null } }) => {
                    if (command === "save_nnue_progress") {
                        if (file.failWrite) throw new Error("disk full");
                        file.coefficients = input?.args?.base64 ?? null;
                        return undefined;
                    }
                    if (command === "read_nnue_progress") return file.coefficients;
                    if (command === "delete_nnue") file.coefficients = null;
                    return command === "list_nnue_files" ? [before.id] : undefined;
                },
            );
            const open = () =>
                createTauriNnueStorage({
                    invoke: invoke as unknown as TauriNnueStorageOptions["invoke"],
                });
            const storage = open();
            await storage.save(before.id, new Uint8Array([0]), before);
            return { file, invoke, open, storage };
        }

        it("係数のファイルを書けなければ、名前と FV_SCALE も元のまま残る", async () => {
            const { file, open, storage } = await setup();
            file.failWrite = true;
            await expect(storage.updateMeta(before.id, changes)).rejects.toThrow("disk full");
            for (const reader of [storage, open()]) {
                expect(await reader.getMeta(before.id)).toMatchObject(before);
            }
        });

        it("設定を書けなければ、係数のファイルも元のまま残る", async () => {
            const { file, open, storage } = await setup();
            const write = vi.spyOn(localStorage, "setItem").mockImplementation(() => {
                throw new DOMException("full", "QuotaExceededError");
            });
            await expect(storage.updateMeta(before.id, changes)).rejects.toThrow("full");
            write.mockRestore();
            expect(file.coefficients).toBe("old");
            for (const reader of [storage, open()]) {
                expect(await reader.getMeta(before.id)).toMatchObject(before);
            }
        });

        it("書く間に消した AI は、失敗しても一覧に戻らない", async () => {
            const { invoke, storage } = await setup();
            let failWrite: () => void = () => {};
            invoke.mockImplementationOnce(
                () =>
                    new Promise((_, reject) => {
                        failWrite = () => reject(new Error("disk full"));
                    }),
            );
            const updating = storage.updateMeta(before.id, changes);
            await vi.waitFor(() =>
                expect(invoke).toHaveBeenLastCalledWith("save_nnue_progress", expect.anything()),
            );
            await storage.delete(before.id);
            failWrite();
            await expect(updating).rejects.toThrow("disk full");
            expect(await storage.getMeta(before.id)).toBeNull();
            expect(localStorage.getItem("shogi-nnue-meta")).toBe("[]");
        });

        it("係数を読む間に設定を変えても、設定と係数は同じ時点の組で返す", async () => {
            const { file, invoke, storage } = await setup();
            let finishRead: () => void = () => {};
            invoke.mockImplementationOnce(
                () =>
                    new Promise<string | null>((resolve) => {
                        finishRead = () => resolve(file.coefficients);
                    }),
            );
            const reading = storage.getMeta(before.id);
            const updating = storage.updateMeta(before.id, changes);
            await vi.waitFor(() =>
                expect(invoke).toHaveBeenCalledWith("read_nnue_progress", expect.anything()),
            );
            await new Promise((resolve) => setTimeout(resolve));
            finishRead();
            expect(await reading).toMatchObject(before);
            await updating;
            expect(await storage.getMeta(before.id)).toMatchObject(changes);
        });

        it("係数を書く間に読んでも、設定と係数は同じ時点の組で返す", async () => {
            const { file, invoke, storage } = await setup();
            let finishWrite: () => void = () => {};
            invoke.mockImplementationOnce(
                () =>
                    new Promise((resolve) => {
                        finishWrite = () => {
                            file.coefficients = "new";
                            resolve(undefined);
                        };
                    }),
            );
            const updating = storage.updateMeta(before.id, changes);
            await vi.waitFor(() =>
                expect(invoke).toHaveBeenLastCalledWith("save_nnue_progress", expect.anything()),
            );
            const reading = storage.getMeta(before.id);
            await new Promise((resolve) => setTimeout(resolve));
            finishWrite();
            await updating;
            expect(await reading).toMatchObject(changes);
        });

        it("書く間に消した AI は、書き終えた係数のファイルも残さない", async () => {
            const { file, invoke, storage } = await setup();
            let finishWrite: () => void = () => {};
            invoke.mockImplementationOnce(
                () =>
                    new Promise((resolve) => {
                        finishWrite = () => {
                            file.coefficients = "new";
                            resolve(undefined);
                        };
                    }),
            );
            const updating = storage.updateMeta(before.id, changes);
            await vi.waitFor(() =>
                expect(invoke).toHaveBeenLastCalledWith("save_nnue_progress", expect.anything()),
            );
            await storage.delete(before.id);
            finishWrite();
            await updating;
            expect(file.coefficients).toBeNull();
            expect(await storage.getMeta(before.id)).toBeNull();
        });

        it("2 つ起動したアプリの片方で変えても、もう片方が保存した AI と設定を消さない", async () => {
            const { open, storage } = await setup();
            const other = open();
            const added: NnueMeta = { ...before, id: "added", layerStacks: undefined };
            await other.save(added.id, new Uint8Array([0]), added);
            await other.updateMeta(before.id, { fvScale: 24 });

            await storage.updateMeta(before.id, { displayName: "新しい名前" });

            for (const reader of [storage, other, open()]) {
                expect(await reader.getMeta(added.id)).toMatchObject({ id: "added" });
                expect(await reader.getMeta(before.id)).toMatchObject({
                    displayName: "新しい名前",
                    fvScale: 24,
                });
            }
        });

        it("係数を書けずに戻すとき、待つ間に変わったほかの項目は戻さない", async () => {
            const { invoke, open, storage } = await setup();
            let failWrite: () => void = () => {};
            invoke.mockImplementationOnce(
                () =>
                    new Promise((_, reject) => {
                        failWrite = () => reject(new Error("disk full"));
                    }),
            );
            const updating = storage.updateMeta(before.id, { layerStacks: changes.layerStacks });
            await vi.waitFor(() =>
                expect(invoke).toHaveBeenLastCalledWith("save_nnue_progress", expect.anything()),
            );
            await open().updateMeta(before.id, { fvScale: 24 });
            failWrite();
            await expect(updating).rejects.toThrow("disk full");
            expect(await storage.getMeta(before.id)).toMatchObject({ ...before, fvScale: 24 });
        });

        it("元の設定に戻せなくても、係数を書けなかった理由を伝える", async () => {
            const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
            const { invoke, storage } = await setup();
            let restore: () => void = () => {};
            invoke.mockImplementationOnce(async () => {
                const write = vi.spyOn(localStorage, "setItem").mockImplementation(() => {
                    throw new Error("storage full");
                });
                restore = () => write.mockRestore();
                throw new Error("disk full");
            });
            await expect(storage.updateMeta(before.id, changes)).rejects.toThrow("disk full");
            restore();
            warn.mockRestore();
        });
    });

    describe("パスからの取り込みの失敗", () => {
        const importWith = (failing: string, { cleanupFails = false } = {}) => {
            const files = new Set<string>();
            const invoke = vi.fn(
                async (command: string, input: { id?: string; args?: { id: string } }) => {
                    const id = input.id ?? input.args?.id ?? "";
                    if (command === "import_nnue_from_path") files.add(id);
                    if (command === failing) throw new Error(`${failing} failed`);
                    if (command === "delete_nnue") {
                        if (cleanupFails) throw new Error("cleanup failed");
                        files.delete(id);
                    }
                    return command === "calculate_nnue_hash" ? "hash" : { id, size: 1, path: "x" };
                },
            );
            const storage = createTauriNnueStorage({
                invoke: invoke as unknown as TauriNnueStorageOptions["invoke"],
            });
            return { files, importing: storage.importFromPath?.("net.nnue") };
        };

        it.each(["import_nnue_from_path", "calculate_nnue_hash"])(
            "%s が失敗したら、置いたファイルを片付けて理由を伝える",
            async (failing) => {
                const { files, importing } = importWith(failing);
                await expect(importing).rejects.toThrow(`${failing} failed`);
                expect([...files]).toEqual([]);
            },
        );

        it("一覧に書けなければ、置いたファイルを片付けて理由を伝える", async () => {
            const write = vi.spyOn(localStorage, "setItem").mockImplementation(() => {
                throw new DOMException("full", "QuotaExceededError");
            });
            const { files, importing } = importWith("");
            await expect(importing).rejects.toThrow("full");
            write.mockRestore();
            expect([...files]).toEqual([]);
        });

        it("片付けにも失敗したら、元の理由の方を伝える", async () => {
            const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
            const { importing } = importWith("calculate_nnue_hash", { cleanupFails: true });
            await expect(importing).rejects.toThrow("calculate_nnue_hash failed");
            warn.mockRestore();
        });
    });

    it("本体のファイルが無い AI は一覧から外し、残った係数のファイルも片付ける", async () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        localStorage.setItem("shogi-nnue-meta", JSON.stringify([{ id: "gone", size: 5 }]));
        const invoke = vi.fn(async (command: string) =>
            command === "list_nnue_files" ? [] : undefined,
        );
        const storage = createTauriNnueStorage({
            invoke: invoke as unknown as TauriNnueStorageOptions["invoke"],
        });
        // 一覧に書けない間も、無い AI は見せない。
        const write = vi.spyOn(localStorage, "setItem").mockImplementation(() => {
            throw new Error("full");
        });
        expect(await storage.listMeta()).toEqual([]);
        expect(await storage.getUsage()).toEqual({ used: 0 });
        write.mockRestore();
        expect(invoke).toHaveBeenCalledWith("delete_nnue", { id: "gone" });
        await storage.listMeta();
        expect(localStorage.getItem("shogi-nnue-meta")).toBe("[]");
        warn.mockRestore();
    });

    it("ファイルを消した後で一覧に書けなくても、削除は成功にする", async () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        localStorage.setItem("shogi-nnue-meta", JSON.stringify([{ id: "net", size: 5 }]));
        const storage = createTauriNnueStorage({
            invoke: vi.fn(async () => undefined) as unknown as TauriNnueStorageOptions["invoke"],
        });
        const write = vi.spyOn(localStorage, "setItem").mockImplementation(() => {
            throw new Error("full");
        });
        await expect(storage.delete("net")).resolves.toBeUndefined();
        write.mockRestore();
        warn.mockRestore();
    });

    it("保存を終えられなければ、一覧に載らないファイルを残さない", async () => {
        const meta: NnueMeta = {
            id: "ramu-1",
            displayName: "RAMU",
            originalFileName: "ramu.nnue",
            size: 1,
            contentHashSha256: "hash",
            source: "preset",
            presetKey: "ramu",
            createdAt: 0,
            verified: false,
            layerStacks: {
                bucketMode: "progresskpabs",
                progressBuckets: 9,
                progressCoeffBase64: "coefficients",
            },
        };
        const invoke = vi.fn(async (command: string) => {
            if (command === "save_nnue_progress") throw new Error("disk full");
        });
        const storage = createTauriNnueStorage({
            invoke: invoke as unknown as TauriNnueStorageOptions["invoke"],
        });
        await expect(storage.save(meta.id, new Uint8Array([0]), meta)).rejects.toThrow("disk full");
        expect(invoke).toHaveBeenCalledWith("delete_nnue", { id: meta.id });
        expect(await storage.getMeta(meta.id)).toBeNull();
    });

    it("同じ中身の配布 AI と利用者のファイルがあれば、利用者のファイルを返す", async () => {
        const saved = (id: string, source: NnueMeta["source"]): NnueMeta => ({
            id,
            displayName: id,
            originalFileName: `${id}.nnue`,
            size: 1,
            contentHashSha256: "same",
            source,
            createdAt: 0,
            verified: false,
        });
        localStorage.setItem(
            "shogi-nnue-meta",
            JSON.stringify([saved("coco", "preset"), saved("mine", "user-uploaded")]),
        );
        const invoke = vi.fn(async (command: string) =>
            command === "calculate_nnue_hash" ? "same" : { id: "new", size: 1, path: "x" },
        );
        const storage = createTauriNnueStorage({
            invoke: invoke as unknown as TauriNnueStorageOptions["invoke"],
        });
        expect((await storage.importFromPath?.("copy.nnue"))?.id).toBe("mine");
    });

    it("一覧を取る間に保存した AI のメタデータは、保存前の一覧が後から返っても消さない", async () => {
        const meta: NnueMeta = {
            id: "saved-during-listing",
            displayName: "RAMU",
            originalFileName: "ramu.nnue",
            size: 1,
            contentHashSha256: "hash",
            source: "preset",
            presetKey: "ramu",
            createdAt: 0,
            verified: true,
        };
        let returnStaleList: (ids: string[]) => void = () => {};
        const mockInvoke = vi.fn().mockImplementation(async (command: string) => {
            if (command !== "list_nnue_files") return undefined;
            return new Promise<string[]>((resolve) => {
                returnStaleList = resolve;
            });
        });
        const storage = createTauriNnueStorage({
            invoke: mockInvoke as TauriNnueStorageOptions["invoke"],
        });
        const listing = storage.listMeta();
        await storage.save(meta.id, new Uint8Array([0]), meta);
        returnStaleList([]);

        expect((await listing).map((item) => item.id)).toEqual([meta.id]);
        expect(await storage.getMeta(meta.id)).not.toBeNull();
        expect(localStorage.getItem("shogi-nnue-meta")).toContain(meta.id);
    });

    it("wraps file import arguments for the native command", async () => {
        const mockInvoke = vi
            .fn()
            .mockImplementation(async (command: string) =>
                command === "import_nnue_from_path"
                    ? { id: "generated", size: 1, path: "destination" }
                    : "hash",
            );
        const storage = createTauriNnueStorage({
            invoke: mockInvoke as TauriNnueStorageOptions["invoke"],
        });
        await storage.importFromPath?.("source.nnue");
        expect(mockInvoke).toHaveBeenCalledWith("import_nnue_from_path", {
            args: { srcPath: "source.nnue", id: expect.any(String) },
        });
    });

    it("コード付きの失敗を、コードを持つ Error にして投げ直す", async () => {
        const mockInvoke = vi.fn().mockRejectedValue({
            code: "evaluatorInUseByToolsJob",
            message: "The evaluation file is in use by a running tools job",
        });
        const storage = createTauriNnueStorage({
            invoke: mockInvoke as TauriNnueStorageOptions["invoke"],
        });
        const failure = await storage.delete("id").catch((reason: unknown) => reason);
        expect(failure).toBeInstanceOf(Error);
        expect(failure).toMatchObject({ code: "evaluatorInUseByToolsJob" });
        expect(String(failure)).toBe("The evaluation file is in use by a running tools job");
    });

    it("encodes binary chunks into base64 without loss", async () => {
        const bytes = new Uint8Array([0x00, 0x41, 0x80, 0x9f, 0xff]);
        const id = "test-id";
        const meta: NnueMeta = {
            id,
            displayName: "test",
            originalFileName: "test.nnue",
            size: bytes.length,
            contentHashSha256: "dummy-hash",
            source: "user-uploaded",
            createdAt: 0,
            verified: false,
        };

        const mockInvoke = vi.fn().mockResolvedValue(undefined);
        const storage = createTauriNnueStorage({
            invoke: mockInvoke as TauriNnueStorageOptions["invoke"],
        });

        await storage.save(id, bytes, meta);

        const saveCall = mockInvoke.mock.calls.find(([command]) => command === "save_nnue_chunk");
        expect(saveCall).toBeDefined();

        if (!saveCall) {
            throw new Error("save_nnue_chunk was not called");
        }

        const envelope = saveCall[1] as {
            args: { dataBase64: string; chunkIndex: number; id: string };
        };
        const payload = envelope.args;
        expect(payload.id).toBe(id);
        expect(payload.chunkIndex).toBe(0);

        const expectedBase64 = bytesToBase64(bytes);
        expect(payload.dataBase64).toBe(expectedBase64);
    });
});
