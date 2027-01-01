import {
    applyStudyOps,
    buildStudyLayerSpec,
    parseStudySfen,
    type StudyAnalysisResult,
    type StudyCandidate,
    type StudyDocument,
    studyLayerId,
} from "@shogi/app-core";
import { describe, expect, it } from "vitest";
import {
    cp,
    createTestStudy,
    putScoreOp,
    TEST_LAYER_ID,
    TEST_LAYER_SPEC,
} from "./study-test-support";
import { studyMoveVerdict } from "./studyMoveVerdict";
import {
    playableStudyLines,
    playableStudyLive,
    playableStudyPv,
    playableStudyResult,
    playableStudySource,
} from "./studyPlayable";
import { deriveStudyPositionInsights } from "./studyPositionInsights";
import {
    applyStudyLayerToTree,
    buildStudyStructureTree,
    studyBestCandidate,
    studyDisplayResults,
} from "./studyView";

const { doc, ids } = createTestStudy();
const { tree } = buildStudyStructureTree(doc);
const candidate = (rank: number, pv: string[], value = rank * -10): StudyCandidate => ({
    rank,
    score: cp(value),
    depth: 15,
    seldepth: null,
    pv,
});
const resultOf = (candidates: StudyCandidate[]): StudyAnalysisResult => ({
    ...putScoreOp(ids[0], cp(0)).result,
    candidates,
});
const lines = (result: StudyAnalysisResult) => result.candidates.map(({ rank, pv }) => [rank, pv]);

describe("playableStudyPv", () => {
    const start = parseStudySfen("lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1");

    it("途中から指せない手になる読み筋を、指せる所までにする", () => {
        expect(playableStudyPv(start, ["7g7f", "3c3d", "2h2c+", "3g3f"])).toEqual(["7g7f", "3c3d"]);
        expect(playableStudyPv(start, ["3h2h"])).toEqual([]);
        expect(playableStudyPv(start, ["P*5e"])).toEqual([]);
        expect(playableStudyPv(start, ["3c3d"])).toEqual([]);
        expect(playableStudyPv(start, ["読めない手"])).toEqual([]);
    });

    it("パスは、どの局面でも指せる手として進める", () => {
        expect(playableStudyPv(start, ["pass", "3c3d", "2g2f"])).toEqual(["pass", "3c3d", "2g2f"]);
    });

    it("全部指せる読み筋は、同じ配列のまま返す", () => {
        const pv = ["7g7f", "3c3d"];
        expect(playableStudyPv(start, pv)).toBe(pv);
    });
});

describe("playableStudyResult", () => {
    it("指せない手から始まる候補を外し、残りを 1 位から並べる", () => {
        const result = resultOf([
            candidate(1, ["3h2h"]),
            candidate(2, ["7g7f", "3c3d", "P*5e"]),
            candidate(3, ["2g2f"]),
        ]);
        const before = structuredClone(result);
        const playable = playableStudyResult(tree, ids[0], result);
        expect(lines(playable)).toEqual([
            [1, ["7g7f", "3c3d", "P*5e"]],
            [2, ["2g2f"]],
        ]);
        expect(studyBestCandidate(playable)?.score).toEqual(cp(-20));
        expect(result).toEqual(before);
    });

    it("指せる候補が 1 つも無ければ、候補を空にする", () => {
        const playable = playableStudyResult(
            tree,
            ids[0],
            resultOf([candidate(1, ["3h2h"], 350), candidate(2, ["P*5e"])]),
        );
        expect(lines(playable)).toEqual([]);
    });

    it("初めから読み筋の無い候補は外さず、直す所の無い結果は同じ値を返す", () => {
        const result = resultOf([candidate(1, []), candidate(2, ["7g7f"])]);
        expect(playableStudyResult(tree, ids[0], result)).toBe(result);
    });

    it("同じ局面の同じ結果は確かめ直さず、別の局面では確かめ直す", () => {
        const result = resultOf([candidate(1, ["7g7f", "7g7f"])]);
        const playable = playableStudyResult(tree, ids[0], result);
        expect(playableStudyResult(tree, ids[0], result)).toBe(playable);
        expect(lines(playableStudyResult(tree, ids[1], result))).toEqual([]);
    });
});

describe("playableStudyLines", () => {
    it("指せない候補を外したうえで、読み筋を指せる所までにする", () => {
        const result = resultOf([
            candidate(1, ["3h2h"]),
            candidate(2, ["7g7f", "3c3d", "P*5e"]),
            candidate(3, ["2g2f"]),
        ]);
        const before = structuredClone(result);
        const playable = playableStudyLines(tree, ids[0], result);
        expect(lines(playable)).toEqual([
            [1, ["7g7f", "3c3d"]],
            [2, ["2g2f"]],
        ]);
        expect(playableStudyLines(tree, ids[0], result)).toBe(playable);
        expect(result).toEqual(before);
    });

    it("直す所の無い結果は同じ値を返す", () => {
        const result = resultOf([candidate(1, ["7g7f", "3c3d"])]);
        expect(playableStudyLines(tree, ids[0], result)).toBe(result);
    });
});

