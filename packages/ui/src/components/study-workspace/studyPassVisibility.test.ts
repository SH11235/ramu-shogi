import { applyStudyOps, createStudyDocumentFromMoves, studyChildNodeId } from "@shogi/app-core";
import { expect, it } from "vitest";
import { hiddenStudyPassBranches, visibleStudyPv, visibleStudyTree } from "./studyPassVisibility";
import { buildStudyViewTree } from "./studyView";

function treeFor(moves: string[], branches: string[][]) {
    const doc = createStudyDocumentFromMoves({
        id: "11111111-1111-4111-8111-111111111111",
        title: "研究",
        origin: { kind: "paste", ref: null },
        startSfen: "startpos",
        moves,
    });
    const branched = applyStudyOps(
        doc,
        branches.map((moves) => ({ type: "addMoves", parentId: doc.tree.rootId, moves })),
    );
    return { tree: buildStudyViewTree(branched, null).tree, stored: branched.tree, doc: branched };
}

it("本譜のパスを残し、変化の途中のパスとその先の分岐を隠す", () => {
    const { tree, stored } = treeFor(
        ["pass", "3c3d"],
        [
            ["7g7f", "pass", "2g2f"],
            ["7g7f", "pass", "5g5f"],
            ["7g7f", "3c3d"],
        ],
    );
    const fork = studyChildNodeId(tree.rootId, "7g7f");
    const pass = studyChildNodeId(fork, "pass");
    const hidden = hiddenStudyPassBranches(stored, false);
    expect(hidden.count).toBe(1);
    expect(hidden.ancestors).toEqual(
        new Map(
            [pass, studyChildNodeId(pass, "2g2f"), studyChildNodeId(pass, "5g5f")].map((id) => [
                id,
                fork,
            ]),
        ),
    );
    const visible = visibleStudyTree(tree, hidden.ancestors);
    expect(visible.nodes.get(fork)?.children).toEqual([studyChildNodeId(fork, "3c3d")]);
    expect(tree.nodes.get(fork)?.children).toContain(pass);
    expect(visibleStudyTree(tree, hiddenStudyPassBranches(stored, true).ancestors)).toBe(tree);
});

it("読み筋にある本譜のパスだけを残し、次の変化のパスで切る", () => {
    const { stored } = treeFor(["pass", "3c3d"], [["7g7f", "pass"]]);
    const { mainLine } = hiddenStudyPassBranches(stored, false);
    expect(visibleStudyPv(stored.rootId, ["pass", "3c3d", "pass"], mainLine)).toEqual([
        "pass",
        "3c3d",
    ]);
    expect(visibleStudyPv(stored.rootId, ["7g7f", "pass"], mainLine)).toEqual(["7g7f"]);
});

it("先頭の子を復元できなくても次のパスは本譜にならない", () => {
    const { doc } = treeFor(["7g7f"], [["pass"]]);
    doc.tree.nodes[doc.tree.nodes[doc.tree.rootId].children[0]].usiMove = "5e5d";
    const tree = buildStudyViewTree(doc, null).tree;
    const pass = studyChildNodeId(tree.rootId, "pass");
    expect(tree.nodes.get(tree.rootId)?.children).toEqual([pass]);
    expect(hiddenStudyPassBranches(doc.tree, false).ancestors.get(pass)).toBe(tree.rootId);
});

it("パスが無い木はそのまま返す", () => {
    const { tree, stored } = treeFor(["7g7f"], [["2g2f"]]);
    const hidden = hiddenStudyPassBranches(stored, false);
    expect(hidden.count).toBe(0);
    expect(visibleStudyTree(tree, hidden.ancestors)).toBe(tree);
});
