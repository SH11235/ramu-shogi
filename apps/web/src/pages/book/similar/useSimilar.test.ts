import type { OpenBook, SimilarPosition } from "@shogi/book-client";
import { act, renderHook, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { useSimilar } from "./useSimilar";

const at = (sfen: string): SimilarPosition => ({
    sfen,
    turn: "sente",
    differences: [],
    changes: 1,
    places: 1,
    squares: [],
    best: null,
});

/** 探すのをやめて、同じ局面に戻る。 */
function setup(similar: OpenBook["similar"]) {
    const book = { similar: vi.fn(similar) };
    const { result, rerender } = renderHook(
        ({ board }: { board: string | null }) =>
            useSimilar(book, board === null ? null : { board }),
        { initialProps: { board: "9/9" as string | null } },
    );
    const leaveAndReturn = () => {
        rerender({ board: null });
        rerender({ board: "9/9" });
    };
    return { book, result, rerender, leaveAndReturn };
}

it("探し終えた局面に戻ったら、探し直さずに前の札を出す", async () => {
    const { book, result, rerender, leaveAndReturn } = setup(async (_, onFound) =>
        onFound(at("a")),
    );
    await waitFor(() => expect(result.current.status).toBe("done"));
    leaveAndReturn();
    expect([result.current.status, result.current.found.length]).toEqual(["done", 1]);
    expect(book.similar).toHaveBeenCalledTimes(1);
    book.similar.mockReturnValueOnce(new Promise(() => {}));
    rerender({ board: "8k/9" });
    expect([result.current.status, result.current.found.length]).toEqual(["searching", 0]);
    expect(book.similar).toHaveBeenCalledTimes(2);
});

it("やめた局面に戻っても、もう一度頼むまで探さない", () => {
    const { book, result, leaveAndReturn } = setup(() => new Promise(() => {}));
    act(() => result.current.stop());
    leaveAndReturn();
    expect(result.current.status).toBe("stopped");
    expect(book.similar).toHaveBeenCalledTimes(1);
    act(() => result.current.retry());
    expect(result.current.status).toBe("searching");
    expect(book.similar).toHaveBeenCalledTimes(2);
});

it("途中で離れたか、探せなかった局面に戻ったら、探し直す", async () => {
    const { book, result, leaveAndReturn } = setup(() => new Promise(() => {}));
    leaveAndReturn();
    expect(book.similar).toHaveBeenCalledTimes(2);
    book.similar.mockRejectedValueOnce(new Error("読めない"));
    leaveAndReturn();
    await waitFor(() => expect(result.current.status).toBe("failed"));
    leaveAndReturn();
    expect(book.similar).toHaveBeenCalledTimes(4);
});
