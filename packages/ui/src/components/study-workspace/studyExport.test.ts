import {
    applyStudyOps,
    createStudyDocumentFromCsa,
    createStudyDocumentFromMoves,
    parseCsaGameRecord,
    studyChildNodeId,
} from "@shogi/app-core";
import { describe, expect, it } from "vitest";
import { cp, createTestStudy, createTwoLayerTestStudy, TEST_LAYER_ID } from "./study-test-support";
import { gameRecordStudyEndingMeta } from "./studyEntry";
import {
    exportStudyLineToCsa,
    exportStudyLineToKif,
    exportStudyPositionToSfen,
    studyLineHasPass,
} from "./studyExport";
import { parseKifuTextForStudy } from "./studyImport";
import { buildStudyViewTree, resolveStudyLine } from "./studyView";

describe("exportStudyLineToKif", () => {
    it("オンライン対局の投了を元の終端から書き出す", () => {
        const moves = ["7g7f", "3c3d"];
        const doc = createStudyDocumentFromMoves({
            id: createTestStudy().doc.id,
            title: "対局",
            origin: { kind: "game_record", ref: "saved-game" },
            startSfen: "startpos",
            moves,
            meta: gameRecordStudyEndingMeta({
                initialSfen: "startpos",
                moves,
                result: { winner: "w", reason: "resign" },
            }),
        });
        const { tree } = buildStudyViewTree(doc, null);
        const line = resolveStudyLine(tree, doc.meta.kifEndingNodeId);
        expect(exportStudyLineToKif(doc, tree, line)).toMatch(/\s3 投了\nまで2手で後手の勝ち/);
    });

    it.each([1, 42])("後手番開始（%i手目）の投了と勝敗は元の手順だけに書く", (firstPly) => {
        const ending = `${firstPly + 2} 投了\nまで${firstPly + 1}手で先手の勝ち`;
        const source = parseKifuTextForStudy(
            [
                "手合割：その他",
                `開始局面：lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL w - ${firstPly}`,
                `${firstPly} ３四歩(33)`,
                `${firstPly + 1} ７六歩(77)`,
                ending,
            ].join("\n"),
        );
        if (source.kind !== "moves") throw new Error("KIFを読み込めません");
        const doc = createStudyDocumentFromMoves({
            ...source,
            id: createTestStudy().doc.id,
            title: "投了",
            origin: { kind: "paste", ref: null },
        });
        const root = doc.tree.rootId;
        const first = studyChildNodeId(root, "3c3d");
        const terminal = studyChildNodeId(first, "7g7f");
        const variation = studyChildNodeId(first, "2g2f");
        const edited = applyStudyOps(doc, [
            { type: "addMoves", parentId: first, moves: ["2g2f"] },
            { type: "reorderChildren", parentId: first, value: [variation, terminal] },
        ]);
        const { tree } = buildStudyViewTree(edited, null);
        const original = exportStudyLineToKif(edited, tree, resolveStudyLine(tree, terminal));
        expect(original).toContain(ending);
        expect(original).toContain(`${firstPly} ３四歩(33)`);
        expect(parseKifuTextForStudy(original)).toMatchObject({ meta: source.meta });
        const legacy = {
            ...edited,
            meta: { ...edited.meta, kifEndingText: "3 投了\nまで2手で先手の勝ち" },
        };
        expect(exportStudyLineToKif(legacy, tree, resolveStudyLine(tree, terminal))).toContain(
            ending,
        );
        expect(exportStudyLineToKif(edited, tree, resolveStudyLine(tree, root))).not.toMatch(
            /投了|まで\d+手/,
        );
        expect(exportStudyLineToKif(edited, tree, [root, first])).not.toMatch(/投了|まで\d+手/);
        expect(
            exportStudyLineToKif(
                { ...edited, meta: { result: "WIN_BLACK", termination: "投了" } },
                tree,
                resolveStudyLine(tree, terminal),
            ),
        ).not.toContain("投了");
    });

    it.each(["1 切れ負け", "まで0手で時間切れにより後手の勝ち", "1 中断\nまで0手で中断"])(
        "初形の終局記録に無かった行を補わない (%s)",
        (ending) => {
            const source = parseKifuTextForStudy(`手合割：平手\n${ending}`);
            if (source.kind !== "moves") throw new Error("KIFを読み込めません");
            const doc = createStudyDocumentFromMoves({
                ...source,
                id: createTestStudy().doc.id,
                title: "終局",
                origin: { kind: "paste", ref: null },
            });
            const { tree } = buildStudyViewTree(doc, null);
            const kif = exportStudyLineToKif(doc, tree, [tree.rootId]);
            expect(
                kif
                    .split("\n")
                    .map((line) => line.trim())
                    .filter((line) => /^1 |^まで/.test(line))
                    .join("\n"),
            ).toBe(ending);
        },
    );

    it.each([false, true])(
        "取込値と研究解析を手ごとに混ぜずに書き出す（研究解析あり %s）",
        (analyzed) => {
            const base = createTestStudy([null, cp(22), null, null, null]);
            const layers = analyzed
                ? base.doc.layers
                : base.doc.layers.map((layer) => ({ ...layer, results: {} }));
            const doc = createStudyDocumentFromMoves({
                id: base.doc.id,
                title: "棋譜",
                origin: base.doc.origin,
                startSfen: "startpos",
                moves: ["7g7f", "3c3d", "2g2f", "8c8d"],
                annotations: [
                    { score: cp(0) },
                    { score: cp(-67) },
                    null,
                    { score: { kind: "mate", winner: "gote", plies: 3 } },
                ],
            });
            const study = { ...doc, layers };
            const { tree } = buildStudyViewTree(study, TEST_LAYER_ID);
            const line = resolveStudyLine(tree, tree.rootId);
            const kif = parseKifuTextForStudy(exportStudyLineToKif(study, tree, line));
            expect(kif.kind === "moves" && kif.annotations?.map((item) => item?.score)).toEqual(
                analyzed
                    ? [cp(22), null, null, null]
                    : [cp(0), cp(-67), null, { kind: "mate", winner: "gote", plies: 3 }],
            );
            const csa = parseCsaGameRecord(exportStudyLineToCsa(study, tree, line));
            expect(csa.annotations.map((item) => item?.evalCp ?? item?.mateWinner)).toEqual(
                analyzed ? [22, undefined, undefined, undefined] : [0, -67, undefined, "gote"],
            );
        },
    );

    it("同じ AI で最も深く読んだ値だけを KIF と CSA に書き出す", () => {
        const { doc } = createTwoLayerTestStudy();
        const first = doc.layers[0];
        if (first.aliases) throw new Error("旧形式の層が必要です");
        const other = {
            ...first,
            id: "other",
            spec: { ...first.spec, evaluation: { ...first.spec.evaluation, fvScale: 32 } },
        };
        const note = { ...doc, layers: [...doc.layers, other] };
        const { tree } = buildStudyViewTree(note, other.id);
        const line = resolveStudyLine(tree, tree.rootId);
        const kifScores = (layerId: string) => {
            const viewed = buildStudyViewTree(note, layerId).tree;
            const record = parseKifuTextForStudy(exportStudyLineToKif(note, viewed, line));
            return record.kind === "moves" && record.annotations?.map((item) => item?.score);
        };
        expect(kifScores(TEST_LAYER_ID)).toEqual([cp(40), cp(40), cp(40), cp(40)]);
        expect(
            parseCsaGameRecord(exportStudyLineToCsa(note, tree, line)).annotations.map(
                (item) => item?.evalCp,
            ),
        ).toEqual([-20, 45, undefined, undefined]);
    });

    it("0手で時間切れになった棋譜の対局日時と終局を同時に取り込む", () => {
        const text = [
            "開始日時：2026/12/02",
            "終了日時：2026/12/02 03:04",
            "手合割：平手",
            "手数----指手---------消費時間--",
            "1 切れ負け",
            "まで0手で時間切れにより後手の勝ち",
        ].join("\n");
        expect(parseKifuTextForStudy(text)).toMatchObject({
            meta: {
                playedAt: "2026/12/02",
                finishedAt: "2026/12/02 03:04",
                result: "WIN_WHITE",
                termination: "時間切れ",
            },
        });
    });

    it("KIFの年月日と分までの終了日時を、精度を変えずに往復する", () => {
        const { doc } = createTestStudy();
        const { tree } = buildStudyViewTree(doc, TEST_LAYER_ID);
        const meta = { playedAt: "2026/12/02", finishedAt: "2026/12/02 03:04" };
        const kif = exportStudyLineToKif(
            { ...doc, meta },
            tree,
            resolveStudyLine(tree, tree.rootId),
        );
        expect(kif.split("\n")).toEqual(
            expect.arrayContaining(["開始日時：2026/12/02", "終了日時：2026/12/02 03:04"]),
        );
        expect(parseKifuTextForStudy(kif)).toMatchObject({ meta });
        const unknown = exportStudyLineToKif(
            { ...doc, meta: { playedAt: "bad", finishedAt: "2026/12/02\n先手：別の棋士" } },
            tree,
            resolveStudyLine(tree, tree.rootId),
        );
        expect(unknown).not.toMatch(/(?:開始|終了)日時：/);
    });

    it.each(["2026/12/02 予定未定", "2026/99/99 25:99", "2026/02/29", "2026-02-30T00:00:00Z"])(
        "日時として成立しない見出し %s を書かない",
        (playedAt) => {
            const { doc } = createTestStudy();
            const { tree } = buildStudyViewTree(doc, TEST_LAYER_ID);
            const text = exportStudyLineToKif(
                { ...doc, meta: { playedAt } },
                tree,
                resolveStudyLine(tree, tree.rootId),
            );
            expect(text).not.toContain("開始日時：");
        },
    );

    it("表示中の手順を、対局者名・評価値・コメントつきの KIF にする（取り込み直すと同じ手順になる）", () => {
        const base = createTestStudy([cp(0), cp(30), cp(-20), null, null]);
        const doc = applyStudyOps(base.doc, [
            { type: "setComment", nodeId: base.ids[0], value: "開始局面のメモ" },
            { type: "setComment", nodeId: base.ids[2], value: "角道を開ける\n2 行目" },
        ]);
        const { tree } = buildStudyViewTree(doc, TEST_LAYER_ID);
        const line = resolveStudyLine(tree, tree.rootId);

        const kif = exportStudyLineToKif(doc, tree, line);

        expect(kif).toContain("先手：先手太郎");
        expect(kif).toContain("後手：後手花子");
        expect(kif).toContain("*開始局面のメモ");
        expect(kif).toContain("*角道を開ける\n*2 行目");
        expect(kif).toContain("*評価値=");
        // 開始局面のコメントは最初の手より前、2 手目のコメントは 2 手目と 3 手目の間に出る。
        const lines = kif.split("\n");
        const indexOf = (text: string): number => lines.findIndex((item) => item.includes(text));
        expect(indexOf("*開始局面のメモ")).toBeLessThan(indexOf("７六歩"));
        expect(indexOf("*角道を開ける")).toBeGreaterThan(indexOf("３四歩"));
        expect(indexOf("*角道を開ける")).toBeLessThan(indexOf("２六歩"));

        const source = parseKifuTextForStudy(kif);
        expect(source.kind).toBe("moves");
        if (source.kind !== "moves") return;
        expect(source.moves).toEqual(["7g7f", "3c3d", "2g2f", "8c8d"]);
    });

    it("解析の印で始まるコメントは、取り込み直しても本文と評価値を保つ", () => {
        const base = createTestStudy([cp(0), cp(30), null, null, null]);
        const comment = "評価値=+9999 (深さ99)\n#要確認\n*重要\n  *字下げ";
        const doc = applyStudyOps(base.doc, [
            { type: "setComment", nodeId: base.ids[0], value: "#開始" },
            { type: "setComment", nodeId: base.ids[1], value: comment },
        ]);
        const { tree } = buildStudyViewTree(doc, TEST_LAYER_ID);

        const kif = exportStudyLineToKif(doc, tree, resolveStudyLine(tree, tree.rootId));

        expect(kif).toContain("* 評価値=+9999 (深さ99)");
        const source = parseKifuTextForStudy(kif);
        expect(source.kind === "moves" && source.annotations?.[0]?.score).toEqual(cp(30));
        expect(source.kind === "moves" && source.rootComment).toBe("#開始");
        expect(source.kind === "moves" && source.comments?.[0]).toBe(comment);
    });

    it("指し手の無い平手のノートも、書き出したものを取り込み直せる", () => {
        const doc = createStudyDocumentFromMoves({
            id: "33333333-3333-4333-8333-333333333333",
            title: "平手",
            origin: { kind: "paste", ref: null },
            startSfen: "startpos",
            moves: [],
            meta: {},
        });
        const { tree } = buildStudyViewTree(doc, null);

        const source = parseKifuTextForStudy(
            exportStudyLineToKif(doc, tree, resolveStudyLine(tree, tree.rootId)),
        );

        expect(source).toMatchObject({ kind: "moves", moves: [] });
    });

    it("パスを含む手順も書き出せて、取り込み直すと同じ手順になる（KIF・SFEN とも）", () => {
        const moves = ["7g7f", "pass", "2g2f", "3c3d", "pass"];
        const doc = createStudyDocumentFromMoves({
            id: "44444444-4444-4444-8444-444444444444",
            title: "パス",
            origin: { kind: "paste", ref: null },
            startSfen: "startpos",
            moves,
            meta: {},
        });
        const { tree } = buildStudyViewTree(doc, null);
        const line = resolveStudyLine(tree, tree.rootId);

        const kif = exportStudyLineToKif(doc, tree, line);
        expect(kif).toContain("パス");
        expect(parseKifuTextForStudy(kif)).toMatchObject({ kind: "moves", moves });

        expect(
            parseKifuTextForStudy(exportStudyPositionToSfen(tree.startSfen, moves)),
        ).toMatchObject({ kind: "moves", moves });
    });

    it("変化を見ているときは、その変化の手順を書き出す", () => {
        const base = createTestStudy();
        const doc = applyStudyOps(base.doc, [
            { type: "addMoves", parentId: base.ids[1], moves: ["8c8d", "2g2f"] },
        ]);
        const { tree } = buildStudyViewTree(doc, null);
        const variation = tree.nodes.get(base.ids[1])?.children[1] ?? "";
        const line = resolveStudyLine(tree, variation);

        const source = parseKifuTextForStudy(exportStudyLineToKif(doc, tree, line));

        expect(source.kind === "moves" && source.moves).toEqual(["7g7f", "8c8d", "2g2f"]);
    });

    it("平手でない開始局面は、開始局面つきで書き出す（指し手が無くても取り込み直せる）", () => {
        const sfen = "4k4/9/9/9/9/9/9/9/4K4 b G 1";
        const doc = createStudyDocumentFromMoves({
            id: "22222222-2222-4222-8222-222222222222",
            title: "局面",
            origin: { kind: "paste", ref: null },
            startSfen: sfen,
            moves: [],
            meta: {},
        });
        const { tree } = buildStudyViewTree(doc, null);

        const kif = exportStudyLineToKif(doc, tree, resolveStudyLine(tree, tree.rootId));

        expect(kif).toContain(`開始局面：${sfen}`);
        expect(parseKifuTextForStudy(kif)).toEqual({ kind: "moves", startSfen: sfen, moves: [] });
    });
});

