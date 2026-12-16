import { describe, expect, it } from "vitest";
import { createTestStudy } from "./study-test-support";
import {
    findStudyEntryNodeId,
    normalizeStoredStudyOpenView,
    resolveStudyOpenView,
} from "./studyOpenView";

describe("normalizeStoredStudyOpenView", () => {
    it("保存済みの局面を、通常の復帰先として引き継ぐ", () => {
        expect(normalizeStoredStudyOpenView("saved")).toEqual({ currentNodeId: "saved" });
    });

    it.each([undefined, null, 19, {}])("保存値が文字列でなければ局面を指定しない: %s", (value) => {
        expect(normalizeStoredStudyOpenView(value)).toEqual({ currentNodeId: null });
    });
});

describe("resolveStudyOpenView", () => {
    const saved = { currentNodeId: "saved" };

    it("明示された局面を、下書きと保存済みの局面より先に開き、復帰先にする", () => {
        expect(resolveStudyOpenView(saved, "linked", "draft")).toEqual({
            currentNodeId: "linked",
            rememberOnOpen: true,
        });
    });

    it("明示された局面が無ければ、下書きを開くが復帰先にはしない", () => {
        expect(resolveStudyOpenView(saved, null, "draft")).toEqual({ currentNodeId: "draft" });
    });

    it("局面も下書きも指定されなければ、保存済みの状態をそのまま使う", () => {
        expect(resolveStudyOpenView(saved, undefined)).toBe(saved);
        expect(resolveStudyOpenView(null, undefined)).toBeNull();
    });
});

describe("findStudyEntryNodeId", () => {
    it("ノートに登録された局面は、指定したものを返す", () => {
        const { doc } = createTestStudy();
        expect(findStudyEntryNodeId(doc.tree.nodes, doc.tree.rootId)).toBe(doc.tree.rootId);
    });

    it.each([undefined, null, 5, "missing", "toString"])(
        "登録されていない指定は使わない: %s",
        (requested) => {
            const { doc } = createTestStudy();
            expect(findStudyEntryNodeId(doc.tree.nodes, requested)).toBeNull();
        },
    );
});
