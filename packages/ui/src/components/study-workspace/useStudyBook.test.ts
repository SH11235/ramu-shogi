import type { YaneuraOuBook, YaneuraOuBookMove } from "@shogi/app-core";
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { createTestStudy, TEST_LAYER_ID } from "./study-test-support";
import { buildStudyViewTree } from "./studyView";
import { useStudyBook } from "./useStudyBook";

const openYaneuraOuBook = vi.fn<(file: Blob) => Promise<YaneuraOuBook>>();
vi.mock("@shogi/app-core", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@shogi/app-core")>()),
    openYaneuraOuBook: (file: Blob) => openYaneuraOuBook(file),
}));

const { doc, ids } = createTestStudy();
const tree = buildStudyViewTree(doc, TEST_LAYER_ID).tree;
const nodeAt = (ply: number) => {
    const node = tree.nodes.get(ids[ply]);
    if (!node) throw Error(`${ply} 手目の局面がありません`);
    return node;
};

/** 引いた結果を、試験の中で好きな順に返せる定跡。 */
function deferredBook() {
    const pending = new Map<
        string,
        { resolve: (moves: YaneuraOuBookMove[] | null) => void; reject: (error: Error) => void }
    >();
    const book: YaneuraOuBook = {
        size: 1,
        lookup: (key) =>
            new Promise((resolve, reject) => {
                pending.set(key, { resolve, reject });
            }),
    };
    const settle = (index: number) => [...pending.values()][index];
    return { book, settle };
}

const move = (usi: string): YaneuraOuBookMove => ({ usi, value: 0, depth: null, count: null });

describe("useStudyBook の引く順序", () => {
    it("局面を移ったあとに届いた前の局面の結果や失敗は出さない", async () => {
        const { book, settle } = deferredBook();
        openYaneuraOuBook.mockResolvedValue(book);
        const { result, rerender } = renderHook(({ ply }) => useStudyBook(nodeAt(ply), new Set()), {
            initialProps: { ply: 0 },
        });
        act(() => result.current.openFile(new File([""], "book.db")));
        await waitFor(() => expect(settle(0)).toBeDefined());
        rerender({ ply: 1 });
        await waitFor(() => expect(settle(1)).toBeDefined());

        await act(async () => settle(1).resolve([move("3c3d")]));
        await act(async () => settle(0).reject(new Error("読めない")));
        await act(async () => settle(0).resolve([move("7g7f")]));
        expect(result.current.state).toEqual({
            kind: "ready",
            fileName: "book.db",
            moves: [{ usi: "3c3d", value: 0, count: null, inNote: false }],
        });
    });

    it("引けなかった局面だけをエラーにし、次の局面では引き直す", async () => {
        const { book, settle } = deferredBook();
        openYaneuraOuBook.mockResolvedValue(book);
        const { result, rerender } = renderHook(({ ply }) => useStudyBook(nodeAt(ply), new Set()), {
            initialProps: { ply: 0 },
        });
        act(() => result.current.openFile(new File([""], "book.db")));
        await waitFor(() => expect(settle(0)).toBeDefined());
        await act(async () => settle(0).reject(new Error("読めない")));
        expect(result.current.state).toMatchObject({ kind: "error" });
        rerender({ ply: 1 });
        await waitFor(() => expect(settle(1)).toBeDefined());
        await act(async () => settle(1).resolve(null));
        expect(result.current.state).toEqual({ kind: "ready", fileName: "book.db", moves: null });
    });
});
