import {
    createMemoryHistory,
    createRootRoute,
    createRoute,
    createRouter,
    RouterProvider,
} from "@tanstack/react-router";
import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createTestBook, HIRATE } from "./book-test-support";
import { unsavedView } from "./unsaved";
import { useBookView } from "./useBookView";
import { choose, goTo, setPanel, startView } from "./view";

const LINE = { start: HIRATE, startPly: 0, moves: ["2g2f", "8c8d", "2f2e"] };

beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
afterEach(() => vi.useRealTimers());

async function show() {
    const test = createTestBook({ "": "2g2f:44 7g7f:40" });
    const shown: { current: ReturnType<typeof useBookView> } = { current: undefined as never };
    const initial = startView(LINE);
    function Page() {
        shown.current = useBookView(test.book, initial);
        return null;
    }
    const rootRoute = createRootRoute();
    const router = createRouter({
        routeTree: rootRoute.addChildren([
            createRoute({ getParentRoute: () => rootRoute, path: "/book", component: Page }),
            createRoute({ getParentRoute: () => rootRoute, path: "/studies" }),
        ]),
        history: createMemoryHistory({ initialEntries: ["/book"] }),
    });
    await act(async () => {
        render(<RouterProvider router={router as never} />);
        await router.load();
    });
    await act(() =>
        router.navigate({
            to: "/book",
            replace: true,
            state: { book: { id: test.book.id, view: initial } },
        } as never),
    );
    const ply = (n: number) => act(() => shown.current.update((view) => goTo(view, n, LINE.moves)));
    const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
    return { ...test, router, shown, ply, wait };
}

it("手送りは止まってから 1 回だけ履歴を置き換える", async () => {
    const { router, ply, wait, remembered, shown } = await show();
    const { length } = router.history;
    ply(1);
    ply(2);
    ply(3);
    expect(shown.current.view.ply).toBe(3);
    expect(remembered).toHaveLength(0);
    await wait(400);
    expect(remembered.map(({ ply }) => ply)).toEqual([3]);
    expect(router.state.location.search).toMatchObject({ book: "sample", ply: 3 });
    expect(router.history.length).toBe(length);
});

it("分岐は履歴に積み、戻ると離れたときの手数に戻る", async () => {
    const { router, ply, wait, shown } = await show();
    ply(2);
    // 手送りの書き込みを待たずに分岐する。
    act(() => shown.current.update((view) => choose(view, "7g7f", LINE.moves, 0)));
    await wait(0);
    expect(shown.current.view).toMatchObject({ ply: 1, line: { moves: ["7g7f"] } });
    await act(async () => router.history.back());
    await wait(0);
    expect(shown.current.view).toMatchObject({ ply: 2, line: LINE });
    await act(async () => router.history.forward());
    await wait(0);
    expect(shown.current.view.line.moves).toEqual(["7g7f"]);
});

it("欄は、開くと履歴に積み、戻ると閉じる", async () => {
    const { router, wait, shown } = await show();
    act(() => shown.current.update((view) => setPanel(view, "added")));
    await wait(0);
    expect(router.state.location.search).toMatchObject({ view: "added" });
    await act(async () => router.history.back());
    await wait(0);
    expect(shown.current.view.panel).toBe("moves");
});

it("手を送ってすぐ別の画面へ移っても、引き戻さず、送った所を端末に残す", async () => {
    const { router, ply, wait, remembered } = await show();
    ply(2);
    await act(() => router.navigate({ to: "/studies" } as never));
    await wait(400);
    expect(router.state.location.pathname).toBe("/studies");
    expect(remembered.at(-1)?.ply).toBe(2);
});

it("手を送ってすぐ読み込み直しても、送った所が残る", async () => {
    const { router, ply, wait, remembered } = await show();
    ply(2);
    const { state } = router.history.location;
    window.dispatchEvent(new Event("pagehide"));
    expect(unsavedView(state)?.ply).toBe(2);
    expect(remembered.at(-1)?.ply).toBe(2);
    // 閉じずに戻ってきたら、履歴に書いて、残していたものは使わない。
    await wait(400);
    expect(router.history.location.state.book?.view.ply).toBe(2);
    expect(unsavedView(router.history.location.state)).toBeNull();
});
