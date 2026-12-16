import { applyStudyOp, mergeStudyComments, type StudyDocument } from "@shogi/app-core";
import { type StudyPendingOpInput, splitPendingOpInput } from "./store";

/**
 * 操作を順に適用し、文書を実際に変えた操作だけを、送信待ちに積む形で残す。
 * `setComment` には、適用する直前のコメントを `commentBase` として添える。
 *
 * 並べ替えは、利用者が作ったときの並び（意図）のまま残す。当て直したあとの完全な並びに
 * 書き直すと、次に当て直すとき、その間に他の端末が並べ替えた兄弟の順まで上書きしてしまう。
 * 作ったときより子が増減していても、サーバーは同じ規則（`applyStudyOp` の reorderChildren）で
 * 並べるので、結果は手元と一致する。
 *
 * `rebase` は、送信待ちをサーバーの文書の上へ当て直すとき。ノードの最初の `setComment` の
 * `commentBase` がサーバーのコメントと違えば（書いている間に別の端末が書いた）、そのノードの
 * `setComment` はサーバーのコメントに `mergeStudyComments` でつないだ値にする（どちらの文も残す）。
 * 表題としおりは、つなぐ意味が無い（表題を 2 つ並べても使えない、しおりは真偽値）ので後勝ちのまま。
 */
export const applyEffectiveOps = (
    doc: StudyDocument,
    items: readonly StudyPendingOpInput[],
    options: { rebase?: boolean } = {},
): { doc: StudyDocument; effective: StudyPendingOpInput[] } => {
    let next = doc;
    const effective: StudyPendingOpInput[] = [];
    const checked = new Set<string>();
    /** 別の端末が書いていたノードの、当て直す前のサーバーのコメント。 */
    const diverged = new Map<string, string>();
    for (const item of items) {
        const {
            op: original,
            commentBase,
            commentLocal,
            commentAppend,
        } = splitPendingOpInput(item);
        let op = original;
        let before: string | undefined;
        let local = commentLocal;
        if (op.type === "setComment" && Object.hasOwn(next.tree.nodes, op.nodeId)) {
            before = next.tree.nodes[op.nodeId].comment;
            if (options.rebase && commentAppend !== undefined) {
                op = { ...op, value: mergeStudyComments(before, commentAppend) };
            } else if (options.rebase) {
                if (!checked.has(op.nodeId)) {
                    checked.add(op.nodeId);
                    if (commentBase !== undefined && commentBase !== before) {
                        diverged.set(op.nodeId, before);
                    }
                }
                const server = diverged.get(op.nodeId);
                if (server !== undefined) {
                    local = commentLocal ?? op.value;
                    op = { ...op, value: mergeConflictingComment(server, local) };
                }
            }
        }
        const applied = applyStudyOp(next, op);
        if (applied === next) continue;
        next = applied;
        if (op.type === "deleteSubtree") {
            // 消した枝を同じ手順で作り直したノードは、別のノードとして確かめ直す。
            for (const nodeId of checked) {
                if (!Object.hasOwn(next.tree.nodes, nodeId)) {
                    checked.delete(nodeId);
                    diverged.delete(nodeId);
                }
            }
        }
        if (before === undefined) {
            effective.push(op);
            continue;
        }
        effective.push({
            op,
            commentBase: before,
            ...(commentAppend === undefined ? {} : { commentAppend }),
            ...(local === undefined || (op.type === "setComment" && op.value === local)
                ? {}
                : { commentLocal: local }),
        });
    }
    return { doc: next, effective };
};

/**
 * 当て直しで、別の端末が書いたコメントに手元の文をつなぐ。つなぐと上限を超えるときは手元の文を
 * 残す（つながずにサーバーの文だけにすると、手元で保存できていた文が送信待ちから黙って消える）。
 */
const mergeConflictingComment = (server: string, local: string): string => {
    const merged = mergeStudyComments(server, local);
    if (merged !== server) return merged;
    const block = local.trim();
    return block === "" || `\n${server}\n`.includes(`\n${block}\n`) ? server : local;
};

/**
 * `setComment` に、つなぐ前の手元の文（`commentLocal`）を添える。値がその文のままなら添えない。
 */
export const attachCommentLocals = (
    items: readonly StudyPendingOpInput[],
    localOf: (nodeId: string) => string | undefined,
): StudyPendingOpInput[] =>
    items.map((item) => {
        const split = splitPendingOpInput(item);
        if (split.op.type !== "setComment" || split.commentBase === undefined) return item;
        const local = localOf(split.op.nodeId);
        if (local === undefined || local === split.op.value) return item;
        return { ...split, commentLocal: local };
    });
