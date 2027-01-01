import {
    applyMoveAllowingStudyPass,
    cloneBoard,
    createKifuTree,
    getCurrentNode,
    getMovesToCurrent,
    type KifuNode,
    type KifuTree,
    type PositionState,
} from "@shogi/app-core";
import { t } from "@shogi/i18n";
import { formatMoveSimple, parseToSquare } from "./kifFormat";
import type { KifMoveData, KifVariation } from "./kifParser";

export function buildKifTree(
    startPosition: PositionState,
    startSfen: string,
    mainLine: readonly KifMoveData[],
    variations: readonly KifVariation[] = [],
    rootComment?: string,
): KifuTree {
    const tree = createKifuTree(startPosition, startSfen);
    const root = getCurrentNode(tree);
    if (rootComment !== undefined) root.comment = rootComment;
    const importedNodes: KifuNode[] = [];

    // 取り込み中の木は外に出さないため、着手ごとのノードマップの複製は不要。
    const appendLine = (start: KifuNode, moves: readonly KifMoveData[]): KifuNode => {
        let parent = start;
        for (const data of moves) {
            let node = parent.children
                .map((childId) => tree.nodes.get(childId))
                .find((child) => child?.usiMove === data.usiMove);
            if (!node) {
                const applied = applyMoveAllowingStudyPass(parent.positionAfter, data.usiMove, {
                    validateTurn: false,
                });
                if (!applied.ok) {
                    throw new Error(
                        t("match.kifuImport.applyMoveError", {
                            ply: parent.ply + 1,
                            move: formatMoveSimple(
                                data.usiMove,
                                parent.positionAfter.turn,
                                parent.positionAfter.board,
                                parent.usiMove ? parseToSquare(parent.usiMove) : undefined,
                            ),
                        }),
                    );
                }
                node = {
                    id: crypto.randomUUID(),
                    parentId: parent.id,
                    usiMove: data.usiMove,
                    ply: parent.ply + 1,
                    children: [],
                    positionAfter: applied.next,
                    boardBefore: cloneBoard(parent.positionAfter.board),
                };
                tree.nodes.set(node.id, node);
                parent.children.push(node.id);
            }
            node.elapsedMs ??= data.elapsedMs;
            // 変化で同じ手を再掲しても本譜の注釈が上書きされないよう、先に出た値を優先する。
            node.comment ??= data.comment;
            if (
                !node.eval &&
                (data.evalCp !== undefined ||
                    data.evalMate !== undefined ||
                    data.pv !== undefined ||
                    data.depth !== undefined)
            ) {
                node.eval = {
                    scoreCp: data.evalCp,
                    scoreMate: data.evalMate,
                    depth: data.depth,
                    normalized: true,
                    pv: data.pv,
                };
            } else if (node.eval) {
                if (node.eval.scoreCp === undefined && node.eval.scoreMate === undefined) {
                    node.eval.scoreCp = data.evalCp;
                    node.eval.scoreMate = data.evalMate;
                }
                node.eval.depth ??= data.depth;
                node.eval.pv ??= data.pv;
            }
            importedNodes.push(node);
            parent = node;
        }
        return parent;
    };

    tree.currentNodeId = appendLine(root, mainLine).id;
    for (const variation of variations) {
        const parent =
            variation.parentMoveIndex === -1 ? root : importedNodes[variation.parentMoveIndex];
        appendLine(parent, variation.moveData);
    }
    return tree;
}

export function* getKifuLeafLines(tree: KifuTree): Iterable<string[]> {
    for (const node of tree.nodes.values()) {
        if (node.children.length === 0) {
            yield getMovesToCurrent({ ...tree, currentNodeId: node.id });
        }
    }
}
