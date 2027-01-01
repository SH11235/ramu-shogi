import {
    applyStudyOps,
    buildStudyLayerSpec,
    buildStudyLayerSpecV2,
    type StudyScore,
    studyChildNodeId,
    studyLayerId,
    toStudyLayerV2,
} from "@shogi/app-core";
import { createTranslator, loadCatalog, setActiveTranslator } from "@shogi/i18n";
import { installSourceTranslatorForTests } from "@shogi/i18n/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
    cp,
    createTestStudy,
    putScoreOp,
    TEST_LAYER_ID,
    TEST_LAYER_SPEC,
} from "./study-test-support";
import { hiddenStudyPassBranches } from "./studyPassVisibility";
import {
    buildStudyStructureTree,
    buildStudyViewTree,
    chooseStudyDisplayLayer,
    formatStudyScore,
    isSameStudyAi,
    resolveStudyLine,
    studyBoardArrowKind,
    studyCandidateArrowPlan,
    studyComparisonLayers,
    studyDeletableBranchHead,
    studyDisplayResults,
    studyFirstMovesLabel,
    studyLineEvalHistory,
    studyMainLineIds,
    studyMetaEntries,
    studyMoveLabel,
    studyOpeningLabel,
    studyOriginLabel,
    studyPlayersLabel,
    studyPreviewBoard,
    studyTitleRepeatsPlayers,
} from "./studyView";

const DEEP_SPEC = buildStudyLayerSpec({
    ...{
        engine: { kind: "wasm" as const, name: "rshogi", version: "0.8.1" },
        appVersion: "0.0.0",
        nnue: { sha256: "a".repeat(64), fvScale: 24 },
    },
    limits: { timeMs: 10_000, depth: 64 },
    multiPv: 3,
});
const DEEP_LAYER_ID = studyLayerId(DEEP_SPEC);

describe("buildStudyViewTree", () => {
    it("ノードの ID は保存用の nodeId のままで、評価値は表示中のレイヤーの結果だけを載せる", () => {
        const { doc, ids } = createTestStudy([cp(30), cp(50), null, cp(-400), cp(-380)]);
        const { tree, unrestoredCount } = buildStudyViewTree(doc, TEST_LAYER_ID);
        expect(unrestoredCount).toBe(0);
        expect(tree.rootId).toBe(ids[0]);
        expect(tree.nodes.get(ids[1])?.eval?.scoreCp).toBe(50);
        expect(tree.nodes.get(ids[2])?.eval).toBeUndefined();
        // レイヤーを選んでいなければ、評価値は載らない（対局時の評価値も載せない）。
        expect(buildStudyViewTree(doc, null).tree.nodes.get(ids[1])?.eval).toBeUndefined();
    });
});

describe("resolveStudyLine", () => {
    const { doc, ids } = createTestStudy();
    // 2 手目に変化（☖8四歩）を足し、その先に 1 手足す。
    const branch1 = studyChildNodeId(ids[1], "8c8d");
    const branch2 = studyChildNodeId(branch1, "2g2f");
    const withBranch = applyStudyOps(doc, [
        { type: "addMoves", parentId: ids[1], moves: ["8c8d", "2g2f"] },
    ]);
    const { tree } = buildStudyViewTree(withBranch, null);

    it("何も見ていなければ本譜を末端までたどる", () => {
        const line = resolveStudyLine(tree, ids[0]);
        expect(line).toEqual(ids);
        expect(line.every((id) => studyMainLineIds(doc.tree).has(id))).toBe(true);
    });

    it("変化の手を見ていれば、その変化を末端までたどる", () => {
        const line = resolveStudyLine(tree, branch1);
        expect(line).toEqual([ids[0], ids[1], branch1, branch2]);
        expect(line.every((id) => studyMainLineIds(doc.tree).has(id))).toBe(false);
    });

    it("手を戻しても、見ていた変化の続きを保つ", () => {
        const previous = [ids[0], ids[1], branch1, branch2];
        expect(resolveStudyLine(tree, ids[1], previous)).toEqual(previous);
        // 別の枝へ移ったら、前の手順は引き継がない。
        expect(resolveStudyLine(tree, ids[2], previous)).toEqual(ids);
    });

    it("無くなったノードを指していたらルートからの本譜にする", () => {
        expect(resolveStudyLine(tree, "missing")).toEqual(ids);
    });
});

