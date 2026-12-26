import { act, renderHook, waitFor } from "@testing-library/react";
import { expect, it } from "vitest";
import { createTestBook, HIRATE } from "./book-test-support";
import { useBookLine } from "./useBookLine";
import { choose, goTo, type SimilarOrigin, startView } from "./view";

const TREE = {
    "": "2g2f:44 7g7f:40",
    "2g2f": "8c8d:38 3c3d:41",
    "2g2f 8c8d": "2f2e:40",
    "7g7f": "3c3d:30",
};
const START = { start: HIRATE, startPly: 0, moves: [] };

function follow(tree = TREE) {
    const test = createTestBook(tree);
    const { additions } = test.book.getState();
    const hook = renderHook(({ view }) => useBookLine(test.book, view, additions), {
        initialProps: { view: startView(START) },
    });
    return { ...test, ...hook };
}

it("候補手が届く前から盤と手数を出し、届いたら 1 位の手で先へ延ばす", async () => {
    const { result } = follow();
    expect(result.current.current.ply).toBe(0);
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.settled).toBe(true));
    expect(result.current.loading).toBe(false);
    expect(result.current.moves).toEqual(["2g2f", "8c8d", "2f2e"]);
    expect(result.current.line.map(({ passed }) => passed)).toEqual([true, false, false, false]);
    expect(result.current.line.at(-1)?.known).toBe(false);
});

it("延ばした先へ進んでも、もう頼まない", async () => {
    const { result, rerender, requests } = follow();
    await waitFor(() => expect(result.current.settled).toBe(true));
    const asked = requests.length;
    rerender({ view: goTo(startView(START), 2, result.current.moves).view });
    expect(result.current.current).toMatchObject({ ply: 2, move: "8c8d", passed: true });
    expect(result.current.loading).toBe(false);
    await act(async () => undefined);
    expect(requests).toHaveLength(asked);
});

it("別の手を選ぶと、前の手順の先を捨てて引き直す", async () => {
    const { result, rerender } = follow();
    await waitFor(() => expect(result.current.settled).toBe(true));
    rerender({ view: choose(startView(START), "7g7f", result.current.moves).view });
    expect(result.current.moves).toEqual(["7g7f"]);
    // 延ばすときに通っていない局面なので、まだ引いていない。
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.moves).toEqual(["7g7f", "3c3d"]));
});

it("通った手が減ったら、前の手順の続きを残さずに引き直す", async () => {
    const { result, rerender } = follow();
    const passed = (...moves: string[]) => ({ view: startView({ ...START, moves }) });
    rerender(passed("2g2f", "3c3d"));
    await waitFor(() => expect(result.current.settled).toBe(true));
    rerender(passed("2g2f"));
    expect(result.current.moves).toEqual(["2g2f"]);
    await waitFor(() => expect(result.current.moves).toEqual(["2g2f", "8c8d", "2f2e"]));
    rerender(passed("7g7f"));
    await waitFor(() => expect(result.current.moves).toEqual(["7g7f", "3c3d"]));
    rerender(passed());
    await waitFor(() => expect(result.current.moves).toEqual(["2g2f", "8c8d", "2f2e"]));
});

it("指せない手があれば、その手前までを出して手数を知らせる", async () => {
    const { book } = createTestBook(TREE);
    const view = startView({ ...START, moves: ["2g2f", "2g2f", "8c8d"] });
    const { result } = renderHook(() => useBookLine(book, view, book.getState().additions));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.line).toHaveLength(2);
    expect(result.current.brokenAt).toBe(2);
});

it("読めなくなったら、盤と手順を残して理由を返す", async () => {
    const { book } = createTestBook(TREE);
    const gone = async () => Promise.reject(new Error("gone"));
    const broken = { ...book, position: gone, line: gone };
    const view = startView({ ...START, moves: ["2g2f"] }, 1);
    const { result } = renderHook(() => useBookLine(broken, view, book.getState().additions));
    await waitFor(() => expect(result.current.failure).toBe("crashed"));
    expect(result.current.current.move).toBe("2g2f");
    expect(result.current.loading).toBe(false);
});

it("似た局面の手順から始めても、探した元の手順の候補手を引く", async () => {
    const { book } = createTestBook(TREE);
    const similar: SimilarOrigin = {
        line: { ...START, moves: ["2g2f", "8c8d"] },
        from: "book",
        ply: 2,
        similar: null,
        found: [],
        index: 0,
    };
    const view = { ...startView({ ...START, moves: ["7g7f"] }), similar };
    const { result } = renderHook(() => useBookLine(book, view, book.getState().additions));
    await waitFor(() =>
        expect(result.current.origin.map(({ moves }) => moves.length)).toEqual([2, 2, 1]),
    );
});