describe("exportStudyLineToCsa", () => {
    it("日付だけの値に時刻を足さず、ISO日時を棋譜に表示する時刻に直す", () => {
        const { doc } = createTestStudy();
        const iso = "2026-11-14T19:13:34.000Z";
        const local = new Date(iso);
        const time = [local.getHours(), local.getMinutes(), local.getSeconds()]
            .map((n) => String(n).padStart(2, "0"))
            .join(":");
        const dated = { ...doc, meta: { playedAt: "2026-2-3", finishedAt: iso } };
        const { tree } = buildStudyViewTree(dated, null);
        const csa = exportStudyLineToCsa(dated, tree, resolveStudyLine(tree, tree.rootId));
        expect(csa.split("\n")).toContain("$START_TIME:2026/02/03");
        const ending = csa.split("\n").find((line) => line.startsWith("$END_TIME:"));
        expect(ending?.endsWith(` ${time}`)).toBe(true);
    });

    it("対局の開始・終了日時をCSAの書き出しと研究ノートの再取り込みで保つ", () => {
        const base = createTestStudy();
        const doc = {
            ...base.doc,
            meta: { playedAt: "2026/11/15 04:08:26", finishedAt: "2026/11/15 04:13:34" },
        };
        const { tree } = buildStudyViewTree(doc, null);
        const csa = exportStudyLineToCsa(doc, tree, resolveStudyLine(tree, tree.rootId));
        expect(csa).toContain("$START_TIME:2026/11/15 04:08:26");
        expect(csa).toContain("$END_TIME:2026/11/15 04:13:34");
        const reopened = createStudyDocumentFromCsa({
            id: doc.id,
            title: doc.title,
            origin: doc.origin,
            csa,
        });
        expect(reopened.meta).toMatchObject(doc.meta);
    });

    it.each([
        ["sente", 100_000],
        ["gote", -100_000],
    ] as const)("0 手の mate は %s を勝者として書き出す", (winner, score) => {
        const { doc } = createTestStudy([null, { kind: "mate", winner, plies: 0 }]);
        const { tree } = buildStudyViewTree(doc, TEST_LAYER_ID);

        const csa = exportStudyLineToCsa(doc, tree, resolveStudyLine(tree, tree.rootId));

        expect(csa).toContain(`'** ${score}\n`);
        expect(parseCsaGameRecord(csa).annotations[0]?.mateWinner).toBe(winner);
    });

    it("表示中の手順を、対局者名・評価値・コメントつきの CSA にする（読み直すと同じ手順と評価値になる）", () => {
        const base = createTestStudy([cp(0), cp(30), cp(-20), null, null]);
        const doc = applyStudyOps(base.doc, [
            { type: "setComment", nodeId: base.ids[0], value: "開始局面のメモ" },
            { type: "setComment", nodeId: base.ids[2], value: "*印つき\n2 行目" },
        ]);
        const { tree } = buildStudyViewTree(doc, TEST_LAYER_ID);
        const line = resolveStudyLine(tree, tree.rootId);

        const csa = exportStudyLineToCsa(doc, tree, line);

        expect(csa).toContain("N+先手太郎\nN-後手花子\nPI\n+\n'開始局面のメモ\n+7776FU");
        expect(csa).toContain("-3334FU\n'** -20\n'※*印つき\n'2 行目\n+2726FU");
        const record = parseCsaGameRecord(csa);
        expect(record.startSfen).toBe("startpos");
        expect(record.moves).toEqual(["7g7f", "3c3d", "2g2f", "8c8d"]);
        expect(record.annotations.map((item) => item?.evalCp)).toEqual([
            30,
            -20,
            undefined,
            undefined,
        ]);
    });

    it("評価値や終局の記録に見えるコメントは、読み直しても指し手と評価値を壊さない", () => {
        const base = createTestStudy([cp(0), cp(30), cp(-20), null, null]);
        const doc = applyStudyOps(base.doc, [
            { type: "setComment", nodeId: base.ids[0], value: "* 9999" },
            { type: "setComment", nodeId: base.ids[1], value: "summary: 研究メモ" },
        ]);
        const { tree } = buildStudyViewTree(doc, TEST_LAYER_ID);

        const record = parseCsaGameRecord(
            exportStudyLineToCsa(doc, tree, resolveStudyLine(tree, tree.rootId)),
        );

        expect(record.moves).toEqual(["7g7f", "3c3d", "2g2f", "8c8d"]);
        expect(record.annotations[0]?.evalCp).toBe(30);
        expect(record.positionComments).toEqual({ 0: "* 9999", 1: "summary: 研究メモ" });
    });

    it("CSAを再取り込みすると、開始局面と各手のコメントが空行・字下げを含めて元に戻る", () => {
        const base = createTestStudy();
        const comments = ["開始\n\n※*注記", "  初手の読み  \n2行目", "rating: 研究メモ"];
        const doc = applyStudyOps(
            base.doc,
            comments.map((value, index) => ({
                type: "setComment",
                nodeId: base.ids[index],
                value,
            })),
        );
        const { tree } = buildStudyViewTree(doc, null);
        const csa = exportStudyLineToCsa(doc, tree, resolveStudyLine(tree, tree.rootId));
        const imported = createStudyDocumentFromCsa({ id: doc.id, origin: doc.origin, csa });
        expect(base.ids.slice(0, 3).map((id) => imported.tree.nodes[id].comment)).toEqual(comments);
        expect(
            parseKifuTextForStudy("V2.2\nN+下手\nN-上手\nPI82HI\n-\n'局面だけの注記"),
        ).toMatchObject({
            moves: [],
            meta: { blackName: "下手", whiteName: "上手" },
            rootComment: "局面だけの注記",
        });
    });

    it("平手でない開始局面・後手番からも書き出し、読み直すと同じ局面から始まる", () => {
        const sfen = "4k4/9/9/9/9/9/9/9/4K4 w G 1";
        const doc = createStudyDocumentFromMoves({
            id: "55555555-5555-4555-8555-555555555555",
            title: "局面",
            origin: { kind: "paste", ref: null },
            startSfen: sfen,
            moves: ["5a4b"],
            meta: {},
        });
        const { tree } = buildStudyViewTree(doc, null);

        const record = parseCsaGameRecord(
            exportStudyLineToCsa(doc, tree, resolveStudyLine(tree, tree.rootId)),
        );

        expect(record.startSfen).toBe(sfen);
        expect(record.moves).toEqual(["5a4b"]);
    });

    it("パスを含む手順は CSA にできないと分かる", () => {
        const doc = createStudyDocumentFromMoves({
            id: "66666666-6666-4666-8666-666666666666",
            title: "パス",
            origin: { kind: "paste", ref: null },
            startSfen: "startpos",
            moves: ["7g7f", "pass"],
            meta: {},
        });
        const { tree } = buildStudyViewTree(doc, null);
        const line = resolveStudyLine(tree, tree.rootId);

        expect(studyLineHasPass(tree, line)).toBe(true);
        expect(studyLineHasPass(tree, line.slice(0, 2))).toBe(false);
    });
});

