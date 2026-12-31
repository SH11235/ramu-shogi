import { describe, expect, it } from "vitest";
import { createStudyPreviewCache, summarizeStudyPreview } from "./preview";
import type { StudyDocument, StudyNode } from "./types";

const HIRATE = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";

const node = (parentId: string | null, usiMove: string | null, children: string[]): StudyNode => ({
    parentId,
    usiMove,
    children,
    comment: "",
    bookmarked: false,
    source: null,
});

/** 本譜 `moves` と、1 手目からの変化 `branch` を持つ木。 */
function tree(moves: string[], branch: string[] = []): Pick<StudyDocument, "startSfen" | "tree"> {
    const nodes: Record<string, StudyNode> = { root: node(null, null, []) };
    let parent = "root";
    moves.forEach((move, index) => {
        const id = `m${index}`;
        nodes[id] = node(parent, move, []);
        nodes[parent].children.push(id);
        parent = id;
    });
    parent = "root";
    branch.forEach((move, index) => {
        const id = `b${index}`;
        nodes[id] = node(parent, move, []);
        nodes[parent].children.push(id);
        parent = id;
    });
    return { startSfen: HIRATE, tree: { version: 1, rootId: "root", nodes } };
}

describe("summarizeStudyPreview", () => {
    it("本譜の最後の局面と手数を返し、変化は読まない", () => {
        const preview = summarizeStudyPreview(
            tree(["7g7f", "3c3d", "8h2b+", "3a2b"], ["2g2f", "8c8d"]),
        );
        expect(preview).toEqual({
            finalSfen: "lnsgkg1nl/1r5s1/pppppp1pp/6p2/9/2P6/PP1PPPPPP/7R1/LNSGKGSNL b Bb 1",
            plies: 4,
            startSfen: HIRATE,
            firstMoves: ["7g7f", "3c3d", "8h2b+"],
            openings: ["bishop_exchange"],
        });
    });

    it("手の無いノートは開始局面を返す", () => {
        expect(summarizeStudyPreview(tree([]))).toEqual({
            finalSfen: HIRATE,
            plies: 0,
            startSfen: HIRATE,
            firstMoves: [],
            openings: [],
        });
    });

    it("指せない手の前で止める", () => {
        const preview = summarizeStudyPreview(tree(["7g7f", "7g7f", "3c3d"]));
        expect(preview?.plies).toBe(1);
    });

    it("平手でない開始局面には戦型を付けない", () => {
        const preview = summarizeStudyPreview({
            ...tree(["7g7f", "3c3d", "8h2b+", "3a2b"]),
            startSfen: "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSN1 b - 1",
        });
        expect(preview?.plies).toBe(4);
        expect(preview?.openings).toEqual([]);
    });

    it("開始局面を読めなければ null", () => {
        expect(summarizeStudyPreview({ ...tree([]), startSfen: "x" })).toBeNull();
    });

    it("覚えた結果は本譜が変わったときだけ作り直す", () => {
        const preview = createStudyPreviewCache(2);
        const doc = tree(["7g7f", "3c3d"]);
        const first = preview("a", doc);
        expect(preview("a", tree(["7g7f", "3c3d"], ["2g2f"]))).toBe(first);
        const longer = preview("a", tree(["7g7f", "3c3d", "2g2f"]));
        expect(longer).not.toBe(first);
        expect(longer?.plies).toBe(3);
    });
});