describe("表示の整形", () => {
    it("同じ盤でも表記・指し手・直前の移動先が変われば表示を更新する", () => {
        const { doc, ids } = createTestStudy();
        const { tree } = buildStudyViewTree(doc, TEST_LAYER_ID);
        const id = ids[1];
        expect(studyMoveLabel(tree, id)).toBe("☗7六歩(77)");
        expect(studyMoveLabel(tree, id, "western")).toBe("☗ P-76");
        expect(studyMoveLabel(tree, id)).toBe("☗7六歩(77)");
        const node = tree.nodes.get(id);
        const root = tree.nodes.get(ids[0]);
        if (!node || !root) throw new Error("node missing");
        const nodes = new Map(tree.nodes);
        nodes.set(id, { ...node, usiMove: "2g2f" });
        expect(studyMoveLabel({ ...tree, nodes }, id)).toBe("☗2六歩(27)");
        nodes.set(ids[0], { ...root, usiMove: "2e2f" });
        expect(studyMoveLabel({ ...tree, nodes }, id)).toContain("同");
    });

    it("指し手・評価値・対局者を画面の表記にする", () => {
        const { doc, ids } = createTestStudy([cp(30), cp(50), cp(-120), null, null]);
        const { tree } = buildStudyViewTree(doc, TEST_LAYER_ID);
        expect(studyMoveLabel(tree, ids[0])).toBe("開始局面");
        expect(studyMoveLabel(tree, ids[1])).toBe("☗7六歩(77)");
        expect(studyMoveLabel(tree, ids[2])).toBe("☖3四歩(33)");
        expect(formatStudyScore(cp(120))).toBe("+120");
        expect(formatStudyScore({ kind: "mate", winner: "gote", plies: 5 })).toBe("☖詰み5手");
        expect(formatStudyScore({ kind: "mate", winner: "sente", plies: 0 })).toBe("☗詰み");
        expect(formatStudyScore({ kind: "mate", winner: "gote", plies: 0 })).toBe("☖詰み");
        expect(formatStudyScore(null)).toBe("");
        expect(studyPlayersLabel(doc.meta)).toBe("☗先手太郎 対 ☖後手花子");
        expect(studyPlayersLabel({})).toBeNull();

        const history = studyLineEvalHistory(tree, ids);
        expect(history.map((entry) => entry.evalCp)).toEqual([30, 50, -120, null, null]);
        expect(history[1].mover).toBe("sente");
        expect(history[2].mover).toBe("gote");
    });
});

