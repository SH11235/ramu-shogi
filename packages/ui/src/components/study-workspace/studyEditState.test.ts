import { describe, expect, it } from "vitest";
import { createTestStudy } from "./study-test-support";
import { applyOptimisticStudyOps } from "./studyEditState";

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
