import { applyStudyOps, buildStudyLayerSpec, studyLayerId } from "@shogi/app-core";
import { describe, expect, it } from "vitest";
import { cp, createTestStudy, putScoreOp, TEST_LAYER_ID } from "./study-test-support";
import { hiddenStudyPassBranches, visibleStudyTree } from "./studyPassVisibility";
import { deriveStudyPositionInsights } from "./studyPositionInsights";
import { buildStudyViewTree } from "./studyView";

const spec = (nnue: { sha256: string; fvScale: number } | null, timeMs: number) =>
    buildStudyLayerSpec({
        engine: { kind: "wasm", name: "rshogi", version: "0.8.1" },
        appVersion: "0.0.0",
        nnue,
        limits: { timeMs, depth: 64 },
        multiPv: 3,
    });
const SAME_AI_ID = studyLayerId(spec({ sha256: "a".repeat(64), fvScale: 24 }, 10_000));
const OTHER_AI_SPEC = spec(null, 10_000);
const OTHER_AI_ID = studyLayerId(OTHER_AI_SPEC);

describe("局面ごとの表示結果", () => {
    it.each([false, true])("パス表示 %s のとき、表示する局面の結果だけを検出する", (enabled) => {
        const { doc, ids } = createTestStudy([]);
        const branched = applyStudyOps(doc, [
            { type: "addMoves", parentId: ids[0], moves: ["pass", "3c3d"] },
        ]);
        const pass = branched.tree.nodes[ids[0]].children[1];
        const analyzed = applyStudyOps(branched, [putScoreOp(pass, cp(10))]);
        const tree = visibleStudyTree(
            buildStudyViewTree(analyzed, null).tree,
            hiddenStudyPassBranches(analyzed.tree, enabled).ancestors,
        );
        expect(
            deriveStudyPositionInsights({
                doc: analyzed,
                visibleNodes: tree.nodes,
                currentNodeId: ids[0],
                displayLayerId: TEST_LAYER_ID,
            }),
        ).toMatchObject({ hasResults: enabled });
    });
    it("表示する AI の結果のない局面を別の AI の読みで埋めない", () => {
        const { doc, ids } = createTestStudy([cp(30), cp(40), cp(20), cp(10), null]);
        const withOther = applyStudyOps(doc, [
            { type: "ensureLayer", spec: OTHER_AI_SPEC, display: { label: "別の AI" } },
            putScoreOp(ids[4], cp(555), { layerId: OTHER_AI_ID, depth: 20 }),
            putScoreOp(ids[3], cp(777), { layerId: OTHER_AI_ID, depth: 40 }),
        ]);
        const view = deriveStudyPositionInsights({
            doc: withOther,
            displayLayerId: TEST_LAYER_ID,
            currentNodeId: ids[4],
        });
        expect(view.positionResult).toBeNull();
        expect(view.results.get(ids[3])?.result.depth).toBe(15);
        expect(view.results.size).toBe(4);
        expect(view.highlights).toEqual([]);
    });

    it("悪手の判定と候補手に同じ AI の最も深い結果を使う", () => {
        const { doc, ids } = createTestStudy([cp(0), cp(0), null, null, null]);
        const withRead = applyStudyOps(doc, [
            {
                type: "ensureLayer",
                spec: spec({ sha256: "a".repeat(64), fvScale: 24 }, 10_000),
                display: { label: "RAMU" },
            },
            putScoreOp(ids[1], cp(-2000), { layerId: SAME_AI_ID, depth: 25 }),
            putScoreOp(ids[2], cp(-2000), { layerId: SAME_AI_ID, depth: 25 }),
        ]);
        const view = deriveStudyPositionInsights({
            doc: withRead,
            displayLayerId: TEST_LAYER_ID,
            currentNodeId: ids[1],
        });
        expect(view.positionResult?.layer.id).toBe(SAME_AI_ID);
        expect(view.highlights).toMatchObject([
            { nodeId: ids[1], kind: "blunder", scoreAfter: cp(-2000) },
        ]);
        expect(view.results.size).toBe(3);
    });

    it("長い設定でも浅い結果は候補手と悪手の判定に使わず、深く読めた局面だけを更新する", () => {
        const { doc, ids } = createTestStudy([cp(0), cp(-2000)]);
        const deep = applyStudyOps(doc, [
            {
                type: "ensureLayer",
                spec: spec({ sha256: "a".repeat(64), fvScale: 24 }, 10_000),
                display: { label: "RAMU" },
            },
            putScoreOp(ids[0], cp(900), { layerId: SAME_AI_ID, depth: 10 }),
            putScoreOp(ids[1], cp(10), { layerId: SAME_AI_ID, depth: 25 }),
        ]);
        const insights = deriveStudyPositionInsights({
            doc: deep,
            displayLayerId: TEST_LAYER_ID,
            currentNodeId: ids[0],
        });
        expect(insights.positionResult?.layer.id).toBe(TEST_LAYER_ID);
        expect(insights.results.get(ids[1])?.layer.id).toBe(SAME_AI_ID);
        expect(insights.highlights).toEqual([]);
    });
});
