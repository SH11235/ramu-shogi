import { applyStudyOps, type Player, type StudyScore } from "@shogi/app-core";
import { expect, it } from "vitest";
import { cp, createTestStudy } from "./study-test-support";
import {
    compareScores,
    type ExitColumn,
    type ExitRow,
    exitStatus,
    exitView,
    sortExits,
    studyExits,
} from "./studyExits";
import { studyGraphFromKifuTree } from "./studyTreeGraph";
import { buildStudyViewTree } from "./studyView";

it("末端だけを列挙し、途中のパスを子孫に引き継ぐ", () => {
    const { doc, ids } = createTestStudy();
    const branched = applyStudyOps(doc, [
        { type: "addMoves", parentId: ids[0], moves: ["pass", "3c3d", "2g2f"] },
    ]);
    const graph = studyGraphFromKifuTree(buildStudyViewTree(branched, null).tree);
    const exits = studyExits(graph.tree, (index) => ({
        id: graph.ids[index],
        source: null,
        analysis: null,
    }));
    expect(exits.map(({ ply, pass, mover }) => [ply, pass, mover])).toEqual([
        [4, false, "gote"],
        [3, true, "sente"],
    ]);
    expect(
        studyExits({ ...graph.tree, nodes: [{ ...graph.tree.nodes[0], children: [] }] }, () => ({
            source: null,
            analysis: null,
            id: "root",
        })),
    ).toEqual([]);
});
it("末端の親ごとに本譜側と兄弟の続きを調べる", () => {
    const { doc, ids } = createTestStudy();
    const branched = applyStudyOps(doc, [
        { type: "addMoves", parentId: ids[0], moves: ["5g5f"] },
        { type: "addMoves", parentId: ids[0], moves: ["4g4f"] },
        { type: "addMoves", parentId: ids[3], moves: ["4c4d", "4g4f"] },
        { type: "addMoves", parentId: ids[3], moves: ["5c5d"] },
        { type: "addMoves", parentId: ids[2], moves: ["6g6f", "4c4d"] },
        { type: "addMoves", parentId: ids[2], moves: ["6g6f", "5c5d"] },
        { type: "addMoves", parentId: ids[2], moves: ["6g6f", "6c6d"] },
    ]);
    const graph = studyGraphFromKifuTree(buildStudyViewTree(branched, null).tree);
    const exits = studyExits(graph.tree, (index) => ({
        id: graph.ids[index],
        source: null,
        analysis: null,
    }));
    expect(
        exits.map(({ id, unextended }) => [branched.tree.nodes[id].usiMove, unextended]),
    ).toEqual([
        ["8c8d", true],
        ["4g4f", false],
        ["5c5d", true],
        ["4c4d", false],
        ["5c5d", true],
        ["6c6d", true],
        ["5g5f", true],
        ["4g4f", true],
    ]);
});
const rows: ExitRow[] = [null, 20, 20, -10, null].map((n, id) => ({
    id: String(id),
    ply: 5 - id,
    label: "",
    mover: "sente",
    pass: false,
    unextended: false,
    analysis: n === null ? null : cp(n),
    source: n === null ? null : cp(-n),
}));
it.each<[ExitColumn, boolean, number[]]>([
    ["ply", true, [0, 1, 2, 3, 4]],
    ["ply", false, [4, 3, 2, 1, 0]],
    ["analysis", true, [2, 1, 3, 4, 0]],
    ["analysis", false, [3, 2, 1, 4, 0]],
    ["source", true, [3, 2, 1, 4, 0]],
    ["source", false, [2, 1, 3, 4, 0]],
])("%s の降順 %s。同値と欠測は短い順", (column, desc, ids) => {
    expect(
        exitView(rows, sortExits(rows, column, desc), "both", true, true).visible.map((r) =>
            Number(r.id),
        ),
    ).toEqual(ids);
});
it("読みが進んでも行を移さず、新しい値と状態を表示する", () => {
    const sort = sortExits(rows, "analysis", true);
    expect(exitStatus(exitView(rows, sort, "both", true, true), sort).status).toBe(
        "出口 5 件・解析の大きい順（先手よし）・値の無い 2 件は後ろ",
    );
    const next = rows.map((r) => (r.id === "3" ? { ...r, analysis: cp(90) } : r));
    const view = exitView(next, sort, "both", true, true);
    expect(view.visible.map((r) => Number(r.id))).toEqual([2, 1, 3, 4, 0]);
    expect(view.visible[2].analysis).toEqual(cp(90));
    expect(exitStatus(view, sort).status).toContain("並びはそのまま");
    expect(
        exitView(next, sortExits(next, "analysis", true), "both", true, true).visible[0].id,
    ).toBe("3");
});
it.each(["source", "ply"] as const)("%s 順は変更した値に追従する", (column) => {
    const sort = sortExits(rows, column, true);
    const next = rows.map((row) => (row.id === "4" ? { ...row, source: cp(200), ply: 20 } : row));
    expect(exitView(next, sort, "both", true, true).visible[0].id).toBe("4");
});

it("詰みと評価値を先手から見た順に比較する", () => {
    const mate = (winner: Player, plies: number | null): StudyScore => ({
        kind: "mate",
        winner,
        plies,
    });
    const ordered = [
        mate("gote", 1),
        mate("gote", 5),
        mate("gote", null),
        cp(-9999),
        cp(9999),
        mate("sente", null),
        mate("sente", 5),
        mate("sente", 1),
    ];
    for (const [i, score] of ordered.entries()) {
        expect(compareScores(score, { ...score })).toBe(0);
        for (const higher of ordered.slice(i + 1)) {
            expect(compareScores(score, higher)).toBeLessThan(0);
            expect(compareScores(higher, score)).toBeGreaterThan(0);
        }
    }
});

it("手番とパスで絞った後に除いた候補数を数える", () => {
    const mixed = rows.slice(0, 4).map((row, i) => ({
        ...row,
        pass: i < 2,
        unextended: i % 2 === 0,
        mover: i === 3 ? ("gote" as const) : ("sente" as const),
    }));
    const sort = sortExits(mixed, "source", true);
    for (const [pass, candidates, expected] of [
        [false, false, 3],
        [false, true, 1],
        [true, false, 1],
        [true, true, 0],
    ] as const) {
        const view = exitView(mixed, sort, "sente", pass, candidates);
        expect(view.visible).toHaveLength(expected);
        expect(view.excludedCandidates).toBe(candidates ? (pass ? 1 : 2) : 0);
        if (!expected)
            expect(view.empty).toBe(
                "パスを含む線と伸ばしていない候補を除いたので、出口はありません",
            );
    }
    const candidateOnly = exitView(mixed.slice(2, 3), sort, "both", true, true);
    expect(candidateOnly.empty).toBe("伸ばしていない候補を除いたので、出口はありません");
});
