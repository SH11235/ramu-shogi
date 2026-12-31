import { applyStudyOps, STUDY_LIMITS, type StudyDocument, studyChildNodeId } from "@shogi/app-core";
import { act, renderHook } from "@testing-library/react";
import { useState } from "react";
import { expect, it, vi } from "vitest";
import type { Message } from "../shogi-match/types";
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

function renderEditing(doc: StudyDocument, fetchLegalMoves: () => Promise<string[]>) {
    const { tree } = buildStudyViewTree(doc, null);
    const { mainLine } = hiddenStudyPassBranches(doc.tree, true);
    const onApplyOps = vi.fn();
    const view = renderHook(
        ({ accepting }: { accepting: boolean }) => {
            const nav = useStudyNodeNavigation({
                tree,
                hiddenAncestors: new Map(),
                mainLine,
                initialNodeId: doc.tree.rootId,
                onCurrentNodeChange: vi.fn(),
                onLeave: vi.fn(),
                onMessageChange: vi.fn(),
                locked: false,
            });
            return useStudyMoveEditing({
                doc,
                tree,
                visibleMainLine: null,
                nav,
                locked: false,
                readOnly: false,
                solving: accepting ? undefined : { key: "walk", accepting: false, onMove: vi.fn() },
                fetchLegalMoves,
                onApplyOps,
                onMessageChange: vi.fn(),
            });
        },
        { initialProps: { accepting: true } },
    );
    return { ...view, onApplyOps };
}

it.each([
    { name: "受け取り続けていれば足す", accepting: [true], added: 1 },
    { name: "受け取らなくなっていれば足さない", accepting: [false], added: 0 },
    { name: "一度受け取らなくなったら、戻っていても足さない", accepting: [false, true], added: 0 },
])("合法手を調べている間に指した手は、盤が操作を$name", async ({ accepting, added }) => {
    const { doc } = createTestStudy();
    let answer = (_moves: string[]): void => {};
    const legalMoves = new Promise<string[]>((resolve) => {
        answer = resolve;
    });
    const { result, rerender, onApplyOps } = renderEditing(doc, () => legalMoves);
    await act(() => result.current.board.handleSquareSelect("5g"));
    let played: Promise<void> = Promise.resolve();
    act(() => {
        played = result.current.board.handleSquareSelect("5f");
    });
    for (const value of accepting) rerender({ accepting: value });
    await act(async () => {
        answer(["5g5f"]);
        await played;
    });
    expect(onApplyOps).toHaveBeenCalledTimes(added);
});

it("読み筋のうち足せる手は、ノートの手数の上限で切れる", () => {
    const { doc } = createTestStudy();
    const nodes = { ...doc.tree.nodes };
    const spare = doc.tree.nodes[doc.tree.rootId];
    for (let i = Object.keys(nodes).length; i < STUDY_LIMITS.nodesPerStudy - 1; i++) {
        nodes[`filler-${i}`] = { ...spare, children: [] };
    }
    const request = { nodeId: doc.tree.rootId, pv: ["5g5f", "8c8d"], score: null };
    const added = (target: StudyDocument) => {
        const { result, onApplyOps } = renderEditing(target, async () => []);
        act(() => result.current.addPvAsVariation(request));
        return onApplyOps.mock.calls[0][0][0].moves;
    };
    expect(added(doc)).toEqual(["5g5f", "8c8d"]);
    expect(added({ ...doc, tree: { ...doc.tree, nodes } })).toEqual(["5g5f"]);
});

function renderEditingWithMessage(legalMoves: string[]) {
    const { doc } = createTestStudy();
    const { tree } = buildStudyViewTree(doc, null);
    const { mainLine } = hiddenStudyPassBranches(doc.tree, true);
    return renderHook(() => {
        const [message, onMessageChange] = useState<Message | null>(null);
        const nav = useStudyNodeNavigation({
            tree,
            hiddenAncestors: new Map(),
            mainLine,
            initialNodeId: doc.tree.rootId,
            onCurrentNodeChange: vi.fn(),
            onLeave: vi.fn(),
            onMessageChange,
            locked: false,
        });
        const editing = useStudyMoveEditing({
            doc,
            tree,
            visibleMainLine: null,
            nav,
            locked: false,
            readOnly: false,
            fetchLegalMoves: async () => legalMoves,
            onApplyOps: vi.fn(),
            onMessageChange,
        });
        return { editing, message, onMessageChange };
    });
}

it("指せない手の知らせは、次に正しい手を指すと消える", async () => {
    const { result } = renderEditingWithMessage(["5g5f"]);
    await act(() => result.current.editing.board.handleSquareSelect("5g"));
    await act(() => result.current.editing.board.handleSquareSelect("5e"));
    expect(result.current.message?.text).toContain("そこには動かせません");
    await act(() => result.current.editing.board.handleSquareSelect("5g"));
    await act(() => result.current.editing.board.handleSquareSelect("5f"));
    expect(result.current.message).toBeNull();
});

it("盤の外から出した知らせは、手を指しても残す", async () => {
    const { result } = renderEditingWithMessage(["5g5f"]);
    const notice: Message = { text: "上限に達しました", type: "warning" };
    act(() => result.current.onMessageChange(notice));
    await act(() => result.current.editing.board.handleSquareSelect("5g"));
    await act(() => result.current.editing.board.handleSquareSelect("5f"));
    expect(result.current.message).toBe(notice);
});
