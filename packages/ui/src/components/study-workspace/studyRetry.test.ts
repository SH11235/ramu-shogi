import {
    applyStudyOps,
    type StudyCandidate,
    type StudyScore,
    studyChildNodeId,
} from "@shogi/app-core";
import { describe, expect, it } from "vitest";
import { buildStudyReviewItems } from "./StudyReviewList";
import { cp, createTestStudy, putScoreOp, TEST_LAYER_ID } from "./study-test-support";
import { deriveStudyPositionInsights } from "./studyPositionInsights";
import {
    judgeStudyRetryMove,
    type StudyRetryItem,
    studyRetryItems,
    studyRetryMarks,
} from "./studyRetry";
import { buildStudyStructureTree, studyDisplayResults } from "./studyView";

const candidate = (rank: number, move: string, score: StudyScore): StudyCandidate => ({
    rank,
    score,
    depth: 15,
    seldepth: null,
    pv: [move],
});

/** 2 手目 ☖3四歩 が悪手（+20 → +900）。1 手前の候補は `candidates`。 */
const setup = (
    candidates = [
        candidate(1, "8c8d", cp(20)),
        candidate(2, "4a3b", cp(80)),
        candidate(3, "9c9d", cp(500)),
    ],
) => {
    const { doc, ids } = createTestStudy([cp(0), cp(20), cp(900)]);
    const base = putScoreOp(ids[1], cp(20), { depth: 20 });
    if (base.type !== "putAnalysis") throw new Error("解析の操作ではない");
    const branch = studyChildNodeId(ids[1], "5c5d");
    const analyzed = applyStudyOps(doc, [
        { ...base, result: { ...base.result, candidates } },
        { type: "addMoves", parentId: ids[1], moves: ["5c5d"] },
        putScoreOp(branch, cp(60)),
    ]);
    const { tree } = buildStudyStructureTree(analyzed);
    const results = studyDisplayResults(analyzed, TEST_LAYER_ID, tree);
    const { highlights } = deriveStudyPositionInsights({
        doc: analyzed,
        currentNodeId: ids[1],
        results,
    });
    const items = studyRetryItems({
        items: buildStudyReviewItems({
            doc: analyzed,
            tree,
            line: ids,
            highlights,
            visibleMainLine: null,
            shownResults: results,
        }),
        tree,
        results,
        visibleMainLine: null,
    });
    const judge = (usi: string) =>
        judgeStudyRetryMove({
            item: items[0] as StudyRetryItem,
            usi,
            tree,
            results,
            visibleMainLine: null,
        });
    return { ids, tree, items, judge };
};

describe("studyRetryItems", () => {
    it("悪手・疑問手を、1 手前の局面を問題にして並べる", () => {
        const { ids, items } = setup();
        expect(items).toEqual([
            { nodeId: ids[2], parentId: ids[1], ply: 2, side: "gote", kind: "blunder" },
        ]);
    });

    it("最善手が指した手と同じ・パス・分からないときは、答えが無いので問題にしない", () => {
        expect(setup([candidate(1, "3c3d", cp(20))]).items).toEqual([]);
        expect(setup([candidate(1, "pass", cp(20))]).items).toEqual([]);
        expect(setup([{ ...candidate(1, "8c8d", cp(20)), pv: [] }]).items).toEqual([]);
    });
});