describe("解析結果の選び方", () => {
    it("表示する AI は設定を優先し、結果がなければ文書に残っている異なる局面の数で選ぶ", () => {
        const { doc, ids } = createTestStudy([cp(10), cp(20), null, null, null]);
        const first = doc.layers[0];
        if (first.aliases) throw new Error("旧形式の層が必要です");
        const result = first.results[ids[0]];
        const second = {
            ...first,
            id: "second",
            spec: DEEP_SPEC,
            results: { [ids[0]]: result, [ids[2]]: result },
        };
        const other = {
            ...first,
            id: "other",
            spec: { ...first.spec, evaluation: { ...first.spec.evaluation, fvScale: 32 } },
            results: { [ids[0]]: result, [ids[1]]: result, stale1: result, stale2: result },
        };
        const note = { ...doc, layers: [other, first, second] };
        const tied = { ...other, results: { ...other.results, [ids[2]]: result } };
        expect(
            chooseStudyDisplayLayer({ ...doc, layers: [tied, first, second] }, () => false),
        ).toBe(tied.id);
        expect(chooseStudyDisplayLayer(note, () => false)).toBe(first.id);
        expect(chooseStudyDisplayLayer(note, (layer) => isSameStudyAi(layer, other))).toBe(
            other.id,
        );
        expect(
            chooseStudyDisplayLayer(
                { ...doc, layers: [{ ...first, results: { stale: result } }] },
                () => true,
            ),
        ).toBeNull();
    });

    it("内蔵 AI は評価関数、外部 AI は登録 ID で区別する", () => {
        const engine = { kind: "native" as const, version: "0.8.2+bbbb", name: "rshogi" };
        const base = { spec: TEST_LAYER_SPEC };
        expect(isSameStudyAi(base, { spec: { ...DEEP_SPEC, engine } })).toBe(true);
        const external = { ...TEST_LAYER_SPEC, engine: { ...engine, kind: "external" as const } };
        expect(isSameStudyAi(base, { spec: external })).toBe(false);
        expect(
            isSameStudyAi(
                { spec: external },
                {
                    spec: {
                        ...external,
                        evaluation: { ...external.evaluation, fvScale: 32 },
                        engine: { ...external.engine, name: "renamed" },
                    },
                },
            ),
        ).toBe(true);
        expect(
            isSameStudyAi(
                { spec: external },
                { spec: { ...external, engine: { ...external.engine, version: "other-id" } } },
            ),
        ).toBe(false);
    });

    it("棋譜の評価値は、同じ AI で深く読んだ値を優先し、無い局面は表示中の設定の値にする", () => {
        const { doc, ids } = createTestStudy([cp(0), cp(10), cp(20), null, null]);
        const withDeep = applyStudyOps(doc, [
            { type: "ensureLayer", spec: DEEP_SPEC, display: { label: "RAMU・10 秒" } },
            putScoreOp(ids[1], cp(15), { layerId: DEEP_LAYER_ID, depth: 30 }),
            putScoreOp(ids[3], cp(-40), { layerId: DEEP_LAYER_ID, depth: 30 }),
        ]);
        const { tree } = buildStudyViewTree(withDeep, TEST_LAYER_ID);
        expect(studyLineEvalHistory(tree, ids).map((entry) => entry.evalCp)).toEqual([
            0,
            15,
            20,
            -40,
            null,
        ]);
    });

    it("深さが同じ場合も解析結果の優先順位を使い、勝った読みの候補だけを残す", () => {
        const { doc, ids } = createTestStudy([cp(10)]);
        const first = doc.layers[0];
        if (first.aliases) throw new Error("旧形式の層が必要です");
        const result = first.results[ids[0]];
        const deep = {
            ...first,
            spec: DEEP_SPEC,
            id: DEEP_LAYER_ID,
            results: { [ids[0]]: { ...result, nodes: 300 } },
        };
        for (const layers of [
            [first, deep],
            [deep, first],
        ]) {
            const note = { ...doc, layers };
            const merged = studyDisplayResults(note, first.id, buildStudyStructureTree(note).tree);
            expect(studyDisplayResults(note, deep.id, buildStudyStructureTree(note).tree)).toBe(
                merged,
            );
            expect(merged.get(ids[0])).toEqual({
                layer: deep,
                result: deep.results[ids[0]],
            });
        }
    });
});

