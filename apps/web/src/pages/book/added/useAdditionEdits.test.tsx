import type { AddedStep, BookLine, OpenBook } from "@shogi/book-client";
import { t } from "@shogi/i18n";
import { act, renderHook } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { expect, it, vi } from "vitest";
import { createTestBook, HIRATE } from "../book-test-support";
import { walkLine } from "../positions";
import { startView } from "../view";
import { type BookViewer, BookViewerContext } from "../viewer/context";
import { moveKey } from "../viewer/values";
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
    const markChanged = vi.fn();
    const viewer = {
        book,
        view: startView(LINE, 2),
        line: positions.map((at, i) => ({ ...points[i], ...at, passed: true })),
        current: { ...points[2], ...positions[2] },
        actions: { notify: vi.fn(), markChanged },
    } as unknown as BookViewer;
    const { result } = renderHook(useAdditionEdits, {
        wrapper: ({ children }: PropsWithChildren) => (
            <BookViewerContext value={viewer}>{children}</BookViewerContext>
        ),
    });
    const { sfen } = positions[2];
    const step: AddedStep = { sfen, ply: 2, usi: "2f2e", value: 60, depth: 20 };
    const added = await act(() => result.current.add([step]));
    expect(add).toHaveBeenCalledWith([step], LINE);
    expect(markChanged).toHaveBeenCalledOnce();
    return {
        value: added?.value,
        told: added?.withEarlier("足しました"),
        // 足した手そのものは、いつも光らせる。
        marked: (markChanged.mock.calls[0][0] as string[]).filter(
            (key) => key !== moveKey(sfen, "2f2e"),
        ),
    };
}

const keyOf = (index: number) => moveKey(walkLine(LINE)[index].sfen, LINE.moves[index]);
const UNCHANGED = { told: "足しました", marked: [] };

it("足した手の値が手前へ伝わったら、手順の手を全部光らせ、いちばん近い 1 手だけを知らせる", async () => {
    await expect(addTo({ "": "2g2f:60 7g7f:40", "2g2f": "8c8d:60" })).resolves.toEqual({
        value: 60,
        told: t("bookPage.analyze.movesEarlier", {
            told: "足しました",
            move: "☖8四歩",
            from: "+44",
            to: "+60",
        }),
        marked: [keyOf(0), keyOf(1)],
    });
});

it.each([
    ["gone", "bookPage.moves.unreadable"],
    ["permission", "bookPage.moves.unreadable"],
    ["crashed", "bookPage.added.failed"],
] as const)("定跡を読めずに足せなければ (%s)、その理由を知らせる", async (code, reason) => {
    const notify = vi.fn();
    const error = Object.assign(new Error(), { name: "BookError", code });
    const fail = async () => Promise.reject(error);
    const points = walkLine(LINE);
    const line = points.map((point) => ({ ...point, moves: [], passed: true }));
    const viewer = {
        book: { additions: { add: fail, importFile: fail } },
        view: startView(LINE, 2),
        line,
        current: line[2],
        actions: { notify },
    } as unknown as BookViewer;
    const { result } = renderHook(useAdditionEdits, {
        wrapper: ({ children }: PropsWithChildren) => (
            <BookViewerContext value={viewer}>{children}</BookViewerContext>
        ),
    });
    await expect(act(() => result.current.add([]))).resolves.toBeNull();
    expect(notify).toHaveBeenCalledExactlyOnceWith({ message: t(reason) });
    // 読めなかったのが、読み込もうとしたファイルなら、開いている定跡のこととは言わない。
    await act(() => result.current.importFile(new File([], "足した手.db")));
    expect(notify).toHaveBeenLastCalledWith({ message: t("bookPage.added.failed") });
});

it("手前の手の値が変わらなければ、変わったと言わない", async () => {
    // 手順の外の手だけが変わった。
    await expect(addTo({ "": "2g2f:44 7g7f:41", "2g2f": "8c8d:44" })).resolves.toEqual({
        value: 60,
        ...UNCHANGED,
    });
});

it("足した先の局面が定跡にあれば、足した値でなく、先の手から決まった値を返す", async () => {
    const after = { ...BEFORE, "2g2f 8c8d": "2f2e:0" };
    await expect(addTo(after)).resolves.toEqual({ value: 0, ...UNCHANGED });
});
