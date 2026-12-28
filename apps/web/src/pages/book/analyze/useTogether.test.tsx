import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it } from "vitest";
import { createTestBook, HIRATE } from "../book-test-support";
import { type BookViewer, BookViewerContext, type ViewerPosition } from "../viewer/context";
import { useTogether } from "./useTogether";

async function lineIn(tree: Record<string, string>, moves: string[]) {
    const { book } = createTestBook(tree);
    const { positions } = await book.line({ start: HIRATE, startPly: 0, moves });
    return positions as unknown as ViewerPosition[];
}

it("手を足すと一緒に入る手前の手を返し、足した後も、同じ局面にいる間は残す", async () => {
    const moves = ["9g9f", "3c3d"];
    let line = await lineIn({ "": "2g2f:40" }, moves);
    let reads = true;
    const wrapper = ({ children }: { children: ReactNode }) => (
        <BookViewerContext value={{ line, loading: false } as unknown as BookViewer}>
            {children}
        </BookViewerContext>
    );
    const { result, rerender } = renderHook(() => useTogether(line[2], reads), { wrapper });
    const names = () => result.current.map(({ usi }) => usi);
    expect(names()).toEqual(moves);

    line = await lineIn({ "": "2g2f:40 9g9f:50", "9g9f": "3c3d:50" }, [...moves, "7g7f"]);
    rerender();
    expect(names()).toEqual(moves);

    reads = false;
    rerender();
    expect(names()).toEqual([]);
});

it("同じ局面でも、別の手順で開き直したら、前の手順の手は残さない", async () => {
    let line = await lineIn({ "": "2g2f:40" }, ["9g9f", "3c3d"]);
    const wrapper = ({ children }: { children: ReactNode }) => (
        <BookViewerContext value={{ line, loading: false } as unknown as BookViewer}>
            {children}
        </BookViewerContext>
    );
    const { result, rerender } = renderHook(() => useTogether(line[line.length - 1], true), {
        wrapper,
    });
    expect(result.current).toHaveLength(2);
    line = [{ ...line[2], move: null }];
    rerender();
    expect(result.current).toEqual([]);
});

it("離れている間に手前の手だけを足したら、戻ったときには、前に見た手を一緒に入るとは言わない", async () => {
    const moves = ["9g9f", "3c3d"];
    const before = await lineIn({ "": "2g2f:40" }, moves);
    let line = before;
    let at = 2;
    let reads = true;
    const wrapper = ({ children }: { children: ReactNode }) => (
        <BookViewerContext value={{ line, loading: false } as unknown as BookViewer}>
            {children}
        </BookViewerContext>
    );
    const { result, rerender } = renderHook(() => useTogether(line[at], reads), { wrapper });
    const added = await lineIn({ "": "2g2f:40 9g9f:50", "9g9f": "3c3d:50" }, moves);
    for (const isReading of [true, false]) {
        [line, at, reads] = [before, 2, true];
        rerender();
        expect(result.current).toHaveLength(2);
        [at, reads] = [0, isReading];
        rerender();
        [line, at, reads] = [added, 2, true];
        rerender();
        expect(result.current).toEqual([]);
    }
});
