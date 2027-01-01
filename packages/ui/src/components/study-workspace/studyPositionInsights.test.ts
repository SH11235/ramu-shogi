import {
    applyStudyOps,
    buildStudyLayerSpec,
    createStudyLayerRef,
    studyLayerId,
} from "@shogi/app-core";
import { describe, expect, it } from "vitest";
import { cp, createTestStudy, putScoreOp, TEST_LAYER_ID } from "./study-test-support";
import { hiddenStudyPassBranches, visibleStudyTree } from "./studyPassVisibility";
import { deriveStudyPositionInsights, deriveStudyVisibleReading } from "./studyPositionInsights";
import { buildStudyStructureTree, buildStudyViewTree, studyDisplayResults } from "./studyView";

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
    it.each([
        { saved: 0, preview: -2000, marked: true },
        { saved: -2000, preview: 0, marked: false },
    ])(
        "保存値 $saved を途中の値 $preview で表示すると悪手の印は $marked",
        ({ saved, preview, marked }) => {
            const { doc, ids } = createTestStudy([cp(0), cp(saved)]);
            const nodeId = ids[1];
            const results = studyDisplayResults(
                doc,
                TEST_LAYER_ID,
                buildStudyStructureTree(doc).tree,
            );
            const record = results.get(nodeId);
            const view = deriveStudyPositionInsights({
                doc,
                results,
                currentNodeId: nodeId,
                live: { nodeId, result: putScoreOp(nodeId, cp(preview)).result },
            });
            expect(view.highlights.map((highlight) => highlight.nodeId)).toEqual(
                marked ? [nodeId] : [],
            );
            expect(view.highlightKinds.get(nodeId)).toBe(marked ? "blunder" : undefined);
            expect(view.positionResult).toBe(record);
            expect(results.get(nodeId)).toBe(record);
        },
    );

    it("途中の値だけがある局面は保存結果に数えない", () => {
        const { doc, ids } = createTestStudy();
        const nodeId = ids[1];
        const view = deriveStudyPositionInsights({
            doc,
            results: studyDisplayResults(doc, null, buildStudyStructureTree(doc).tree),
            currentNodeId: nodeId,
            live: { nodeId, result: putScoreOp(nodeId, cp(50)).result },
        });
        expect(view.hasResults).toBe(false);
        expect(view.shownResults.has(nodeId)).toBe(true);
        expect(view.positionResult).toBeNull();
        expect(view.results.size).toBe(0);
    });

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
                results: studyDisplayResults(
                    analyzed,
                    TEST_LAYER_ID,
                    buildStudyStructureTree(analyzed).tree,
                ),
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
            results: studyDisplayResults(
                withOther,
                TEST_LAYER_ID,
                buildStudyStructureTree(withOther).tree,
            ),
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
            results: studyDisplayResults(
                withRead,
                TEST_LAYER_ID,
                buildStudyStructureTree(withRead).tree,
            ),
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
            results: studyDisplayResults(deep, TEST_LAYER_ID, buildStudyStructureTree(deep).tree),
            currentNodeId: ids[0],
        });
        expect(insights.positionResult?.layer.id).toBe(TEST_LAYER_ID);
        expect(insights.results.get(ids[1])?.layer.id).toBe(SAME_AI_ID);
        expect(insights.highlights).toEqual([]);
    });
});

describe("解析の途中経過を表示対象に合わせる", () => {
    const fixture = () => {
        const { doc, ids } = createTestStudy([cp(100)]);
        const same = spec({ sha256: "a".repeat(64), fvScale: 24 }, 10_000);
        const [displayLayer] = doc.layers;
        if (!displayLayer) throw new Error("Missing fixture layer");
        return {
            nodeId: ids[0],
            displayLayer,
            sameAi: createStudyLayerRef(same, { label: "同じ AI" }, "read"),
            otherAi: createStudyLayerRef(OTHER_AI_SPEC, { label: "別の AI" }, "read"),
            results: studyDisplayResults(doc, TEST_LAYER_ID, buildStudyStructureTree(doc).tree),
        };
    };

    it.each([10, 15, 25])("保存済みの深さ15に対し現在の深さ%sを判定する", (depth) => {
        const { nodeId, displayLayer, sameAi, results } = fixture();
        const stored = results.get(nodeId)?.result;
        if (!stored) throw new Error("Missing saved fixture");
        const preview = { ...stored, runId: "run2", depth };
        const live = { nodeId, depth, startedAt: 0, preview, layer: sameAi };
        const view = deriveStudyVisibleReading({
            displayLayer,
            results,
            live,
            isSelectedAi: () => false,
        });
        expect(view.displayLive).toBe(live);
        expect(view.displayedAi).toBe(displayLayer);
        expect(view.livePreview).toBe(depth >= 15 ? preview : null);
        expect(view.liveRead).toEqual(depth >= 15 ? { nodeId, result: preview } : null);
        expect(results.get(nodeId)?.result.depth).toBe(15);
    });

    it("今の読みの途中を保存した結果が時間で勝っていても、今の読みを出し続ける", () => {
        const { nodeId, displayLayer, sameAi, results } = fixture();
        const stored = results.get(nodeId)?.result;
        if (!stored) throw new Error("Missing saved fixture");
        const preview = { ...stored, timeMs: 1 };
        const saved = new Map(results);
        saved.set(nodeId, { layer: displayLayer, result: { ...stored, timeMs: 60_000 } });
        const view = deriveStudyVisibleReading({
            displayLayer,
            results: saved,
            live: { nodeId, depth: stored.depth, startedAt: 0, preview, layer: sameAi },
            isSelectedAi: () => false,
        });
        expect(view.livePreview).toBe(preview);
    });

    it("深くても別AIの探索を表示対象に混ぜない", () => {
        const { nodeId, displayLayer, results, otherAi } = fixture();
        const preview = putScoreOp(nodeId, cp(-200), { depth: 50 }).result;
        const live = { nodeId, depth: 50, startedAt: 0, preview, layer: otherAi };
        const view = deriveStudyVisibleReading({
            displayLayer,
            results,
            live,
            isSelectedAi: () => true,
        });
        expect(view.displayLive).toBeUndefined();
        expect(view.liveRead).toBeNull();
    });

    it.each([false, true])("探索層の確定前は、表示層が選択中のAIかを見る (%s)", (selected) => {
        const { nodeId, displayLayer, results } = fixture();
        const live = { nodeId, depth: 20, startedAt: 0, preview: null };
        const view = deriveStudyVisibleReading({
            displayLayer,
            results,
            live,
            isSelectedAi: (layer) => layer === displayLayer && selected,
        });
        expect(view.displayLive).toBe(selected ? live : undefined);
        expect(view.liveRead).toBeNull();
    });

    it.each([false, true])(
        "表示層の指定がなければ、探索層が選択中のAIかを見る (%s)",
        (selected) => {
            const { nodeId, sameAi } = fixture();
            const preview = putScoreOp(nodeId, cp(50)).result;
            const live = { nodeId, depth: 15, startedAt: 0, preview, layer: sameAi };
            const view = deriveStudyVisibleReading({
                results: new Map(),
                live,
                isSelectedAi: (layer) => layer === sameAi && selected,
            });
            expect(view.displayedAi).toBe(selected ? sameAi : undefined);
            expect(view.liveRead).toEqual(selected ? { nodeId, result: preview } : null);
        },
    );
});
