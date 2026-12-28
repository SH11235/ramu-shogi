import type { AheadRequest, BookState, OpenBook } from "@shogi/book-client";
import { act, renderHook } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { expect, it, vi } from "vitest";
import { createTestBook, HIRATE } from "../book-test-support";
import { useBookLine } from "../useBookLine";
import { startView } from "../view";
import { type BookViewer, BookViewerContext, useBookViewer } from "../viewer/context";
import { useWholes } from "./useWholes";

const VIEW = startView({ start: HIRATE, startPly: 0, moves: [] });
const { book: before } = createTestBook({ "": "2g2f:44", "2g2f": "3c3d:38" });
const { book: after } = createTestBook({
    "": "2g2f:44",
    "2g2f": "3c3d:38",
    "2g2f 3c3d": "7g7f:40",
});

it("足した手が替わったら、開いてある続きを読み直し、届くまでは前のものを出しておく", async () => {
    let source: Pick<OpenBook, "continuation"> = before;
    const asked = vi.fn((request: Omit<AheadRequest, "moves"> & { move: string }) => request.move);
    const book = {
        ...before,
        continuation: (request, signal) => {
            asked(request);
            return source.continuation(request, signal);
        },
    } as OpenBook;
    let state: BookState = before.getState();
    const Viewer = ({ children }: PropsWithChildren) => {
        const viewer = { ...useBookLine(book, VIEW, state.additions), book, state, view: VIEW };
        return (
            <BookViewerContext value={viewer as unknown as BookViewer}>
                {children}
            </BookViewerContext>
        );
    };
    const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));
    const { result, rerender } = renderHook(() => useWholes(useBookViewer().current, ["2g2f"]), {
        wrapper: Viewer,
    });
    await settle();
    expect(result.current("2g2f")?.replies).toEqual(["3c3d"]);
    rerender();
    await settle();
    expect(asked).toHaveBeenCalledOnce();

    source = after;
    state = { ...state, additions: { ...state.additions, moves: 1 } };
    rerender();
    expect(result.current("2g2f")?.replies).toEqual(["3c3d"]);
    await settle();
    expect(result.current("2g2f")?.replies).toEqual(["3c3d", "7g7f"]);
    expect(asked).toHaveBeenCalledTimes(2);
});
