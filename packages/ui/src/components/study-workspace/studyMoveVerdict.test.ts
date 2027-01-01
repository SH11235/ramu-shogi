import { applyStudyOps, createStudyDocumentFromMoves } from "@shogi/app-core";
import { describe, expect, it } from "vitest";
import type { StudyReviewItem } from "./StudyReviewList";
import {
    cp,
    createTestStudy,
    putScoreOp,
    TEST_LAYER_ID,
    TEST_LAYER_SPEC,
} from "./study-test-support";
import { countStudyVerdicts, nextStudyVerdictItem, studyMoveVerdict } from "./studyMoveVerdict";
import { deriveStudyPositionInsights } from "./studyPositionInsights";
import { buildStudyStructureTree, studyDisplayResults } from "./studyView";

/** 開始局面 +0、1 手目 +20（最善は ☖8四歩）、2 手目 ☖3四歩 は `after`。 */
const verdictAfter = (after: number | null, best: string[] = ["8c8d", "2g2f"]) => {
    const { doc, ids } = createTestStudy([cp(0), cp(20), after === null ? null : cp(after)]);
    const analyzed = applyStudyOps(doc, [putScoreOp(ids[1], cp(20), { pv: best, depth: 20 })]);
    const results = studyDisplayResults(
        analyzed,
        TEST_LAYER_ID,
        buildStudyStructureTree(analyzed).tree,
    );
    const { highlightKinds } = deriveStudyPositionInsights({
        doc: analyzed,
        currentNodeId: ids[2],
        results,
    });
    return {
        ids,
        verdict: studyMoveVerdict({
            tree: buildStudyStructureTree(analyzed).tree,
            nodeId: ids[2],
            results,
            highlightKinds,
            visibleMainLine: null,
        }),
    };
};

describe("studyMoveVerdict", () => {
    it("悪手には 1 手前の局面の最善手と、その読み筋・矢印を添える", () => {
        const { verdict, ids } = verdictAfter(900);
        expect(verdict?.kind).toBe("blunder");
        expect(verdict?.moveLabel).toContain("3四歩");
        expect(verdict?.best).toMatchObject({
            nodeId: ids[1],
            usi: "8c8d",
            pv: ["8c8d", "2g2f"],
            score: cp(20),
            arrow: { from: "8c", to: "8d", side: "gote", emphasis: "review" },
        });
    });

    it("落差が小さければ判定を付けず、最善手だけを添える", () => {
        const { verdict } = verdictAfter(60);
        expect(verdict?.kind).toBeNull();
        expect(verdict?.best?.usi).toBe("8c8d");
    });

    it("最善手を指したら最善手とし、代わりの手は出さない", () => {
        const { verdict } = verdictAfter(30, ["3c3d"]);
        expect(verdict).toMatchObject({ kind: "best", best: null });
    });

    it("この局面が未解析・1 手前の読み筋が無いときは、判定を出さない", () => {
        expect(verdictAfter(null).verdict).toBeNull();
        expect(verdictAfter(60, []).verdict).toBeNull();
    });
});

describe("パスの判定", () => {
    it("2 回目からのパスは、悪手と数えるので判定と最善手を出す。最初のパスには出さない", () => {
        const doc = createStudyDocumentFromMoves({
            id: "44444444-4444-4444-8444-444444444444",
            title: "パス",
            origin: { kind: "paste", ref: null },
            startSfen: "startpos",
            moves: ["7g7f", "pass", "2g2f", "pass"],
        });
        const { tree } = buildStudyStructureTree(doc);
        const ids = [...tree.nodes.keys()].sort(
            (a, b) => (tree.nodes.get(a)?.ply ?? 0) - (tree.nodes.get(b)?.ply ?? 0),
        );
        const analyzed = applyStudyOps(doc, [
            { type: "ensureLayer", spec: TEST_LAYER_SPEC, display: { label: "テスト" } },
            ...[0, 0, 2000, 0, 2000].map((value, index) =>
                putScoreOp(ids[index], cp(value), { pv: index % 2 ? ["8c8d"] : [] }),
            ),
        ]);
        const results = studyDisplayResults(
            analyzed,
            TEST_LAYER_ID,
            buildStudyStructureTree(analyzed).tree,
        );
        const { highlightKinds } = deriveStudyPositionInsights({
            doc: analyzed,
            currentNodeId: ids[4],
            results,
        });
        const verdictOf = (nodeId: string) =>
            studyMoveVerdict({ tree, nodeId, results, highlightKinds, visibleMainLine: null });
        expect(verdictOf(ids[2])).toBeNull();
        expect(verdictOf(ids[4])).toMatchObject({ kind: "blunder", best: { usi: "8c8d" } });
    });
});

describe("先手・後手ごとの件数", () => {
    const item = (
        ply: number,
        mover: "sente" | "gote",
        kind: StudyReviewItem["kind"],
    ): StudyReviewItem => ({
        nodeId: `n${ply}`,
        ply,
        moveLabel: "",
        mover,
        kind,
        bestLabel: null,
        comment: "",
    });
    const items = [
        item(3, "sente", "dubious"),
        item(8, "gote", "blunder"),
        item(9, "sente", null),
        item(11, "sente", "dubious"),
    ];

    it("コメントだけの手は数えない", () => {
        expect(countStudyVerdicts(items)).toEqual({
            sente: { dubious: 2, blunder: 0 },
            gote: { dubious: 0, blunder: 1 },
        });
    });

    it("いまの局面より先の手へ移り、最後の次は最初へ戻る", () => {
        const next = (ply: number) => nextStudyVerdictItem(items, "sente", "dubious", ply)?.ply;
        expect(next(0)).toBe(3);
        expect(next(3)).toBe(11);
        expect(next(11)).toBe(3);
        expect(nextStudyVerdictItem(items, "gote", "dubious", 0)).toBeUndefined();
    });
});