describe("judgeStudyRetryMove", () => {
    it("最善手と、落差が疑問手に届かない候補を正解にする", () => {
        const { judge } = setup();
        expect(judge("8c8d")).toEqual({ usi: "8c8d", outcome: "best", score: cp(20) });
        expect(judge("4a3b")).toEqual({ usi: "4a3b", outcome: "good", score: cp(80) });
    });

    it("落差の大きい候補と、実際に指した手は外れにする", () => {
        const { judge } = setup();
        expect(judge("9c9d")).toMatchObject({ outcome: "dubious", score: cp(500) });
        expect(judge("3c3d")).toEqual({ usi: "3c3d", outcome: "blunder", score: cp(900) });
    });

    it("候補に無くても、変化として解析してあればその値で判定する", () => {
        expect(setup().judge("5c5d")).toEqual({ usi: "5c5d", outcome: "good", score: cp(60) });
    });

    it("候補と変化の両方に値があれば、深く読んだほうで判定する", () => {
        const branch = (depth: number) =>
            setup([
                candidate(1, "8c8d", cp(20)),
                { ...candidate(2, "5c5d", cp(700)), depth },
            ]).judge("5c5d");
        // 変化の局面の深さ 15 は、1 手前から数えると 16。
        expect(branch(15)).toMatchObject({ outcome: "good", score: cp(60) });
        expect(branch(16)).toMatchObject({ outcome: "blunder", score: cp(700) });
    });

    it("値の無い手は、よいとも悪いとも言わない", () => {
        expect(setup().judge("1c1d")).toEqual({ usi: "1c1d", outcome: "unknown", score: null });
    });
});

describe("judgeStudyRetryMove の詰みと成り・打つ手", () => {
    const mate = (winner: "sente" | "gote"): StudyScore => ({ kind: "mate", winner, plies: 7 });

    it("自玉が詰まされる手は外れ、同じく勝ちの詰みは正解にする", () => {
        const { judge } = setup([
            candidate(1, "8c8d", mate("gote")),
            candidate(2, "4a3b", mate("gote")),
            candidate(3, "9c9d", mate("sente")),
        ]);
        expect(judge("4a3b").outcome).toBe("good");
        expect(judge("9c9d").outcome).toBe("blunder");
    });

    it("成りと不成、打つ手は、別の手として見分ける", () => {
        const { ids, tree, items } = setup();
        const candidates = [candidate(1, "8c8d+", cp(20)), candidate(2, "P*5e", cp(40))];
        const { result } = putScoreOp(ids[1], cp(20));
        const judge = (usi: string) =>
            judgeStudyRetryMove({
                item: items[0] as StudyRetryItem,
                usi,
                tree,
                results: new Map([[ids[1], { result: { ...result, candidates } }]]),
                visibleMainLine: null,
            });
        expect(judge("8c8d+").outcome).toBe("best");
        expect(judge("8c8d").outcome).toBe("unknown");
        expect(judge("P*5e").outcome).toBe("good");
    });
});

describe("studyRetryMarks", () => {
    it("答える前は実際に指した手を示し、答えを開くと、最善だった手の矢印だけにする", () => {
        const { items, tree } = setup();
        const base = { item: items[0], attempt: null, best: { usi: "8c8d" } };
        const summary = (marks: ReturnType<typeof studyRetryMarks>) =>
            marks.map((mark) =>
                "emphasis" in mark ? [mark.emphasis, mark.to, mark.label] : mark.verdict,
            );
        const played = ["played", "3d", "実戦"];
        const answer = ["review", "8d", "最善だった手"];
        expect(summary(studyRetryMarks({ ...base, revealed: false }, tree))).toEqual([played]);
        expect(summary(studyRetryMarks({ ...base, revealed: true }, tree))).toEqual([answer]);
        const wrong = { usi: "9c9d", outcome: "dubious", score: cp(500) } as const;
        expect(
            summary(studyRetryMarks({ ...base, attempt: wrong, revealed: false }, tree)),
        ).toEqual([played, ["tried", "9d", "答えた手"], "dubious"]);
        const repeated = { usi: "3c3d", outcome: "dubious", score: cp(500) } as const;
        expect(
            summary(studyRetryMarks({ ...base, attempt: repeated, revealed: false }, tree)),
        ).toEqual([["tried", "3d", "答えた手"], "dubious"]);
        expect(summary(studyRetryMarks({ ...base, attempt: wrong, revealed: true }, tree))).toEqual(
            [answer],
        );
        const same = { usi: "3c3d", outcome: "blunder", score: cp(900) } as const;
        expect(summary(studyRetryMarks({ ...base, attempt: same, revealed: true }, tree))).toEqual([
            answer,
            "blunder",
        ]);
        const right = { usi: "8c8d", outcome: "best", score: cp(20) } as const;
        expect(studyRetryMarks({ ...base, attempt: right, revealed: false }, tree)).toEqual([]);
    });
});
