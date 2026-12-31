import {
    applyStudyOps,
    buildStudyLayerSpec,
    createStudyDocumentFromMoves,
    STUDY_HIRATE_SFEN,
    studyChildNodeId,
    studyLayerId,
} from "@shogi/app-core";
import { render, screen, within } from "@testing-library/react";
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { buildStudyEvalGraph } from "./StudyEvalGraphPanel";
import { buildStudyReviewItems, StudyReviewList } from "./StudyReviewList";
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
                results: studyDisplayResults(doc, TEST_LAYER_ID, buildStudyStructureTree(doc).tree),
                live: { nodeId, result: putScoreOp(nodeId, cp(50), { pv: ["8c8d"] }).result },
            }),
        });
        expect(items.find((item) => item.ply === 2)?.bestLabel).toContain("8四歩");
    });

    it("同じ手数に別の枝があっても表示中の手だけを一覧とグラフに載せる", () => {
        const { doc: base, ids } = createTestStudy([cp(0), cp(50), cp(1500), cp(1500), cp(1500)]);
        const branch = studyChildNodeId(ids[1], "8c8d");
        const doc = applyStudyOps(base, [
            { type: "addMoves", parentId: ids[1], moves: ["8c8d"] },
            putScoreOp(branch, cp(1500)),
        ]);
        const tree = buildStudyStructureTree(doc).tree;
        const insights = deriveStudyPositionInsights({
            doc,
            currentNodeId: branch,
            results: studyDisplayResults(doc, TEST_LAYER_ID, buildStudyStructureTree(doc).tree),
        });
        expect(insights.highlights.filter((h) => h.ply === 2 && h.kind)).toHaveLength(2);
        for (const id of [ids[2], branch]) {
            const options = {
                doc,
                tree,
                line: id === branch ? [ids[0], ids[1], branch] : ids,
                ...insights,
            };
            const items = buildStudyReviewItems({ ...options, visibleMainLine: null });
            expect(items.map((item) => item.nodeId)).toEqual([id]);
            const graph = buildStudyEvalGraph({
                ...options,
                primaryChoice: null,
                liveRead: null,
                currentResult: null,
            });
            expect(graph.markers).toHaveLength(1);
            expect(graph.markers[0].ply).toBe(2);
            expect(graph.markers[0].label).toContain(items[0].moveLabel);
        }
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
                results: studyDisplayResults(doc, TEST_LAYER_ID, buildStudyStructureTree(doc).tree),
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
                results: studyDisplayResults(doc, TEST_LAYER_ID, buildStudyStructureTree(doc).tree),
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
                results: studyDisplayResults(doc, TEST_LAYER_ID, buildStudyStructureTree(doc).tree),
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
                results: studyDisplayResults(doc, TEST_LAYER_ID, buildStudyStructureTree(doc).tree),
            }),
            visibleMainLine: null,
        });

        expect(items.find((item) => item.ply === 2)?.bestLabel).toContain("4四歩");
    });
});

describe("StudyReviewList の読み上げ", () => {
    it("先手と後手の悪手を手番の名前で区別でき、開始局面に手番を足さない", () => {
        const { doc: base, ids } = createTestStudy([cp(1200), cp(-1200), cp(1200)]);
        const doc = applyStudyOps(base, [
            { type: "setComment", nodeId: ids[0], value: "開始局面のメモ" },
        ]);
        const items = buildStudyReviewItems({
            doc,
            tree: buildStudyStructureTree(doc).tree,
            line: ids,
            visibleMainLine: null,
            ...deriveStudyPositionInsights({
                doc,
                currentNodeId: ids[1],
                results: studyDisplayResults(doc, TEST_LAYER_ID, buildStudyStructureTree(doc).tree),
            }),
        });
        expect(items.slice(1).map((item) => item.kind)).toEqual(["blunder", "blunder"]);

        render(
            createElement(StudyReviewList, {
                items,
                currentNodeId: ids[1],
                hasResults: true,
                unanalyzedCount: 0,
                onSelect: () => {},
            }),
        );

        const list = within(screen.getByRole("list"));
        const start = list.getByRole("button", { name: /開始局面のメモ/ });
        const sente = list.getByRole("button", { name: /悪手.*先手.*7六歩/ });
        const gote = list.getByRole("button", { name: /悪手.*後手.*3四歩/ });
        expect(start.textContent).not.toMatch(/先手|後手/);
        expect(sente.getAttribute("aria-current")).toBe("step");
        expect(gote.getAttribute("aria-current")).toBeNull();
        for (const item of items.slice(1)) {
            expect(list.getByText(item.moveLabel).getAttribute("aria-hidden")).toBe("true");
        }
    });

    it("後手番から始まる局面も親の局面から手番を得る", () => {
        const base = createStudyDocumentFromMoves({
            id: "11111111-1111-4111-8111-111111111111",
            title: "後手番からの研究",
            origin: { kind: "paste", ref: null },
            startSfen: STUDY_HIRATE_SFEN.replace(" b ", " w "),
            moves: ["3c3d", "7g7f"],
        });
        const rootId = base.tree.rootId;
        const first = base.tree.nodes[rootId].children[0];
        const ids = [rootId, first, base.tree.nodes[first].children[0]];
        const doc = applyStudyOps(
            base,
            ids.map((nodeId) => ({ type: "setComment", nodeId, value: "確認" })),
        );
        const items = buildStudyReviewItems({
            doc,
            tree: buildStudyStructureTree(doc).tree,
            line: ids,
            visibleMainLine: null,
            ...deriveStudyPositionInsights({
                doc,
                currentNodeId: ids[0],
                results: new Map(),
            }),
        });

        expect(items.map((item) => item.mover)).toEqual([null, "gote", "sente"]);
    });

    it.each([
        [null, "☗7六歩", "☗7六歩"],
        ["sente", "先手 7六歩", "先手 7六歩"],
        ["gote", "☗7六歩", "☗7六歩"],
    ] as const)("不明な手番や名前で読める表記は変えない (%s)", (mover, moveLabel, expected) => {
        render(
            createElement(StudyReviewList, {
                items: [
                    {
                        nodeId: "a",
                        ply: 7,
                        mover,
                        moveLabel,
                        kind: null,
                        bestLabel: null,
                        comment: "",
                    },
                ],
                currentNodeId: "a",
                hasResults: true,
                unanalyzedCount: 0,
                onSelect: () => {},
            }),
        );
        expect(screen.getByRole("button", { name: `コメント 7 ${expected}` })).toBeTruthy();
    });
});
