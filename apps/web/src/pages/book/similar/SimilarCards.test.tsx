import type { SimilarPosition } from "@shogi/book-client";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { HIRATE } from "../book-test-support";
import { type BookViewer, BookViewerContext } from "../viewer/context";
import { SimilarCards } from "./SimilarCards";
import type { SimilarSearch } from "./useSimilar";

const searching: SimilarSearch = {
    found: [],
    status: "searching",
    slow: false,
    percent: null,
    stop: () => undefined,
    retry: () => undefined,
};

describe("探している間", () => {
    it.each([
        [null, "似た局面を探しています"],
        [{ done: 2, total: 5 }, "初めてなので準備しています 40%"],
    ])("索引の進み %o なら、%s", (indexing, text) => {
        render(
            <SimilarCards
                search={searching}
                indexing={indexing}
                flipped={false}
                onSelect={() => undefined}
            />,
        );
        expect(screen.getByRole("status").textContent).toContain(text);
    });

    it("前の札を残して長引いたら、知らせを札の上に出し、読み直しを待つ間は空の段を上に出さない", () => {
        const cards = (state: { slow: boolean; stale?: boolean; waiting?: boolean }) => (
            <SimilarCards
                search={{ ...searching, slow: state.slow }}
                indexing={null}
                flipped={false}
                stale={state.stale}
                waiting={state.waiting}
                onSelect={() => undefined}
            />
        );
        const { rerender } = render(cards({ slow: true, stale: true }));
        const isFirst = () =>
            screen.getByRole("status").parentElement?.className.includes("order-first");
        expect(isFirst()).toBe(true);
        rerender(cards({ slow: true }));
        expect(isFirst()).toBe(false);
        rerender(cards({ slow: false, stale: true }));
        expect(isFirst()).toBe(false);
        rerender(cards({ slow: true, stale: true, waiting: true }));
        expect(isFirst()).toBe(false);
    });
});

it("定跡を読めなくなって探せなければ、探し直すのでなく、開き直させる。探し終えた後なら何も言わない", () => {
    const viewer = { book: { id: "mine" }, failure: "gone", actions: {} };
    const cards = (unreadable: boolean, status: SimilarSearch["status"] = "failed") => (
        <BookViewerContext value={viewer as unknown as BookViewer}>
            <SimilarCards
                search={{ ...searching, status }}
                indexing={null}
                flipped={false}
                unreadable={unreadable}
                onSelect={() => undefined}
            />
        </BookViewerContext>
    );
    const { rerender } = render(cards(false));
    expect(screen.getByRole("alert").textContent).toBe("似た局面を探せませんでした");
    rerender(cards(true));
    expect(screen.getByRole("alert").textContent).toContain("定跡ファイルを読めなくなりました");
    expect(screen.queryByText("似た局面を探せませんでした")).toBeNull();
    expect(screen.getAllByRole("button").map(({ textContent }) => textContent)).toEqual([
        "選び直す",
    ]);
    rerender(cards(true, "done"));
    expect(screen.queryByRole("alert")).toBeNull();
});

it("「やめる」の所へ札が来た直後は、押しても開かない", () => {
    vi.useFakeTimers();
    try {
        const near = (sfen: string) =>
            ({ sfen, turn: "sente", differences: [], squares: [] }) as unknown as SimilarPosition;
        const onSelect = vi.fn();
        const cards = (
            count: number,
            slow: boolean,
            status: SimilarSearch["status"],
            stale = false,
        ) => (
            <SimilarCards
                search={{
                    ...searching,
                    found: [near(HIRATE), near(`${HIRATE} 1`)].slice(0, count),
                    slow,
                    status,
                }}
                indexing={null}
                flipped={false}
                stale={stale}
                onSelect={onSelect}
            />
        );
        const press = () => {
            fireEvent.click(screen.getAllByRole("button")[0]);
            return onSelect.mock.calls.length;
        };
        const { rerender } = render(cards(1, false, "searching"));
        expect(press()).toBe(1);
        // 「やめる」が出ても、札は動かない。
        rerender(cards(1, true, "searching"));
        expect(press()).toBe(2);
        rerender(cards(2, true, "searching"));
        expect(press()).toBe(2);
        vi.advanceTimersByTime(500);
        expect(press()).toBe(3);
        rerender(cards(2, true, "done"));
        expect(press()).toBe(3);
        vi.advanceTimersByTime(500);
        expect(press()).toBe(4);
        // 同じ枚数でも、前の札の上の「やめる」が、次の札の下へ移る。
        rerender(cards(2, true, "searching", true));
        vi.advanceTimersByTime(500);
        rerender(cards(2, true, "searching"));
        expect(press()).toBe(4);
        vi.advanceTimersByTime(500);
        expect(press()).toBe(5);
    } finally {
        vi.useRealTimers();
    }
});
