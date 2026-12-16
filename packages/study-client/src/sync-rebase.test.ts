import { applyStudyOp, STUDY_LIMITS } from "@shogi/app-core";
import { describe, expect, it } from "vitest";
import { applyEffectiveOps, attachCommentLocals } from "./sync-rebase";
import { createTestDocument } from "./sync-test-support";

const entry = (text: string) => {
    const base = createTestDocument();
    const nodeId = base.tree.rootId;
    const comment = (value: string) => ({ type: "setComment" as const, nodeId, value });
    return { doc: applyStudyOp(base, comment(text)), nodeId, comment };
};

describe("送信待ちの操作の当て直し", () => {
    it("適用しても同じなら送信せず、続く編集の基点は直前のコメントにする", () => {
        const { doc, nodeId, comment } = entry("元の文");
        const { doc: next, effective } = applyEffectiveOps(doc, [
            comment("元の文"),
            comment("1回目"),
            comment("2回目"),
        ]);
        expect(next.tree.nodes[nodeId].comment).toBe("2回目");
        expect(effective).toEqual([
            { op: comment("1回目"), commentBase: "元の文" },
            { op: comment("2回目"), commentBase: "1回目" },
        ]);
        expect(doc.tree.nodes[nodeId].comment).toBe("元の文");
    });

    it("別端末が基点から編集していたら両方の文を残し、手元の編集を二重につながない", () => {
        const { doc, nodeId, comment } = entry("別端末");
        const { doc: next, effective } = applyEffectiveOps(
            doc,
            [
                { op: comment("下書き"), commentBase: "編集前" },
                { op: comment("手元の最終版"), commentBase: "下書き" },
            ],
            { rebase: true },
        );
        expect(next.tree.nodes[nodeId].comment).toBe("別端末\n\n手元の最終版");
        expect(effective).toEqual([
            { op: comment("別端末\n\n下書き"), commentBase: "別端末", commentLocal: "下書き" },
            {
                op: comment("別端末\n\n手元の最終版"),
                commentBase: "別端末\n\n下書き",
                commentLocal: "手元の最終版",
            },
        ]);
    });

    it("結合後に上限を超えるときは、手元の文を送信待ちから落とさない", () => {
        const server = "x".repeat(STUDY_LIMITS.commentBytes);
        const { doc, nodeId, comment } = entry(server);
        const { doc: next, effective } = applyEffectiveOps(
            doc,
            [{ op: comment("保存できた手元の文"), commentBase: "編集前" }],
            { rebase: true },
        );
        expect(next.tree.nodes[nodeId].comment).toBe("保存できた手元の文");
        expect(effective).toEqual([{ op: comment("保存できた手元の文"), commentBase: server }]);
    });

    it("取り込み済みの追記は送信待ちに二重に積まない", () => {
        const { doc, comment } = entry("先頭\n\n前回の追記\n\n別の文");
        const result = applyEffectiveOps(
            doc,
            [{ op: comment("古い結合結果"), commentBase: "先頭", commentAppend: "前回の追記" }],
            { rebase: true },
        );
        expect(result.doc).toBe(doc);
        expect(result.effective).toEqual([]);
    });

    it("折り畳まれた操作にだけ、前の再適用に使った手元の文を添える", () => {
        const { comment, nodeId } = entry("サーバー");
        const withBase = { op: comment("サーバー\n\n手元"), commentBase: "サーバー" };
        const noBase = comment("基点なし");
        const localOf = (id: string) => (id === nodeId ? "手元" : undefined);
        const [updated, untouched] = attachCommentLocals([withBase, noBase], localOf);
        expect(updated).toEqual({ ...withBase, commentLocal: "手元" });
        expect(untouched).toBe(noBase);
        expect(attachCommentLocals([withBase], () => withBase.op.value)[0]).toBe(withBase);
    });
});
