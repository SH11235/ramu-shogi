import "fake-indexeddb/auto";
import type { NnueMeta } from "@shogi/app-core";
import { beforeEach, describe, expect, it } from "vitest";
import { createIndexedDBNnueStorage } from "./indexed-db";

const storage = createIndexedDBNnueStorage();
const meta: NnueMeta = {
    id: "net",
    displayName: "前の名前",
    originalFileName: "net.nnue",
    size: 1,
    contentHashSha256: "hash",
    source: "user-uploaded",
    createdAt: 0,
    verified: false,
    fvScale: 16,
};

describe("IndexedDB の設定の保存", () => {
    beforeEach(() => storage.save(meta.id, new Uint8Array([1]), meta));

    it("1 つの項目でも書けなければ、ほかの項目も元のまま残る", async () => {
        const unwritable = { bucketMode: () => {} } as unknown as NnueMeta["layerStacks"];
        await expect(
            storage.updateMeta(meta.id, {
                displayName: "新しい名前",
                fvScale: 24,
                layerStacks: unwritable,
            }),
        ).rejects.toMatchObject({ code: "NNUE_STORAGE_FAILED" });
        expect(await storage.getMeta(meta.id)).toEqual(meta);
    });

    it("同時に別の項目を変えても、どちらも残る", async () => {
        await Promise.all([
            storage.updateMeta(meta.id, { displayName: "新しい名前" }),
            storage.updateMeta(meta.id, { fvScale: 24 }),
        ]);
        expect(await storage.getMeta(meta.id)).toEqual({
            ...meta,
            displayName: "新しい名前",
            fvScale: 24,
        });
    });

    it("設定を変える間に消した AI は、設定だけが残って戻らない", async () => {
        await Promise.all([storage.updateMeta(meta.id, { fvScale: 24 }), storage.delete(meta.id)]);
        expect(await storage.listMeta()).toEqual([]);
    });
});
