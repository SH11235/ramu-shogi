import { applyStudyOps, studyChildNodeId } from "@shogi/app-core";
import { act, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { createTestStudy } from "./study-test-support";
import { hiddenStudyPassBranches, visibleStudyTree } from "./studyPassVisibility";
import { buildStudyViewTree } from "./studyView";
import { useStudyMoveEditing } from "./useStudyMoveEditing";
import { useStudyNodeNavigation } from "./useStudyNodeNavigation";

it.each([false, true])(
    "既存のパスを指すと、表示 %s に応じた局面だけを通知する",
    async (enabled) => {
        const { doc, ids } = createTestStudy();
        const branched = applyStudyOps(doc, [
            { type: "addMoves", parentId: ids[0], moves: ["pass"] },
        ]);
        const fullTree = buildStudyViewTree(branched, null).tree;
        const hidden = hiddenStudyPassBranches(branched.tree, enabled);
        const tree = visibleStudyTree(fullTree, hidden.ancestors);
        const onApplyOps = vi.fn();
        const onCurrentNodeChange = vi.fn();
        const onMessageChange = vi.fn();
        const fetchLegalMoves = vi.fn();
        const { result } = renderHook(() => {
            const nav = useStudyNodeNavigation({
                tree,
                hiddenAncestors: hidden.ancestors,
                mainLine: hidden.mainLine,
                initialNodeId: ids[0],
                onCurrentNodeChange,
                onLeave: vi.fn(),
                onMessageChange,
                locked: false,
            });
            return useStudyMoveEditing({
                doc: branched,
                tree: fullTree,
                visibleMainLine: enabled ? null : hidden.mainLine,
                nav,
                locked: false,
                readOnly: false,
                fetchLegalMoves,
                onApplyOps,
                onMessageChange,
            });
        });
        await act(async () => {
            await result.current.passFromCurrent();
        });
        expect(onApplyOps).not.toHaveBeenCalled();
        expect(fetchLegalMoves).not.toHaveBeenCalled();
        expect(onCurrentNodeChange.mock.calls).toEqual([
            [enabled ? studyChildNodeId(ids[0], "pass") : ids[0]],
        ]);
    },
);