describe("変化の削除の対象", () => {
    it.each([false, true])("パス表示 %s で通常手を消しても兄弟のパスと分岐点が残る", (enabled) => {
        const { doc, ids } = createTestStudy();
        const fork = studyChildNodeId(ids[0], "5g5f");
        const child = studyChildNodeId(fork, "3c3d");
        const pass = studyChildNodeId(fork, "pass");
        const branched = applyStudyOps(doc, [
            { type: "addMoves", parentId: ids[0], moves: ["5g5f", "3c3d"] },
            { type: "addMoves", parentId: fork, moves: ["pass", "2g2f"] },
        ]);
        const { ancestors, mainLine } = hiddenStudyPassBranches(branched.tree, enabled);
        expect(ancestors.has(pass)).toBe(!enabled);
        const target = studyDeletableBranchHead(branched.tree, child, mainLine);
        expect(target).toBe(child);
        if (!target) throw new Error("削除対象の枝がありません");
        const remaining = applyStudyOps(branched, [{ type: "deleteSubtree", nodeId: target }]).tree
            .nodes;
        expect(remaining[child]).toBeUndefined();
        expect(remaining[fork].children).toEqual([pass]);
        expect(remaining[studyChildNodeId(pass, "2g2f")]).toBeDefined();
    });
    it("いま見ている枝の、直近の分岐点から先を対象にする。本譜では、見ている手から先を対象にする", () => {
        const { doc, ids } = createTestStudy();
        const head = studyChildNodeId(ids[0], "5g5f");
        const first = studyChildNodeId(head, "3c3d");
        const firstNext = studyChildNodeId(first, "2g2f");
        const second = studyChildNodeId(head, "8c8d");
        const nested = applyStudyOps(doc, [
            { type: "addMoves", parentId: ids[0], moves: ["5g5f", "3c3d", "2g2f"] },
            { type: "addMoves", parentId: head, moves: ["8c8d"] },
        ]);
        expect([...studyMainLineIds(nested.tree)]).toEqual(ids);
        expect(studyDeletableBranchHead(nested.tree, ids[2])).toBe(ids[2]);
        // 開始局面は消せない。
        expect(studyDeletableBranchHead(nested.tree, ids[0])).toBeNull();
        // 変化の頭は、変化全体。
        expect(studyDeletableBranchHead(nested.tree, head)).toBe(head);
        // 変化の中の枝は、その枝だけ（1 つ目の子でも「本譜」扱いにしない）。
        expect(studyDeletableBranchHead(nested.tree, first)).toBe(first);
        expect(studyDeletableBranchHead(nested.tree, firstNext)).toBe(first);
        expect(studyDeletableBranchHead(nested.tree, second)).toBe(second);
    });
});

it("手入力と取り込みが共有する種別は、特定の作成方法として表示しない", () => {
    expect(studyOriginLabel({ kind: "paste", ref: null })).toBe("入力・取り込み");
});

