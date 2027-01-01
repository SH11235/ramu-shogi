import { describe, expect, it } from "vitest";
import {
    buildStudyLayerDisplay,
    buildStudyLayerRefFromNnue,
    buildStudyLayerSpec,
    createStudyAnalysisCollector,
    createStudyLayerRef,
    STUDY_ALTERNATIVE_PV_LENGTH,
} from "./analysis";
import { studyLayerId } from "./ids";

describe("createStudyAnalysisCollector", () => {
    it("候補ごとに最後の情報を採り、手番で先手視点に直し、統計を残す", () => {
        const collector = createStudyAnalysisCollector({
            runId: "9d6783f2-d773-4572-ae4e-bd463bf8f816",
            sideToMove: "gote",
            execution: { threads: 1, parallelWorkers: 4 },
        });
        collector.push({ depth: 10, scoreCp: 50, multipv: 1, pv: ["3c3d"], nodes: 1000 });
        collector.push({ depth: 10, scoreCp: 20, multipv: 2, pv: ["8c8d"], nodes: 1500 });
        // 評価値の無い情報（nps だけなど）は候補にしないが、統計は取り込む。
        collector.push({ nodes: 2000, timeMs: 500 });
        collector.push({
            depth: 15,
            seldepth: 22,
            scoreCp: -120,
            multipv: 1,
            pv: ["3c3d", "2g2f"],
            nodes: 123_456,
            timeMs: 1002,
        });
        collector.push({ depth: 14, scoreMate: 5, multipv: 2, pv: ["8c8d"] });

        expect(collector.finish("completed")).toEqual({
            runId: "9d6783f2-d773-4572-ae4e-bd463bf8f816",
            completion: "completed",
            depth: 15,
            nodes: 123_456,
            timeMs: 1002,
            execution: { threads: 1, hashMb: null, parallelWorkers: 4 },
            candidates: [
                {
                    rank: 1,
                    // 後手番の局面で手番側 -120 = 先手視点 +120。
                    score: { kind: "cp", value: 120 },
                    depth: 15,
                    seldepth: 22,
                    pv: ["3c3d", "2g2f"],
                },
                {
                    rank: 2,
                    // 後手番の局面で手番側の勝ちの詰み = 後手の勝ち。
                    score: { kind: "mate", winner: "gote", plies: 5 },
                    depth: 14,
                    seldepth: null,
                    pv: ["8c8d"],
                },
            ],
        });
    });

    it("最善候補が無ければ結果なし。取れない値は null / 0", () => {
        const empty = createStudyAnalysisCollector({ runId: "run", sideToMove: "sente" });
        empty.push({ nodes: 100 });
        empty.push({ depth: 3, scoreCp: 10, multipv: 2 });
        expect(empty.finish("completed")).toBeNull();

        const minimal = createStudyAnalysisCollector({ runId: "run", sideToMove: "sente" });
        minimal.push({ scoreCp: 10 });
        expect(minimal.finish("aborted")).toEqual({
            runId: "run",
            completion: "aborted",
            depth: 0,
            nodes: null,
            timeMs: null,
            execution: { threads: null, hashMb: null, parallelWorkers: null },
            candidates: [
                { rank: 1, score: { kind: "cp", value: 10 }, depth: 0, seldepth: null, pv: [] },
            ],
        });
    });

    it("最初の深さを読み終える前に止まった点数は、評価値として残さない", () => {
        const unset = { depth: 0, scoreCp: -32_001, pv: ["7g7f"], nodes: 40 };
        const empty = createStudyAnalysisCollector({ runId: "run", sideToMove: "gote" });
        empty.push(unset);
        expect(empty.finish("completed")).toBeNull();

        const read = createStudyAnalysisCollector({ runId: "run", sideToMove: "gote" });
        read.push({ depth: 5, scoreCp: 30, pv: ["3c3d"], nodes: 20 });
        read.push(unset);
        expect(read.finish("completed")).toMatchObject({
            depth: 5,
            nodes: 40,
            candidates: [{ score: { kind: "cp", value: -30 }, depth: 5, pv: ["3c3d"] }],
        });
    });

    it("読み筋は上限で切り、上限を超える順位の候補は捨てる。読み筋の無い更新では前の読み筋を保つ", () => {
        const collector = createStudyAnalysisCollector({ runId: "run", sideToMove: "sente" });
        collector.push({ depth: 5, scoreCp: 1, pv: Array.from({ length: 50 }, () => "7g7f") });
        collector.push({ depth: 6, scoreCp: 2 });
        collector.push({ depth: 6, scoreCp: 3, multipv: 6, pv: ["2g2f"] });
        const result = collector.finish("completed");
        expect(result?.candidates).toHaveLength(1);
        expect(result?.candidates[0]).toMatchObject({ depth: 6, score: { kind: "cp", value: 2 } });
        expect(result?.candidates[0].pv).toHaveLength(40);
    });

    it("2 位以下の候補の読み筋は 12 手で切る（1 位は 40 手のまま）", () => {
        const collector = createStudyAnalysisCollector({ runId: "run", sideToMove: "sente" });
        const longPv = (move: string) => [move, ...Array.from({ length: 49 }, () => "8c8d")];
        collector.push({ depth: 8, scoreCp: 30, multipv: 1, pv: longPv("7g7f") });
        collector.push({ depth: 8, scoreCp: 10, multipv: 2, pv: longPv("2g2f") });
        collector.push({ depth: 8, scoreCp: -5, multipv: 3, pv: longPv("5g5f").slice(0, 5) });
        const result = collector.finish("completed");
        expect(STUDY_ALTERNATIVE_PV_LENGTH).toBe(12);
        expect(result?.candidates.map((candidate) => candidate.pv.length)).toEqual([40, 12, 5]);
    });

    it("次の深さの本が揃う前は、届いた本を上に、残りを前の深さの並びで続け、同じ手を 2 行に出さない", () => {
        const collector = createStudyAnalysisCollector({ runId: "run", sideToMove: "sente" });
        collector.push({ depth: 44, scoreCp: 45, multipv: 1, pv: ["7g7f", "3c3d"] });
        collector.push({ depth: 44, scoreCp: 38, multipv: 2, pv: ["2g2f", "8c8d"] });
        collector.push({ depth: 44, scoreCp: 12, multipv: 3, pv: ["5g5f", "8c8d"] });
        collector.push({ depth: 45, scoreCp: 52, multipv: 1, pv: ["2g2f", "8c8d"] });
        const lines = (completion: "aborted" | "completed") =>
            collector
                .finish(completion)
                ?.candidates.map(({ rank, depth, pv }) => [rank, depth, pv[0]]);
        expect(collector.finish("aborted")?.depth).toBe(45);
        expect(lines("aborted")).toEqual([
            [1, 45, "2g2f"],
            [2, 44, "7g7f"],
            [3, 44, "5g5f"],
        ]);

        collector.push({ depth: 45, scoreCp: 52, multipv: 1, pv: ["2g2f", "8c8d"] });
        collector.push({ depth: 45, scoreCp: 41, multipv: 2, pv: ["7g7f", "3c3d"] });
        expect(lines("aborted")).toEqual([
            [1, 45, "2g2f"],
            [2, 45, "7g7f"],
            [3, 44, "5g5f"],
        ]);

        collector.push({ depth: 45, scoreCp: 9, multipv: 3, pv: ["5g5f", "8c8d"] });
        // 次の深さの 1 本目は、揃った深さ 45 の並びの上に載る。
        collector.push({ depth: 46, scoreCp: 60, multipv: 1, pv: ["5g5f", "8c8d"] });
        expect(lines("completed")).toEqual([
            [1, 46, "5g5f"],
            [2, 45, "2g2f"],
            [3, 45, "7g7f"],
        ]);
    });

    it("次の深さの 2 本目が 1 本目より先に届いたら、1 本目が届くまで前の深さの並びのまま", () => {
        const collector = createStudyAnalysisCollector({ runId: "run", sideToMove: "sente" });
        collector.push({ depth: 44, scoreCp: 45, multipv: 1, pv: ["7g7f"] });
        collector.push({ depth: 44, scoreCp: 38, multipv: 2, pv: ["2g2f"] });
        collector.push({ depth: 44, scoreCp: 12, multipv: 3, pv: ["5g5f"] });
        collector.push({ depth: 45, scoreCp: 41, multipv: 2, pv: ["7g7f"] });
        const lines = () =>
            collector.finish("aborted")?.candidates.map(({ depth, pv }) => [depth, pv[0]]);
        expect(lines()).toEqual([
            [44, "7g7f"],
            [44, "2g2f"],
            [44, "5g5f"],
        ]);
        collector.push({ depth: 45, scoreCp: 52, multipv: 1, pv: ["2g2f"] });
        expect(lines()).toEqual([
            [45, "2g2f"],
            [45, "7g7f"],
            [44, "5g5f"],
        ]);
    });

    it("読み筋の無い更新で、いまの深さの別の本と同じ手を引き継がない。繰り下げた本の読み筋は短く切る", () => {
        const collector = createStudyAnalysisCollector({ runId: "run", sideToMove: "sente" });
        const longPv = (move: string) => [move, ...Array.from({ length: 39 }, () => "8c8d")];
        collector.push({ depth: 10, scoreCp: 45, multipv: 1, pv: longPv("7g7f") });
        collector.push({ depth: 10, scoreCp: 38, multipv: 2, pv: ["2g2f"] });
        collector.push({ depth: 11, scoreCp: 52, multipv: 1, pv: ["2g2f"] });
        const demoted = collector.finish("aborted")?.candidates[1];
        expect(demoted?.pv[0]).toBe("7g7f");
        expect(demoted?.pv).toHaveLength(STUDY_ALTERNATIVE_PV_LENGTH);
        collector.push({ depth: 11, scoreCp: 30, multipv: 2 });
        const result = collector.finish("aborted");
        expect(result?.candidates.map((candidate) => candidate.pv[0])).toEqual(["2g2f", undefined]);
    });

    it("引き継いだ読み筋があとから届いた上の本と重なれば出さず、間の本が欠けても届いた本は上に並べる", () => {
        const collector = createStudyAnalysisCollector({ runId: "run", sideToMove: "sente" });
        collector.push({ depth: 44, scoreCp: 45, multipv: 1, pv: ["7g7f"] });
        collector.push({ depth: 44, scoreCp: 38, multipv: 2, pv: ["2g2f"] });
        collector.push({ depth: 44, scoreCp: 12, multipv: 3, pv: ["5g5f"] });
        collector.push({ depth: 45, scoreCp: 30, multipv: 2 });
        collector.push({ depth: 45, scoreCp: 52, multipv: 1, pv: ["2g2f"] });
        const lines = () =>
            collector.finish("aborted")?.candidates.map(({ depth, pv }) => [depth, pv[0]]);
        expect(lines()).toEqual([
            [45, "2g2f"],
            [45, undefined],
            [44, "7g7f"],
        ]);

        // 深さの違う本が順位順に送り直されても、同じ手を 2 行に出さない。
        const resent = createStudyAnalysisCollector({ runId: "run", sideToMove: "sente" });
        resent.push({ depth: 44, scoreCp: 45, multipv: 1, pv: ["7g7f"] });
        resent.push({ depth: 44, scoreCp: 38, multipv: 2, pv: ["2g2f"] });
        resent.push({ depth: 45, scoreCp: 52, multipv: 1, pv: ["2g2f"] });
        resent.push({ depth: 44, scoreCp: 38, multipv: 2, pv: ["2g2f"] });
        expect(resent.finish("aborted")?.candidates.map(({ depth, pv }) => [depth, pv[0]])).toEqual(
            [
                [45, "2g2f"],
                [44, "7g7f"],
            ],
        );

        // 送り直しで順位が入れ替わっても、前の深さの並びに同じ手を残さない。
        const reordered = createStudyAnalysisCollector({ runId: "run", sideToMove: "sente" });
        reordered.push({ depth: 44, scoreCp: 45, multipv: 1, pv: ["7g7f"] });
        reordered.push({ depth: 44, scoreCp: 38, multipv: 2, pv: ["2g2f"] });
        reordered.push({ depth: 44, scoreCp: 12, multipv: 3, pv: ["5g5f"] });
        reordered.push({ depth: 45, scoreCp: 52, multipv: 1, pv: ["2g2f"] });
        reordered.push({ depth: 44, scoreCp: 40, multipv: 2, pv: ["7g7f"] });
        reordered.push({ depth: 44, scoreCp: 12, multipv: 3, pv: ["5g5f"] });
        expect(reordered.finish("aborted")?.candidates.map(({ pv }) => pv[0])).toEqual([
            "2g2f",
            "7g7f",
            "5g5f",
        ]);

        // 新しい深さの 1 本目より先に送り直しが届いても、1 位から順位を振り、同じ手を重ねない。
        const early = createStudyAnalysisCollector({ runId: "run", sideToMove: "sente" });
        early.push({ depth: 44, scoreCp: 45, multipv: 1, pv: ["7g7f"] });
        early.push({ depth: 44, scoreCp: 38, multipv: 2, pv: ["2g2f"] });
        early.push({ depth: 44, scoreCp: 12, multipv: 3, pv: ["5g5f"] });
        early.push({ depth: 45, scoreCp: 30, multipv: 2, pv: ["2g2f"] });
        early.push({ depth: 44, scoreCp: 40, multipv: 2, pv: ["7g7f"] });
        expect(early.finish("aborted")?.candidates.map(({ rank, pv }) => [rank, pv[0]])).toEqual([
            [1, "7g7f"],
            [2, "5g5f"],
        ]);

        // まだ無い順位の送り直しは、順位の位置に入れる。
        const gap = createStudyAnalysisCollector({ runId: "run", sideToMove: "sente" });
        gap.push({ depth: 44, scoreCp: 45, multipv: 1, pv: ["7g7f"] });
        gap.push({ depth: 45, scoreCp: 30, multipv: 2, pv: ["2g2f"] });
        gap.push({ depth: 44, scoreCp: 12, multipv: 3, pv: ["5g5f"] });
        gap.push({ depth: 44, scoreCp: 38, multipv: 2, pv: ["2g2f"] });
        expect(gap.finish("aborted")?.candidates.map(({ pv }) => pv[0])).toEqual([
            "7g7f",
            "2g2f",
            "5g5f",
        ]);

        // 探索の終わりに読み終えた段が送り直されたら、読みかけの深い段の本を捨ててその段の並びに戻す。
        const resentFinal = createStudyAnalysisCollector({ runId: "run", sideToMove: "sente" });
        resentFinal.push({ depth: 20, scoreCp: 30, multipv: 1, pv: ["7g7f"] });
        resentFinal.push({ depth: 20, scoreCp: 20, multipv: 2, pv: ["2g2f"] });
        resentFinal.push({ depth: 20, scoreCp: 10, multipv: 3, pv: ["5g5f"] });
        resentFinal.push({ depth: 21, scoreCp: 35, multipv: 1, pv: ["2g2f"] });
        resentFinal.push({ depth: 21, scoreCp: 15, multipv: 2, pv: ["5g5f"] });
        resentFinal.push({ depth: 20, scoreCp: 20, multipv: 2, pv: ["2g2f"] });
        resentFinal.push({ depth: 20, scoreCp: 10, multipv: 3, pv: ["5g5f"] });
        resentFinal.push({ depth: 20, scoreCp: 30, multipv: 1, pv: ["7g7f"] });
        expect(
            resentFinal.finish("completed")?.candidates.map(({ depth, pv }) => [depth, pv[0]]),
        ).toEqual([
            [20, "7g7f"],
            [20, "2g2f"],
            [20, "5g5f"],
        ]);

        // 浅い深さでも、最後に届いた 1 本目を最善として採る。
        const helper = createStudyAnalysisCollector({ runId: "run", sideToMove: "sente" });
        helper.push({ depth: 45, scoreCp: 52, multipv: 1, pv: ["7g7f"] });
        helper.push({ depth: 44, scoreCp: 60, multipv: 1, pv: ["2g2f"] });
        expect(helper.finish("completed")?.candidates[0]).toMatchObject({
            depth: 44,
            pv: ["2g2f"],
        });
        // 浅い最善手が別の本の手と重なっても、同じ手を 2 行に出さない。
        helper.push({ depth: 45, scoreCp: 40, multipv: 2, pv: ["2g2f"] });
        expect(helper.finish("completed")?.candidates.map(({ pv }) => pv[0])).toEqual(["2g2f"]);

        // 引き継いだ 1 本目より、あとから届いた 2 本目の読み筋を優先する。
        const inherited = createStudyAnalysisCollector({ runId: "run", sideToMove: "sente" });
        inherited.push({ depth: 44, scoreCp: 45, multipv: 1, pv: ["7g7f", "3c3d"] });
        inherited.push({ depth: 45, scoreCp: 50, multipv: 1 });
        inherited.push({ depth: 45, scoreCp: 40, multipv: 2, pv: ["7g7f", "8c8d"] });
        expect(inherited.finish("aborted")?.candidates.map(({ pv }) => pv)).toEqual([
            [],
            ["7g7f", "8c8d"],
        ]);

        const skipped = createStudyAnalysisCollector({ runId: "run", sideToMove: "sente" });
        skipped.push({ depth: 44, scoreCp: 45, multipv: 1, pv: ["7g7f"] });
        skipped.push({ depth: 44, scoreCp: 38, multipv: 2, pv: ["2g2f"] });
        skipped.push({ depth: 44, scoreCp: 12, multipv: 3, pv: ["5g5f"] });
        skipped.push({ depth: 45, scoreCp: 52, multipv: 1, pv: ["7g7f"] });
        skipped.push({ depth: 45, scoreCp: 20, multipv: 3, pv: ["5g5f"] });
        expect(
            skipped
                .finish("aborted")
                ?.candidates.map(({ rank, depth, pv }) => [rank, depth, pv[0]]),
        ).toEqual([
            [1, 45, "7g7f"],
            [2, 45, "5g5f"],
            [3, 44, "2g2f"],
        ]);
    });
});

