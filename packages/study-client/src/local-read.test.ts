import { describe, expect, it, vi } from "vitest";
import { decideStudyLocalRead } from "./local-read";
import { STUDY_RECORD_VERSION, type StoredStudy } from "./store";
import { createTestDocument, TEST_STUDY_ID } from "./sync-test-support";

const active: StoredStudy = {
    recordVersion: STUDY_RECORD_VERSION,
    id: TEST_STUDY_ID,
    owner: null,
    doc: createTestDocument(),
    serverRevision: null,
    inflight: null,
    remote: { state: "ok" },
    mergedInto: null,
    deleting: false,
    originKey: null,
    createdAt: 0,
    updatedAt: 0,
    lastSyncedAt: null,
};

describe.each([
    ["通常のノート", active, "ready"],
    ["削除中のノート", { ...active, deleting: true }, "missing"],
    ["統合先のあるノート", { ...active, mergedInto: "merged" }, "ready"],
    ["無いノート", null, "missing"],
] as const)("%s を読んだとき", (_label, stored, currentKind) => {
    it("中止されていたら、読み出し中に入った編集も確認しない", () => {
        const readCurrent = vi.fn(() => 2);
        const revisions = {
            get revision() {
                return readCurrent();
            },
        };
        expect(
            decideStudyLocalRead({ stored, cancelled: true, revisions, readRevision: 1 }),
        ).toEqual({ kind: "cancelled" });
        expect(readCurrent).not.toHaveBeenCalled();
    });

    it("読み出しが古ければ、存在の判定をせず読み直す", () => {
        expect(
            decideStudyLocalRead({
                stored,
                cancelled: false,
                revisions: { revision: 2 },
                readRevision: 1,
            }),
        ).toEqual({ kind: "retry" });
    });

    it("読み出しが最新なら、表示できるレコードをそのまま渡す", () => {
        const read = decideStudyLocalRead({
            stored,
            cancelled: false,
            revisions: { revision: 1 },
            readRevision: 1,
        });
        expect(read.kind).toBe(currentKind);
        if (read.kind === "ready") expect(read.stored).toBe(stored);
    });
});
