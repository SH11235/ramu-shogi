import type { AheadRequest, OpenBook } from "@shogi/book-client";
import { act, renderHook } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { expect, it, vi } from "vitest";
import { createTestBook, HIRATE } from "../book-test-support";
import { useBookLine } from "../useBookLine";
import { choose, goTo, startView } from "../view";
import { type BookViewer, BookViewerContext, useBookViewer } from "../viewer/context";
import { useAhead } from "./useAhead";

/** 1 位の手は 2六歩 → 8四歩 → 2五歩。 */
const { book } = createTestBook({
    "": "2g2f:44 7g7f:40",
    "2g2f": "8c8d:38",
    "2g2f 8c8d": "2f2e:40",
    "7g7f": "3c3d:30",
});

it("候補手の合流は、先に見ていた手によらず、1 位の手で延ばした手順で調べる", async () => {
    const asked = vi.fn<(line: readonly string[]) => void>();
    const client = {
        ...book,
        ahead: (request: AheadRequest) => {
            asked(request.line.moves);
            return Promise.resolve();
        },
    } as OpenBook;
    const opening = startView({ start: HIRATE, startPly: 0, moves: [] });
    // 2 位の手へ進んでから戻った所。
    const away = choose(opening, "7g7f", ["2g2f", "8c8d", "2f2e"]).view;
    const back = goTo(away, 0, ["7g7f", "3c3d"]).view;

    let view = opening;
    const Viewer = ({ children }: PropsWithChildren) => {
        const state = book.getState();
        const viewer = { ...useBookLine(client, view, state.additions), book: client, state, view };
        return (
            <BookViewerContext value={viewer as unknown as BookViewer}>
                {children}
            </BookViewerContext>
        );
    };
    const { rerender } = renderHook(() => useAhead(useBookViewer().current, ["2g2f"]), {
        wrapper: Viewer,
    });
    const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));
    await settle();
    const first = asked.mock.lastCall?.[0];
    expect(first).toEqual(["2g2f", "8c8d", "2f2e"]);
    view = back;
    rerender();
    await settle();
    expect(asked.mock.lastCall?.[0]).toEqual(first);
});