describe("buildStudyLayerSpec", () => {
    const input = {
        engine: { kind: "wasm", name: "rshogi", version: "0.8.1+05d89777" },
        appVersion: "1.2.3",
        nnue: {
            sha256: "AB".repeat(32),
            fvScale: 24,
            progressSha256: "CD".repeat(32),
            layerStacks: { bucketMode: "progresskpabs", progressBuckets: 8 },
        },
        limits: { timeMs: 1000, depth: 15 },
        multiPv: 3,
    } as const;

    it("AI・評価条件・探索上限・MultiPV を入れ、端末の資源は入れない", () => {
        expect(buildStudyLayerSpec(input)).toEqual({
            version: 1,
            engine: { kind: "wasm", name: "rshogi", version: "0.8.1+05d89777" },
            evaluation: {
                nnueSha256: "ab".repeat(32),
                fvScale: 24,
                progressSha256: "cd".repeat(32),
                layerStacks: { bucketMode: "progresskpabs", progressBuckets: 8 },
            },
            limits: { timeMs: 1000, depth: 15, nodes: null },
            multiPv: 3,
            rules: { variant: "standard" },
        });
    });

    it("NNUE を使わない場合と、無い項目は null", () => {
        expect(buildStudyLayerSpec({ ...input, nnue: null }).evaluation).toEqual({
            nnueSha256: null,
            fvScale: null,
            progressSha256: null,
            layerStacks: null,
        });
        expect(
            buildStudyLayerSpec({ ...input, nnue: { sha256: "ab".repeat(32) } }).evaluation,
        ).toEqual({
            nnueSha256: "ab".repeat(32),
            fvScale: null,
            progressSha256: null,
            layerStacks: null,
        });
    });

    it("エンジンの版が取れなければアプリの版で代用する（unknown で合流させない）", () => {
        for (const version of [null, undefined, "", "  "]) {
            expect(
                buildStudyLayerSpec({ ...input, engine: { ...input.engine, version } }).engine,
            ).toEqual({ kind: "wasm", name: "rshogi", version: "app-1.2.3" });
        }
    });

    it("探索上限が違えば別のレイヤー、同じ設定なら同じレイヤーになる", () => {
        const oneSecond = buildStudyLayerSpec(input);
        const tenSeconds = buildStudyLayerSpec({ ...input, limits: { timeMs: 10_000, depth: 15 } });
        expect(studyLayerId(oneSecond)).not.toBe(studyLayerId(tenSeconds));
        expect(studyLayerId(buildStudyLayerSpec({ ...input }))).toBe(studyLayerId(oneSecond));
        expect(studyLayerId(buildStudyLayerSpec({ ...input, multiPv: 1 }))).not.toBe(
            studyLayerId(oneSecond),
        );
    });

    it("MultiPV は 1〜5 に収める", () => {
        expect(buildStudyLayerSpec({ ...input, multiPv: 0 }).multiPv).toBe(1);
        expect(buildStudyLayerSpec({ ...input, multiPv: 9 }).multiPv).toBe(5);
    });
});

