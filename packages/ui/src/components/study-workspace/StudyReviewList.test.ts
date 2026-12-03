import { applyStudyOps, buildStudyLayerSpec, studyLayerId } from "@shogi/app-core";
import { describe, expect, it } from "vitest";
import { buildStudyReviewItems } from "./StudyReviewList";
import { cp, createTestStudy, putScoreOp, TEST_LAYER_ID } from "./study-test-support";
import { deriveStudyPositionInsights } from "./studyPositionInsights";
import { buildStudyStructureTree, studyDisplayResults } from "./studyView";

const DEEP_SPEC = buildStudyLayerSpec({
    engine: { kind: "wasm", name: "rshogi", version: "0.8.1" },
    appVersion: "0.0.0",
    nnue: { sha256: "a".repeat(64), fvScale: 24 },
    limits: { timeMs: 10_000, depth: 64 },
    multiPv: 1,
});
const DEEP_LAYER_ID = studyLayerId(DEEP_SPEC);

describe("buildStudyReviewItems", () => {
    it("親局面を読んでいる間は途中の候補の 1 位を最善手に使う", () => {
        const { doc, ids } = createTestStudy([cp(0), cp(50), cp(1500)]);
        const nodeId = ids[1];
        const items = buildStudyReviewItems({
            doc,
            tree: buildStudyStructureTree(doc).tree,
            line: ids,
            visibleMainLine: null,
            ...deriveStudyPositionInsights({
                doc,
                currentNodeId: nodeId,
                results: studyDisplayResults(doc, TEST_LAYER_ID),
                live: { nodeId, result: putScoreOp(nodeId, cp(50), { pv: ["8c8d"] }).result },
            }),
        });
        expect(items.find((item) => item.ply === 2)?.bestLabel).toContain("8四歩");
    });

    it("悪手には 1 手前の局面の最善手を添え、コメントだけの手も手順の順に並べる", () => {
        const base = createTestStudy([cp(0), cp(50), cp(1500), cp(1500), cp(1500)]);
        // 2 手目（☖3四歩）の前の局面では ☖8四歩 が最善。
        const doc = applyStudyOps(base.doc, [
            putScoreOp(base.ids[1], cp(50), { pv: ["8c8d"], depth: 20 }),
            { type: "setComment", nodeId: base.ids[4], value: "ここを考える" },
        ]);
        const tree = buildStudyStructureTree(doc).tree;
        const items = buildStudyReviewItems({
            doc,
            tree,
            line: base.ids,
            visibleMainLine: null,
            ...deriveStudyPositionInsights({
                doc,
                currentNodeId: base.ids[2],
                results: studyDisplayResults(doc, TEST_LAYER_ID),
            }),
        });

        expect(
            items.map(({ ply, kind, bestLabel, comment }) => ({ ply, kind, bestLabel, comment })),
        ).toEqual([
            { ply: 2, kind: "blunder", bestLabel: expect.stringContaining("8四歩"), comment: "" },
            { ply: 4, kind: null, bestLabel: null, comment: "ここを考える" },
        ]);
    });

    it("変化のパスで始まる最善手は、パスを表示するときだけ添える", () => {
        const base = createTestStudy([cp(0), cp(50), cp(1500), cp(1500), cp(1500)]);
        const doc = applyStudyOps(base.doc, [
            putScoreOp(base.ids[1], cp(50), { pv: ["pass"], depth: 20 }),
        ]);
        const options = {
            doc,
            tree: buildStudyStructureTree(doc).tree,
            line: base.ids,
            ...deriveStudyPositionInsights({
                doc,
                currentNodeId: base.ids[2],
                results: studyDisplayResults(doc, TEST_LAYER_ID),
            }),
        };
        expect(
            buildStudyReviewItems({ ...options, visibleMainLine: new Set(base.ids) })[0].bestLabel,
        ).toBeNull();
        expect(buildStudyReviewItems({ ...options, visibleMainLine: null })[0].bestLabel).toContain(
            "パス",
        );
    });

    it("指した手が最善と同じなら最善手を添えない", () => {
        const base = createTestStudy([cp(0), cp(50), cp(1500), cp(1500), cp(1500)]);
        const doc = applyStudyOps(base.doc, [
            putScoreOp(base.ids[1], cp(50), { pv: ["3c3d"], depth: 20 }),
        ]);
        const items = buildStudyReviewItems({
            doc,
            tree: buildStudyStructureTree(doc).tree,
            line: base.ids,
            visibleMainLine: null,
            ...deriveStudyPositionInsights({
                doc,
                currentNodeId: base.ids[2],
                results: studyDisplayResults(doc, TEST_LAYER_ID),
            }),
        });

        expect(items.find((item) => item.ply === 2)?.bestLabel).toBeNull();
    });

    it("悪手の最善手には、前の局面で最も深く読んだ結果の候補を使う", () => {
        const base = createTestStudy([cp(0), cp(50), cp(1500), cp(1500), cp(1500)]);
        const doc = applyStudyOps(base.doc, [
            putScoreOp(base.ids[1], cp(50), { pv: ["8c8d"], depth: 20 }),
            { type: "ensureLayer", spec: DEEP_SPEC, display: { label: "RAMU・10 秒" } },
            putScoreOp(base.ids[1], cp(50), { layerId: DEEP_LAYER_ID, pv: ["4c4d"], depth: 30 }),
            putScoreOp(base.ids[2], cp(1500), { layerId: DEEP_LAYER_ID, depth: 30 }),
        ]);
        const items = buildStudyReviewItems({
            doc,
            tree: buildStudyStructureTree(doc).tree,
            line: base.ids,
            ...deriveStudyPositionInsights({
                doc,
                currentNodeId: base.ids[2],
                results: studyDisplayResults(doc, TEST_LAYER_ID),
            }),
            visibleMainLine: null,
        });

        expect(items.find((item) => item.ply === 2)?.bestLabel).toContain("4四歩");
    });
});