describe("exportStudyPositionToSfen", () => {
    it("開始局面と手順を、USI の position の形にする", () => {
        expect(exportStudyPositionToSfen("startpos", [])).toBe("position startpos");
        expect(exportStudyPositionToSfen("startpos", ["7g7f", "3c3d"])).toBe(
            "position startpos moves 7g7f 3c3d",
        );
        // 平手は、SFEN で保存されていても startpos と書く。
        expect(
            exportStudyPositionToSfen(
                "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1",
                ["7g7f"],
            ),
        ).toBe("position startpos moves 7g7f");
        const sfen = "4k4/9/9/9/9/9/9/9/4K4 b G 1";
        expect(exportStudyPositionToSfen(sfen, ["G*5b"])).toBe(`position sfen ${sfen} moves G*5b`);
    });

    it("書き出した文字列は、そのまま研究ノートに取り込める", () => {
        const sfen = "4k4/9/9/9/9/9/9/9/4K4 b G 1";
        expect(parseKifuTextForStudy(exportStudyPositionToSfen(sfen, ["G*5b"]))).toEqual({
            kind: "moves",
            startSfen: sfen,
            moves: ["G*5b"],
        });
        expect(parseKifuTextForStudy(exportStudyPositionToSfen(sfen, []))).toEqual({
            kind: "moves",
            startSfen: sfen,
            moves: [],
        });
    });
});