describe("buildStudyLayerDisplay", () => {
    it("表示名を設定から作る。プリセットキーは spec ではなくこちらに入れる", () => {
        expect(
            buildStudyLayerDisplay({
                name: "RAMU",
                limits: { timeMs: 1000, depth: 15, nodes: null },
                presetKey: "ramu",
            }),
        ).toEqual({ label: "RAMU・1 秒", nnueName: "RAMU", presetKey: "ramu" });
        expect(
            buildStudyLayerDisplay({
                name: "RAMU",
                limits: { timeMs: 500, depth: null, nodes: null },
            }).label,
        ).toBe("RAMU・0.5 秒");
        expect(
            buildStudyLayerDisplay({
                name: "外部エンジン",
                limits: { timeMs: null, depth: 20, nodes: null },
            }).label,
        ).toBe("外部エンジン・深さ 20");
        expect(
            buildStudyLayerDisplay({ name: "", limits: { timeMs: null, depth: null, nodes: null } })
                .label,
        ).toBe("AI");
    });

    it("createStudyLayerRef は layerId を付ける", () => {
        const spec = buildStudyLayerSpec({
            engine: { kind: "native", name: "rshogi", version: "0.8.1" },
            appVersion: "1.0.0",
            nnue: null,
            limits: { timeMs: 1000 },
            multiPv: 1,
        });
        const display = buildStudyLayerDisplay({ name: "駒得", limits: spec.limits });
        expect(createStudyLayerRef(spec, display, "full")).toMatchObject({
            spec: { version: 2 },
            runtime: { multiPv: 1, request: { mode: "full", timeMs: 1000 } },
            display,
        });
    });
});

