import type { AheadRequest, OpenBook } from "@shogi/book-client";
import { act, renderHook } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { expect, it, vi } from "vitest";
import { createTestBook, HIRATE } from "../book-test-support";
import { useBookLine } from "../useBookLine";
import { type BookView, choose, goTo, startView } from "../view";
import { type BookViewer, BookViewerContext, useBookViewer } from "../viewer/context";
import { useAhead } from "./useAhead";

/** 1 位の手は 2六歩 → 3四歩 → 7六歩。7六歩からも、同じ局面に着く。 */
const { book } = createTestBook({
    "": "2g2f:44 7g7f:40",
    "2g2f": "3c3d:38",
    "2g2f 3c3d": "7g7f:40 9g9f:30",
    "7g7f": "3c3d:30",
    "7g7f 3c3d": "2g2f:30",
    "2g2f 3c3d 7g7f": "8c8d:40",
});
const OPENING = startView({ start: HIRATE, startPly: 0, moves: [] });

/** いまの局面の `visible` の先を調べる。`asked` は、頼まれた手順と手。 */
async function setUp(first: BookView, visible: string[]) {
    const asked = vi.fn<(line: string, moves: string[]) => void>();
    const client = {
        ...book,
        ahead: (request: AheadRequest, onMove, signal) => {
            asked(request.line.moves.join(" "), request.moves);
            return book.ahead(request, onMove, signal);
        },
    } as OpenBook;
    let view = first;
    const Viewer = ({ children }: PropsWithChildren) => {
        const state = book.getState();
        const viewer = { ...useBookLine(client, view, state.additions), book: client, state, view };
        return (
            <BookViewerContext value={viewer as unknown as BookViewer}>
                {children}
            </BookViewerContext>
        );
    };
    const settle = (ms = 20) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));
    const { result, rerender } = renderHook(() => useAhead(useBookViewer().current, visible), {
        wrapper: Viewer,
    });
    await settle();
    return {
        asked,
        settle,
        ahead: (usi: string) => result.current(usi),
        async show(next: BookView) {
            view = next;
            rerender();
            await settle();
        },
    };
}

it("いまの局面までの手順だけで調べるので、先へ進んで戻っても、すぐに同じ長さを出す", async () => {
    const { asked, ahead, show } = await setUp(OPENING, ["2g2f"]);
    expect(asked.mock.calls).toEqual([["", ["2g2f"]]]);
    expect(ahead("2g2f")).toMatchObject({ count: 3, replies: ["3c3d", "7g7f", "8c8d"] });
    // 2 位の手へ進んでから戻った所。
    const away = choose(OPENING, "7g7f", ["2g2f", "3c3d", "7g7f", "8c8d"]).view;
    await show(goTo(away, 0, ["7g7f", "3c3d"]).view);
    expect(ahead("2g2f")?.count).toBe(3);
    expect(asked).toHaveBeenCalledOnce();
});

it("前の局面へ戻るかは来た道で変わるので、同じ局面でも手順ごとに調べる", async () => {
    const at = (moves: string[]) => startView({ start: HIRATE, startPly: 0, moves }, 3);
    const { asked, settle, show } = await setUp(at(["2g2f", "3c3d", "7g7f"]), ["8c8d"]);
    await settle(200);
    await show(at(["7g7f", "3c3d", "2g2f"]));
    expect(asked.mock.calls.map(([line]) => line)).toEqual(["2g2f 3c3d 7g7f", "7g7f 3c3d 2g2f"]);
});

it("続けて送っている間は調べず、止まった局面でだけ調べる", async () => {
    const { asked, settle, show } = await setUp(OPENING, ["2g2f", "3c3d", "7g7f"]);
    const moves = ["2g2f", "3c3d", "7g7f"];
    for (const ply of [1, 2, 3]) {
        await show(startView({ start: HIRATE, startPly: 0, moves: moves.slice(0, ply) }, ply));
    }
    expect(asked.mock.calls.map(([line]) => line)).toEqual([""]);
    await settle(200);
    expect(asked.mock.calls.map(([line]) => line)).toEqual(["", "2g2f 3c3d 7g7f"]);
});
