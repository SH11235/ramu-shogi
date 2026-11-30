import { isStudyPassMove, type KifuTree, type StudyTree, studyChildNodeId } from "@shogi/app-core";

import { studyMainLineIds } from "./studyView";

export const STUDY_PASS_ENABLED_KEY = "shogi:studyPassEnabled";

export function hiddenStudyPassBranches(tree: StudyTree, enabled: boolean) {
    const ancestors = new Map<string, string>();
    let count = 0;
    const mainLine = studyMainLineIds(tree);
    if (!enabled) {
        const stack = [tree.rootId];
        while (stack.length) {
            const item = stack.pop();
            if (!item) break;
            const node = tree.nodes[item];
            if (!node) continue;
            const ancestor = ancestors.get(item);
            for (const id of node.children) {
                if (ancestor !== undefined) ancestors.set(id, ancestor);
                else if (!mainLine.has(id) && isStudyPassMove(tree.nodes[id]?.usiMove ?? "")) {
                    ancestors.set(id, item);
                    count++;
                }
                stack.push(id);
            }
        }
    }
    return { ancestors, count, mainLine };
}

export function visibleStudyPv(
    nodeId: string,
    pv: string[],
    visibleMainLine: ReadonlySet<string> | null,
) {
    if (!visibleMainLine || !pv.some(isStudyPassMove)) return pv;
    let id = nodeId;
    for (const [index, move] of pv.entries()) {
        id = studyChildNodeId(id, move);
        if (isStudyPassMove(move) && !visibleMainLine.has(id)) return pv.slice(0, index);
    }
    return pv;
}

export function visibleStudyTree(tree: KifuTree, hidden: ReadonlyMap<string, string>): KifuTree {
    if (!hidden.size) return tree;
    const nodes = new Map(tree.nodes);
    for (const id of hidden.keys()) nodes.delete(id);
    for (const id of new Set(hidden.values())) {
        const node = nodes.get(id);
        if (node)
            nodes.set(id, {
                ...node,
                children: node.children.filter((child) => !hidden.has(child)),
            });
    }
    return { ...tree, nodes, currentNodeId: hidden.get(tree.currentNodeId) ?? tree.currentNodeId };
}
