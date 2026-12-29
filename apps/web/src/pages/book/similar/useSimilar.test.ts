import type { AdditionsState, OpenBook, SimilarPosition } from "@shogi/book-client";
import { act, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { useSimilar } from "./useSimilar";

const additions = {} as AdditionsState;
const position = { sfen: "near", changes: 1 } as SimilarPosition;

/** 1 つ見つけて、終わらない探し。 */
function setup() {
    const similar = vi.fn<OpenBook["similar"]>((_, onFound) => {
        onFound(position);
        return new Promise(() => {});
    });
    const book = { similar };
    const start = { sfen: "a", additions, ready: true, exclude: ["b"] };
    const { result, rerender } = renderHook(
        ({ sfen, additions, ...options }: typeof start) =>
            useSimilar(book, additions, { sfen }, options),
        { initialProps: start },
    );
    return {
        similar,
        now: () => [result.current.status, result.current.found.length],
        change: (next: Partial<typeof start>) => rerender({ ...start, ...next }),
        stop: () => act(() => result.current.stop()),
        retry: () => act(() => result.current.retry()),
    };
}

it("やめた探しは、足した手と除く局面が替わっても始めず、頼まれたら始める", () => {
    const { similar, now, change, stop, retry } = setup();
    expect(now()).toEqual(["searching", 1]);
    stop();
    expect(now()).toEqual(["stopped", 1]);
    expect(similar.mock.lastCall?.[2]?.signal?.aborted).toBe(true);
    const added = { additions: { ...additions }, exclude: ["b", "c"] };
    change({ ...added, ready: false });
    change(added);
    expect(now()).toEqual(["stopped", 0]);
    expect(similar).toHaveBeenCalledOnce();
    retry();
    expect(now()).toEqual(["searching", 1]);
    expect(similar).toHaveBeenCalledTimes(2);
});

it("やめた局面へ、ほかの局面から戻ったら、また探す", () => {
    const { similar, now, change, stop } = setup();
    stop();
    change({ sfen: "far", ready: false });
    change({});
    expect(now()).toEqual(["searching", 1]);
    expect(similar).toHaveBeenCalledTimes(2);
});