describe("studyMetaEntries", () => {
    it.each([
        ["rshogi_csa", "floodgate", "rshogi サーバー"],
        ["rshogi_csa", "wdoor", "Floodgate"],
        ["rshogi_csa", "Floodgate", "Floodgate"],
        ["paste", "floodgate", "floodgate"],
    ] as const)("場所を出典に合わせて表示する (%s, %s)", (origin, venue, label) => {
        expect(studyMetaEntries({ venue }, origin)).toEqual([
            { key: "venue", label: "場所", value: label },
        ]);
    });
    it("対局者名のほかの項目を決まった順に見出し付きで並べ、知らない項目は後ろに付ける", () => {
        expect(
            studyMetaEntries(
                {
                    blackName: "base",
                    whiteName: "test",
                    custom: "x",
                    timeControl: "180秒",
                    result: "WIN_WHITE",
                    event: "連続対局 第1局",
                    venue: " ",
                    playedAt: "not a date",
                },
                "paste",
            ),
        ).toEqual([
            { key: "event", label: "棋戦", value: "連続対局 第1局" },
            { key: "playedAt", label: "対局日時", value: "not a date" },
            { key: "result", label: "結果", value: "後手の勝ち" },
            { key: "timeControl", label: "持ち時間", value: "180秒" },
            { key: "custom", label: "custom", value: "x" },
        ]);
    });
    const selfplayTermination = (termination: string) =>
        studyMetaEntries({ event: "連続対局 第4局", termination }, "paste").filter(
            (entry) => entry.key === "termination",
        );
    it("古い連続対局のノートの終局理由は、投了と記録なしを出さず、特殊な終わり方の語だけを出す", () => {
        expect(selfplayTermination("2手で後手の勝ち（投了）")).toEqual([]);
        expect(selfplayTermination("2手まで（結果の記録なし）")).toEqual([]);
        expect(selfplayTermination("130手で先手の勝ち（入玉宣言）")).toEqual([
            { key: "termination", label: "終局", value: "入玉宣言" },
        ]);
    });
    it("連続対局でないノートの終局理由は読み替えない", () => {
        expect(studyMetaEntries({ termination: "60手まで（封じ手）" }, "paste")).toEqual([
            { key: "termination", label: "終局", value: "60手まで（封じ手）" },
        ]);
        const csa = { event: "連続対局 第3局", termination: "60手まで（封じ手）" };
        expect(studyMetaEntries(csa, "rshogi_csa")).toEqual([
            { key: "event", label: "棋戦", value: "連続対局 第3局" },
            { key: "termination", label: "終局", value: "60手まで（封じ手）" },
        ]);
    });
    describe("英語の表示", () => {
        beforeAll(async () => {
            setActiveTranslator(createTranslator("en", await loadCatalog("en")));
        });
        afterAll(() => installSourceTranslatorForTests());

        it.each([
            ["入玉宣言", "Declaration"],
            ["最大手数", "Move limit"],
            ["時間切れ", "Loss on time"],
            ["120手で引き分け（千日手）", "Repetition"],
            ["投了", "Resigned"],
            ["MyReason", "MyReason"],
        ])("連続対局の終局理由を表示言語で出す (%s)", (termination, value) => {
            expect(selfplayTermination(termination)).toEqual([
                { key: "termination", label: "Ending", value },
            ]);
        });

        it("保存した引き分けを表示言語で出す", () => {
            expect(studyMetaEntries({ result: "引き分け" }, "paste")).toEqual([
                { key: "result", label: "Result", value: "Draw" },
            ]);
        });

        it("連続対局でないノートの終局理由は、対局で保存する語だけを訳す", () => {
            expect(studyMetaEntries({ termination: "時間切れ" }, "paste")).toEqual([
                { key: "termination", label: "Ending", value: "Loss on time" },
            ]);
            expect(studyMetaEntries({ termination: "最大手数" }, "paste")).toEqual([
                { key: "termination", label: "Ending", value: "最大手数" },
            ]);
        });

        it.each([
            ["連続対局 第3局（pair.jsonl）", "Self-play game 3 (pair.jsonl)"],
            ["連続対局 第3局", "Self-play game 3"],
            ["連続対局 第-1局", "Self-play game -1"],
            ["竜王戦", "竜王戦"],
        ])("連続対局の棋戦を表示言語で出す (%s)", (event, value) => {
            expect(studyMetaEntries({ event }, "paste")).toEqual([
                { key: "event", label: "Event", value },
            ]);
        });

        const selfplayValue = (
            key: string,
            value: string,
            originKind: "paste" | "rshogi_csa" = "paste",
        ) =>
            studyMetaEntries(
                { event: "連続対局 第3局", blackName: "test", whiteName: "base", [key]: value },
                originKind,
            ).find((entry) => entry.key === key)?.value;

        it.each([
            ["先手 180秒+2秒 / 後手 600秒+2秒", "Sente 180s+2s / Gote 600s+2s"],
            ["0秒 秒読み1秒", "0s, 1s byoyomi"],
            ["1.5秒+0.5秒 秒読み0.3秒", "1.5s+0.5s, 0.3s byoyomi"],
            ["持ち時間 各10分", "持ち時間 各10分"],
        ])("連続対局の持ち時間を表示言語で出す (%s)", (timeControl, value) => {
            expect(selfplayValue("timeControl", timeControl)).toBe(value);
        });

        it.each([
            [
                "1,000 ノード・深さ 20・8 スレッド・ハッシュ 256 MB・最大 320 手",
                "1,000 nodes, depth 20, 8 threads, 256 MB hash, max 320 moves",
            ],
            ["1 スレッド", "1 thread"],
            ["1 ノード・最大 1 手", "1 node, max 1 move"],
            ["8 スレッド・不明", "8 スレッド・不明"],
        ])("連続対局の探索の条件を表示言語で出す (%s)", (searchSettings, value) => {
            expect(selfplayValue("searchSettings", searchSettings)).toBe(value);
        });

        it.each([
            ["なし（両者同じ）", "None (same for both)"],
            ["test: （なし） / base: Hash=16", "test: (none) / base: Hash=16"],
            [
                "test: EvalFile=b.bin / base: EvalFile=a.bin",
                "test: EvalFile=b.bin / base: EvalFile=a.bin",
            ],
            ["other: （なし） / base: Hash=16", "other: （なし） / base: Hash=16"],
        ])("連続対局のオプションの違いを表示言語で出す (%s)", (diff, value) => {
            expect(selfplayValue("engineOptionsDiff", diff)).toBe(value);
        });

        it("連続対局でないノートの持ち時間・探索の条件・オプションの違いは保存した文のまま出す", () => {
            expect(selfplayValue("timeControl", "0秒 秒読み1秒", "rshogi_csa")).toBe(
                "0秒 秒読み1秒",
            );
            expect(selfplayValue("searchSettings", "1 スレッド", "rshogi_csa")).toBe("1 スレッド");
            expect(selfplayValue("engineOptionsDiff", "なし（両者同じ）", "rshogi_csa")).toBe(
                "なし（両者同じ）",
            );
        });
    });
});