describe("buildStudyLayerRefFromNnue", () => {
    const engine = { kind: "wasm", name: "rshogi", version: "0.8.1+05d89777" } as const;

    it("解決済みの NNUE とメタ情報から、spec・表示名・layerId を作る", () => {
        const layer = buildStudyLayerRefFromNnue({
            mode: "full",
            engine,
            appVersion: "1.2.3",
            resolved: {
                nnueId: "local-uuid",
                fvScale: 24,
                layerStacks: {
                    bucketMode: "progresskpabs",
                    progressBuckets: 8,
                    progressCoeffBase64: "AAAA",
                },
            },
            meta: {
                contentHashSha256: "ab".repeat(32),
                progressCoefficientsSha256: "cd".repeat(32),
                displayName: "RAMU",
                presetKey: "ramu",
            },
            limits: { timeMs: 1000, depth: 15 },
            multiPv: 3,
        });
        expect(layer.spec).toEqual({
            version: 2,
            engine: { kind: "builtin" },
            evaluation: {
                nnueSha256: "ab".repeat(32),
                fvScale: 24,
                progressSha256: "cd".repeat(32),
                // 係数の本体は入れない（SHA-256 で識別する）。端末ごとの nnueId も入れない。
                layerStacks: { bucketMode: "progresskpabs", progressBuckets: 8 },
            },
            rules: { variant: "standard" },
        });
        expect(layer.display).toEqual({ label: "RAMU", nnueName: "RAMU", presetKey: "ramu" });
        expect(layer.layerId).toBe(studyLayerId(layer.spec));
    });

    it("NNUE を使わない場合は評価条件がすべて null になる", () => {
        const layer = buildStudyLayerRefFromNnue({
            mode: "full",
            engine: { kind: "external", name: "YaneuraOu", version: "YaneuraOu NNUE 9.00" },
            appVersion: "1.2.3",
            resolved: null,
            meta: null,
            fallbackName: "YaneuraOu",
            limits: { nodes: 1_000_000 },
            multiPv: 1,
        });
        expect(layer.spec.evaluation).toEqual({
            nnueSha256: null,
            fvScale: null,
            progressSha256: null,
            layerStacks: null,
        });
        expect(layer.display.label).toBe("YaneuraOu");
    });

    it("NNUE を使うのにメタ情報が無ければ例外にする（別の AI の結果と合流させない）", () => {
        expect(() =>
            buildStudyLayerRefFromNnue({
                mode: "full",
                engine,
                appVersion: "1.2.3",
                resolved: { nnueId: "local-uuid", fvScale: 24 },
                meta: null,
                limits: { timeMs: 1000 },
                multiPv: 1,
            }),
        ).toThrow();
    });
});
