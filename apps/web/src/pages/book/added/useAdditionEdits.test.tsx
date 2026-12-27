import type { AddedStep, BookLine, OpenBook } from "@shogi/book-client";
import { act, renderHook } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { expect, it, vi } from "vitest";
import { createTestBook, HIRATE } from "../book-test-support";
import { walkLine } from "../positions";
import { startView } from "../view";
import { type BookViewer, BookViewerContext } from "../viewer/context";
import { useAdditionEdits } from "./useAdditionEdits";

const BEFORE = { "": "2g2f:44 7g7f:40", "2g2f": "8c8d:44" };
const LINE: BookLine = { start: HIRATE, startPly: 0, moves: ["2g2f", "8c8d"] };

/** 足して伝え直すと、定跡が `after` の値になる画面で、2 手目の局面に 1 手足す。 */
async function addTo(after: Record<string, string>) {
    const { book: before } = createTestBook(BEFORE);
    let shown = before;
    const add = vi.fn(async () => ({}));
    const book = {
        line: (...request: Parameters<OpenBook["line"]>) => shown.line(...request),
        additions: {
            add,
            settle: async () => {
                shown = createTestBook(after).book;
            },
        },
    } as unknown as OpenBook;
    const { positions } = await before.line(LINE);
    const points = walkLine(LINE);
    const viewer = {
        book,
        view: startView(LINE, 2),
        line: positions.map((at, i) => ({ ...points[i], ...at, passed: true })),
        current: { ...points[2], ...positions[2] },
        actions: { notify: vi.fn() },
    } as unknown as BookViewer;
    const { result } = renderHook(useAdditionEdits, {
        wrapper: ({ children }: PropsWithChildren) => (
            <BookViewerContext value={viewer}>{children}</BookViewerContext>
        ),
    });
    const { sfen } = positions[2];
    const step: AddedStep = { sfen, ply: 2, usi: "2f2e", value: 60, depth: 20 };
    const changed = await act(() => result.current.add([step]));
    expect(add).toHaveBeenCalledWith([step], LINE);
    return changed;
}

it("足した手の値が手前の手へ伝わったら、すぐ前の手の値がいくつからいくつになったかを返す", async () => {
    await expect(addTo({ "": "2g2f:60 7g7f:40", "2g2f": "8c8d:60" })).resolves.toEqual({
        value: 60,
        earlier: { move: "☖8四歩", from: 44, to: 60 },
    });
});

it("手前の手の値が変わらなければ、変わったと言わない", async () => {
    // 手順の外の手だけが変わった。
    await expect(addTo({ "": "2g2f:44 7g7f:41", "2g2f": "8c8d:44" })).resolves.toEqual({
        value: 60,
        earlier: null,
    });
});

it("足した先の局面が定跡にあれば、足した値でなく、先の手から決まった値を返す", async () => {
    const after = { ...BEFORE, "2g2f 8c8d": "2f2e:0" };
    await expect(addTo(after)).resolves.toEqual({ value: 0, earlier: null });
});