describe("studyCandidateArrowPlan", () => {
    const node = { positionAfter: { turn: "gote" } } as Parameters<
        typeof studyCandidateArrowPlan
    >[0];
    const candidate = (rank: number, move: string) => ({
        rank,
        score: null,
        depth: 10,
        seldepth: null,
        pv: [move],
    });

    it("欄に並べている順の上から数え、1 つ目を太い矢印、2 つ目を細い矢印にする", () => {
        expect(
            studyCandidateArrowPlan(
                node,
                [candidate(3, "8c8d+"), candidate(1, "B*3c"), candidate(2, "2c2d")],
                2,
            ),
        ).toEqual([
            {
                usi: "8c8d+",
                arrow: {
                    from: "8c",
                    to: "8d",
                    side: "gote",
                    emphasis: "primary",
                    rank: 3,
                },
            },
            {
                usi: "B*3c",
                arrow: {
                    from: null,
                    to: "3c",
                    side: "gote",
                    emphasis: "secondary",
                    dropPiece: "B",
                    rank: 1,
                    label: "☖次の一手",
                },
            },
        ]);
    });

    it("2 つ目からは評価値を入れずに順位だけを渡し、差の大きい候補と詰みの候補はさらに弱く描く", () => {
        const scored = (rank: number, move: string, score: StudyScore) => ({
            ...candidate(rank, move),
            score,
        });
        const mate = { kind: "mate", winner: "sente", plies: 9 } as const;
        const summary = (candidates: Parameters<typeof studyCandidateArrowPlan>[1]) =>
            studyCandidateArrowPlan(node, candidates, 3).map(({ arrow }) => [
                arrow.emphasis,
                arrow.rank,
                arrow.label,
            ]);
        expect(
            summary([
                scored(1, "2c2d", { kind: "cp", value: -120 }),
                scored(2, "4c4d", { kind: "cp", value: -85 }),
                scored(3, "6c6d", { kind: "cp", value: 180 }),
            ]),
        ).toEqual([
            ["primary", 1, "☖次の一手"],
            ["secondary", 2, undefined],
            ["faint", 3, undefined],
        ]);
        expect(
            summary([
                scored(1, "2c2d", { kind: "cp", value: 0 }),
                scored(2, "4c4d", { kind: "cp", value: 0 }),
                scored(3, "6c6d", mate),
            ]),
        ).toEqual([
            ["primary", 1, "☖次の一手"],
            ["secondary", 2, undefined],
            ["faint", 3, undefined],
        ]);
        expect(
            summary([
                { ...scored(1, "2c2d", { kind: "cp", value: 100 }), depth: 20 },
                { ...scored(2, "4c4d", { kind: "cp", value: 150 }), depth: 19 },
            ]),
        ).toEqual([
            ["primary", 1, "☖次の一手"],
            ["secondary", 2, undefined],
        ]);
        expect(summary([scored(1, "2c2d", mate), scored(2, "4c4d", mate)])).toEqual([
            ["primary", 1, "☖次の一手"],
            ["secondary", 2, undefined],
        ]);
    });

    it("同じマスから同じマスへの成と不成、同じマスへの別の駒打ちも、順位を落とさない", () => {
        const drawn = (moves: string[]) =>
            studyCandidateArrowPlan(
                node,
                moves.map((move, index) => candidate(index + 1, move)),
                3,
            ).map(({ usi }) => usi);
        expect(drawn(["2c2g+", "2c2g", "3c3d"])).toEqual(["2c2g+", "2c2g", "3c3d"]);
        expect(drawn(["B*5e", "G*5e", "5d5e"])).toEqual(["B*5e", "G*5e", "5d5e"]);
    });

    it("表示数が 1 なら 1 つ目だけ。パスの候補は描かず、次の候補を太くもしない", () => {
        expect(
            studyCandidateArrowPlan(node, [candidate(1, "2c2d"), candidate(2, "4c4d")], 1).map(
                ({ arrow }) => arrow.label,
            ),
        ).toEqual(["☖次の一手"]);
        expect(studyCandidateArrowPlan(node, [candidate(1, "7g7g")], 1)).toEqual([]);
        expect(
            studyCandidateArrowPlan(node, [candidate(1, "pass"), candidate(2, "4c4d")], 2),
        ).toEqual([
            {
                usi: "4c4d",
                arrow: {
                    from: "4c",
                    to: "4d",
                    side: "gote",
                    emphasis: "secondary",
                    rank: 2,
                },
            },
        ]);
    });
});