it("読んでいる途中の候補も確かめ、同じ読みには同じ値を返す", () => {
    const base = { nodeId: ids[0], depth: 15, startedAt: 0 };
    const broken = {
        ...base,
        preview: resultOf([candidate(1, ["3h2h"]), candidate(2, ["7g7f"])]),
    };
    const playable = playableStudyLive(tree, broken);
    expect(playable.preview && lines(playable.preview)).toEqual([[1, ["7g7f"]]]);
    expect(playableStudyLive(tree, broken)).toBe(playable);
    const sound = { ...base, preview: resultOf([candidate(1, ["7g7f"])]) };
    expect(playableStudyLive(tree, sound)).toBe(sound);
    const waiting = { ...base, preview: null };
    expect(playableStudyLive(tree, waiting)).toBe(waiting);
});

it("棋譜に付いていた読み筋も指せる所までにし、1 手も指せなければ値だけにする", () => {
    const source = { kind: "csa", score: cp(80), elapsedMs: null };
    const pvOf = (pv: string[]) => playableStudySource(tree, ids[0], { ...source, pv });
    expect(pvOf(["7g7f", "7g7f"])).toEqual({ ...source, pv: ["7g7f"] });
    expect(pvOf(["3h2h"])).toEqual({ ...source, pv: null });
    const valueOnly = { ...source, pv: null };
    expect(playableStudySource(tree, ids[0], valueOnly)).toBe(valueOnly);
});

describe("指せない候補を含む記録", () => {
    const { doc: scored, ids: scoredIds } = createTestStudy([cp(0), cp(20), cp(900)]);
    const withCandidates = (candidates: StudyCandidate[]): StudyDocument => {
        const put = putScoreOp(scoredIds[1], cp(20), { depth: 20 });
        return applyStudyOps(scored, [{ ...put, result: { ...put.result, candidates } }]);
    };
    const show = (candidates: StudyCandidate[]) => {
        const note = withCandidates(candidates);
        const structure = buildStudyStructureTree(note).tree;
        const results = studyDisplayResults(note, TEST_LAYER_ID, structure);
        const { highlightKinds } = deriveStudyPositionInsights({
            doc: note,
            currentNodeId: scoredIds[2],
            results,
        });
        return {
            note,
            value: applyStudyLayerToTree(structure, note, TEST_LAYER_ID).nodes.get(scoredIds[1])
                ?.eval?.scoreCp,
            verdict: studyMoveVerdict({
                tree: structure,
                nodeId: scoredIds[2],
                results,
                highlightKinds,
                visibleMainLine: null,
            }),
        };
    };

    it("指せる候補の先頭が、最善手とその局面の評価値になる", () => {
        const { verdict, value, note } = show([
            candidate(1, ["3h2h"], -300),
            candidate(2, ["8c8d", "2g2f"], 20),
        ]);
        expect(verdict).toMatchObject({ kind: "blunder", best: { usi: "8c8d", score: cp(20) } });
        expect(value).toBe(20);
        const stored = note.layers[0]?.results[scoredIds[1]];
        expect(stored?.candidates.map(({ pv }) => pv[0])).toEqual(["3h2h", "8c8d"]);
    });

    it("指せる候補が無ければ、その局面の評価値も、次の手の判定も出さない", () => {
        const { verdict, value } = show([candidate(1, ["3h2h"], 20)]);
        expect(verdict).toBeNull();
        expect(value).toBeUndefined();
    });

    it("深い記録の候補が 1 つも指せなければ、同じ AI の別の記録を使う", () => {
        const spec = buildStudyLayerSpec({
            ...TEST_LAYER_SPEC,
            appVersion: "0.0.0",
            nnue: { sha256: "a".repeat(64), fvScale: 24 },
            limits: { timeMs: 9_000, depth: 64 },
        });
        const put = putScoreOp(scoredIds[1], cp(500), { layerId: studyLayerId(spec), depth: 40 });
        const scoreWith = (usi: string) => {
            const note = applyStudyOps(scored, [
                { type: "ensureLayer", spec, display: { label: "RAMU" } },
                { ...put, result: { ...put.result, candidates: [candidate(1, [usi], 500)] } },
            ]);
            const structure = buildStudyStructureTree(note).tree;
            const picked = studyDisplayResults(note, TEST_LAYER_ID, structure).get(scoredIds[1]);
            return picked && studyBestCandidate(picked.result)?.score;
        };
        expect(scoreWith("8c8d")).toEqual(cp(500));
        expect(scoreWith("3h2h")).toEqual(cp(20));
    });
});
