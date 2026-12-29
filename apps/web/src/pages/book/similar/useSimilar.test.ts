import type { AdditionsState, OpenBook, SimilarPosition } from "@shogi/book-client";
import { act, renderHook, waitFor } from "@testing-library/react";
import { useState } from "react";
import { expect, it, vi } from "vitest";
import { useSimilar } from "./useSimilar";

const additions = {} as AdditionsState;
const position = { sfen: "near", changes: 1 } as SimilarPosition;

/** 初めの探しだけが 1 つ見つけ、どれも終わらない。 */
function setup() {
    const similar = vi.fn<OpenBook["similar"]>(() => new Promise(() => {}));
    similar.mockImplementationOnce((_, onFound) => {
        onFound(position);
        return new Promise(() => {});
    });
    const book = { similar };
    const start = { sfen: "a", additions, ready: true, exclude: ["b"] };
    const { result, rerender } = renderHook(
        ({ sfen, additions, ...options }: typeof start) => {
            const [stopped, setStopped] = useState(false);
            const search = useSimilar(
                book,
                additions,
                { sfen },
                { ...options, stopped, setStopped },
            );
            return { ...search, setStopped };
        },
        { initialProps: start },
    );
    return {
        similar,
        now: () => [result.current.status, result.current.found.length],
        slow: () => result.current.slow,
        change: (next: Partial<typeof start>) => rerender({ ...start, ...next }),
        stop: () => act(() => result.current.stop()),
        retry: () => act(() => result.current.retry()),
        forget: () => act(() => result.current.setStopped(false)),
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
    expect(now()).toEqual(["searching", 0]);
    expect(similar).toHaveBeenCalledTimes(2);
});

it("やめた局面へ、ほかの局面から戻ったら、やめるまでの札を見せずに、また探す", () => {
    const { similar, now, change, stop, forget } = setup();
    stop();
    change({ sfen: "far", ready: false });
    forget();
    change({});
    expect(now()).toEqual(["searching", 0]);
    expect(similar).toHaveBeenCalledTimes(2);
});

it("終える前に離れた探しは、戻ったときに、そのときの札を見せない", () => {
    const { similar, now, change } = setup();
    expect(now()).toEqual(["searching", 1]);
    change({ sfen: "far" });
    change({});
    expect(now()).toEqual(["searching", 0]);
    expect(similar).toHaveBeenCalledTimes(3);
});

it("進みが届かなくても、2 秒を過ぎたら、長くかかっていると言う", () => {
    vi.useFakeTimers();
    try {
        const { slow, change } = setup();
        act(() => vi.advanceTimersByTime(1900));
        expect(slow()).toBe(false);
        act(() => vi.advanceTimersByTime(200));
        expect(slow()).toBe(true);
        change({ sfen: "far" });
        expect(slow()).toBe(false);
    } finally {
        vi.useRealTimers();
    }
});

it("終えた探しは、欄を作り直しても探し直さず、足した手が替われば探し直す", async () => {
    const similar = vi.fn<OpenBook["similar"]>(async (_, onFound) => onFound(position));
    const book = { similar };
    const start = (additions: AdditionsState) =>
        renderHook(() =>
            useSimilar(
                book,
                additions,
                { sfen: "a" },
                { ready: true, stopped: false, setStopped: () => undefined },
            ),
        );
    const first = start(additions);
    await waitFor(() => expect(first.result.current.status).toBe("done"));
    first.unmount();
    const { status, found } = start(additions).result.current;
    expect([status, found]).toEqual(["done", [position]]);
    expect(similar).toHaveBeenCalledOnce();
    expect(start({ ...additions }).result.current.status).toBe("searching");
    expect(similar).toHaveBeenCalledTimes(2);
});