describe("studyBoardArrowKind", () => {
    it.each([
        // 悪手・疑問手の局面 / 解析を入れている / 候補手の矢印を出す設定 / 印を出す設定
        [true, false, true, true, "verdict"],
        [true, false, true, false, "verdict"],
        [true, false, false, true, "verdict"],
        [true, false, false, false, null],
        [true, true, true, true, "candidates"],
        [true, true, true, false, "candidates"],
        [true, true, false, true, null],
        [true, true, false, false, null],
        [false, false, true, true, "candidates"],
        [false, true, true, false, "candidates"],
        [false, false, false, true, null],
        [false, true, false, true, null],
    ] as const)(
        "悪手 %s・解析 %s・候補手の矢印 %s・印 %s なら %s だけを出す",
        (isMistake, following, showsCandidates, showsMarks, kind) => {
            expect(studyBoardArrowKind({ isMistake, following, showsCandidates, showsMarks })).toBe(
                kind,
            );
        },
    );
});

it("結果の少ない AI を選んでも 1 番にし、同じ AI の設定の中で優先する結果を返す", () => {
    const { doc, ids } = createTestStudy([cp(5), cp(10)]);
    const spec = buildStudyLayerSpec({ ...TEST_LAYER_SPEC, appVersion: "0.0.0", nnue: null });
    const id = studyLayerId(spec);
    const compared = applyStudyOps(doc, [
        { type: "ensureLayer", spec, display: { label: "駒得" } },
        { type: "ensureLayer", spec: DEEP_SPEC, display: { label: "RAMU" } },
        putScoreOp(ids[0], cp(-5), { layerId: id }),
        putScoreOp(ids[1], cp(20), { layerId: DEEP_LAYER_ID, depth: 28 }),
    ]);
    const layers = studyComparisonLayers(compared, id);
    expect(layers.map((ai) => [ai.number, ai.layer?.id])).toEqual([
        [1, id],
        [2, TEST_LAYER_ID],
    ]);
    expect(layers.map((ai) => ai.count)).toEqual([1, 2]);
    expect(
        studyDisplayResults(compared, TEST_LAYER_ID, buildStudyStructureTree(compared).tree).get(
            ids[1],
        )?.layer.id,
    ).toBe(DEEP_LAYER_ID);
});

it("読み終えた深さの無い保存済みの結果は、表示に使わない", () => {
    const { doc, ids } = createTestStudy([cp(30), cp(32_001), cp(-32_001), cp(32_000)]);
    expect([
        ...studyDisplayResults(doc, TEST_LAYER_ID, buildStudyStructureTree(doc).tree).keys(),
    ]).toEqual([ids[0], ids[3]]);
});

