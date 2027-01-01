import { applyStudyOps, type StudyDocument } from "@shogi/app-core";
import { act, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { buildStudyReviewItems } from "./StudyReviewList";
import { cp, createTestStudy, putScoreOp, TEST_LAYER_ID } from "./study-test-support";
import { deriveStudyPositionInsights } from "./studyPositionInsights";
import { buildStudyStructureTree, studyDisplayResults } from "./studyView";
import { useStudyRetry } from "./useStudyRetry";

// 2 手目 ☖3四歩（最善 ☖8四歩）と 3 手目 ☗2六歩（最善 ☗6六歩）が悪手。
const { doc, ids } = createTestStudy([cp(0), cp(20), cp(900), cp(-900)]);
const analyzed = applyStudyOps(doc, [
    putScoreOp(ids[1], cp(20), { depth: 20, pv: ["8c8d"] }),
    putScoreOp(ids[2], cp(900), { depth: 20, pv: ["6g6f"] }),
]);

const clearSelection = vi.fn();
const useRetryOf = (current: StudyDocument) => {
    const { tree } = buildStudyStructureTree(current);
    const results = studyDisplayResults(
        current,
        TEST_LAYER_ID,
        buildStudyStructureTree(current).tree,
    );
    return useStudyRetry({
        tree,
        results,
        visibleMainLine: null,
        currentNodeId: ids[1],
        preferredSide: "gote",
        navigateTo: () => {},
        clearSelection,
        reviewItems: buildStudyReviewItems({
            doc: current,
            tree,
            line: ids,
            visibleMainLine: null,
            shownResults: results,
            highlights: deriveStudyPositionInsights({
                doc: current,
                currentNodeId: ids[1],
                results,
            }).highlights,
        }),
    });
};

const renderRetry = () => {
    const view = renderHook(({ current }) => useRetryOf(current), {
        initialProps: { current: analyzed },
    });
    act(() => view.result.current.start());
    return view;
};

it("解いている間に解析が進んで最善手が変わっても、始めたときの答えで採点する", () => {
    const { result, rerender } = renderRetry();
    rerender({
        current: applyStudyOps(analyzed, [putScoreOp(ids[1], cp(20), { depth: 30, pv: ["9c9d"] })]),
    });
    act(() => result.current.answer("8c8d"));
    expect(result.current.state).toMatchObject({
        attempt: { outcome: "best" },
        playedScore: cp(900),
    });
});

it("側を替えて戻ると、その側を 1 問目から数え直し、反対側の記録は残す", () => {
    const { result } = renderRetry();
    act(() => result.current.answer("8c8d"));
    expect(result.current.state).toMatchObject({ side: "gote", solvedCount: 1 });
    act(() => result.current.selectSide("sente"));
    expect(result.current.state).toMatchObject({ index: 0, total: 1, solvedCount: 0 });
    act(() => result.current.answer("6g6f"));
    act(() => result.current.selectSide("gote"));
    expect(result.current.state).toMatchObject({ index: 0, solvedCount: 0, attempt: null });
});

it("合法手を調べている間に終えた・飛ばした問題の答えは捨てる", () => {
    const { result } = renderRetry();
    const late = result.current.answer;
    act(() => result.current.next());
    act(() => late("8c8d"));
    expect(result.current.state).toMatchObject({ index: 1, attempt: null, solvedCount: 0 });
    clearSelection.mockClear();
    act(() => result.current.end());
    expect(clearSelection).toHaveBeenCalled();
    act(() => late("8c8d"));
    expect(result.current.state).toBeNull();
});

it("続けて指した手の合法手が同時に届いても、先の正解を後の手で上書きしない", () => {
    const { result } = renderRetry();
    const { answer } = result.current;
    act(() => {
        answer("8c8d");
        answer("9c9d");
    });
    expect(result.current.state).toMatchObject({ attempt: { outcome: "best" }, solvedCount: 1 });
});
