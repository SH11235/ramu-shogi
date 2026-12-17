import { describe, expect, it } from "vitest";
import { createTestStudy } from "./study-test-support";
import {
    applyOptimisticStudyOps,
    createStudyWriteProgress,
    reconcileSavedStudyDocument,
} from "./studyEditState";

describe("applyOptimisticStudyOps", () => {
    it("編集後の文書だけを差し替え、画面の状態を保つ", () => {
        const { doc } = createTestStudy();
        const view = { currentPly: 1 };
        const drafts = [{ text: "入力中" }];
        const current = { status: "ready", doc, view, drafts, ownerId: "owner", locked: false };
        const next = applyOptimisticStudyOps(current, [{ type: "setTitle", value: "新しい名前" }]);

        expect(next).toEqual({ ...current, doc: { ...doc, title: "新しい名前" } });
        expect(next.view).toBe(view);
        expect(next.drafts).toBe(drafts);
        expect(current.doc.title).not.toBe("新しい名前");
    });

    it("途中に無効な操作があれば、先に処理した操作も画面に反映しない", () => {
        const { doc } = createTestStudy();
        const current = { status: "ready", doc, view: null };
        const next = applyOptimisticStudyOps(current, [
            { type: "setTitle", value: "保存されない名前" },
            { type: "deleteSubtree", nodeId: doc.tree.rootId },
        ]);

        expect(next).toBe(current);
        expect(current.doc.title).not.toBe("保存されない名前");
    });
});

describe("reconcileSavedStudyDocument", () => {
    it.each([null, "shown-study"])("表示中のノートの文書だけを置き換える (%s)", (targetId) => {
        const { doc } = createTestStudy();
        const saved = { ...doc, title: "保存結果" };
        const view = { currentNodeId: doc.tree.rootId };
        const drafts = [{ text: "書きかけ" }];
        const state = {
            status: "ready",
            ...(targetId === null ? {} : { studyId: targetId }),
            doc,
            view,
            drafts,
            ownerId: "owner",
            locked: true,
            fresh: false,
        };

        const next = reconcileSavedStudyDocument(state, saved, targetId);

        expect(next).toEqual({ ...state, doc: saved });
        expect(next.doc).toBe(saved);
        expect(next.view).toBe(view);
        expect(next.drafts).toBe(drafts);
        expect(state.doc).toBe(doc);
        expect(reconcileSavedStudyDocument(next, saved, targetId)).not.toBe(next);
    });

    it("別のノート・公開表示・まだ開いていない画面を上書きしない", () => {
        const { doc } = createTestStudy();
        const wrongNote = { status: "ready", studyId: "another", doc };
        expect(reconcileSavedStudyDocument(wrongNote, doc, "target")).toBe(wrongNote);

        for (const status of ["public", "loading", "not_found", "removed", "unavailable"]) {
            const state = { status, studyId: "target", doc };
            expect(reconcileSavedStudyDocument(state, doc, "target")).toBe(state);
            expect(reconcileSavedStudyDocument(state, doc, null)).toBe(state);
        }
    });
});

describe("createStudyWriteProgress", () => {
    it("同じノートに2件を書き込むと、先に終わった1件だけでは保存済みの表示に戻さない", () => {
        const writes = createStudyWriteProgress();
        const before = writes.revision;
        writes.start();
        const duringFirst = writes.revision;
        writes.start();

        expect(duringFirst).not.toBe(before);
        expect(writes.revision).not.toBe(duringFirst);
        const afterBothStarted = writes.revision;
        expect(writes.settle()).toBe(false);
        expect(writes.revision).toBe(afterBothStarted);
        expect(writes.settle()).toBe(true);
        expect(writes.revision).toBe(afterBothStarted);
    });

    it("拒否は読み出しだけを無効にし、続く書き込みの完了を待つ", () => {
        const writes = createStudyWriteProgress();
        writes.start();
        writes.start();
        const oldRead = writes.revision;

        expect(writes.settle()).toBe(false);
        expect(writes.revision).toBe(oldRead);
        writes.invalidateReads();
        expect(writes.revision).not.toBe(oldRead);
        expect(writes.settle()).toBe(true);
    });

    it("別ノートの世代と書き込み件数は影響を受けない", () => {
        const a = createStudyWriteProgress();
        const b = createStudyWriteProgress();
        const bBefore = b.revision;
        a.start();
        a.start();
        a.invalidateReads();
        expect(a.settle()).toBe(false);
        expect(b.revision).toBe(bBefore);
        b.start();
        expect(b.settle()).toBe(true);
        expect(a.settle()).toBe(true);
    });
});