it("結果の数が逆転しても AI の番号はノートのレイヤー順に保つ", () => {
    const { doc, ids } = createTestStudy([cp(5)]);
    const first = doc.layers[0];
    if (first.aliases) throw new Error("旧形式の層が必要です");
    const result = first.results[ids[0]];
    const other = (scale: number) => ({
        ...first,
        id: String(scale),
        spec: { ...first.spec, evaluation: { ...first.spec.evaluation, fvScale: scale } },
    });
    const b = other(32);
    const c = other(48);
    const more = { ...first.results, [ids[1]]: result };
    for (const [second, third] of [
        [{ ...b, results: more }, c],
        [b, { ...c, results: more }],
    ]) {
        const layers = studyComparisonLayers({ ...doc, layers: [first, second, third] }, first.id);
        expect(layers.map((ai) => [ai.number, ai.layer?.id])).toEqual([
            [1, first.id],
            [2, b.id],
            [3, c.id],
        ]);
    }
});

it("同じ AI の旧層が先でも比較の代表に新形式の層を選ぶ", () => {
    const { doc } = createTestStudy([cp(5)]);
    const legacy = doc.layers[0];
    const layer = toStudyLayerV2(legacy);
    const mixed = {
        ...doc,
        layers: [
            legacy,
            { ...layer, aliases: {}, spec: buildStudyLayerSpecV2(TEST_LAYER_SPEC) },
            {
                ...layer,
                aliases: {},
                id: "other",
                spec: buildStudyLayerSpecV2({
                    ...TEST_LAYER_SPEC,
                    evaluation: { ...TEST_LAYER_SPEC.evaluation, fvScale: 32 },
                }),
            },
        ],
    };
    expect(chooseStudyDisplayLayer(mixed, () => true)).toBe(layer.id);
    expect(studyComparisonLayers(mixed, layer.id)[0].layer?.id).toBe(layer.id);
});

describe("一覧の行の手掛かり", () => {
    it("戦型は決まった順に区切って並べ、決まらなければ null", () => {
        expect(studyOpeningLabel(["yagura", "snowroof"])).toBe("矢倉・雁木");
        expect(studyOpeningLabel(["white_ranging"])).toBe("後手振り飛車");
        expect(studyOpeningLabel([])).toBeNull();
    });

    it("表題が「先手 対 後手」のときだけ対局者の表示と重なるとみなす", () => {
        const meta = { blackName: "RAMU", whiteName: "Panda" };
        expect(studyTitleRepeatsPlayers("RAMU 対 Panda", meta)).toBe(true);
        expect(studyTitleRepeatsPlayers("RAMU 対 Panda 第 2 局", meta)).toBe(false);
        expect(studyTitleRepeatsPlayers("RAMU 対 Panda", { blackName: "RAMU" })).toBe(false);
    });

    it("手数と最初の手を棋譜の書き方で出し、手が無ければ null", () => {
        const preview = {
            finalSfen: "startpos",
            plies: 12,
            startSfen: "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1",
            firstMoves: ["7g7f", "3c3d", "8h2b+"],
            openings: [],
        };
        expect(studyFirstMovesLabel(preview, "japanese")).toBe("12 手 ☗7六歩 ☖3四歩 ☗2二角成");
        expect(studyFirstMovesLabel({ ...preview, firstMoves: [] }, "japanese")).toBeNull();
    });

    it("縮図の盤は最後の局面から作り、局面が無い・読めなければ null", () => {
        const board = studyPreviewBoard({
            finalSfen: "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1",
            plies: 0,
            startSfen: "startpos",
            firstMoves: [],
            openings: [],
        });
        expect(board?.["5i"]).toEqual({ owner: "sente", type: "K" });
        expect(studyPreviewBoard(null)).toBeNull();
        expect(
            studyPreviewBoard({
                finalSfen: "x",
                plies: 0,
                startSfen: "x",
                firstMoves: [],
                openings: [],
            }),
        ).toBeNull();
    });
});
