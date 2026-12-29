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
import { choose, flip, fromEntrance, goTo, openImage, setPanel, startView } from "./view";

const LINE = { start: HIRATE, startPly: 0, moves: ["2g2f", "8c8d", "2f2e"] };

beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
afterEach(() => vi.useRealTimers());

async function show(initial = startView(LINE)) {
    const test = createTestBook({ "": "2g2f:44 7g7f:40" });
    const shown: { current: ReturnType<typeof useBookView> } = { current: undefined as never };
    const image: { held: string | null } = { held: null };
    function Page() {
        shown.current = useBookView(test.book, initial, image.held);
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
    router.history.replace("/book", { book: { id: test.book.id, view: initial } } as never);
    await act(async () => {
        render(<RouterProvider router={router as never} />);
        await router.load();
    });
    const ply = (n: number) => act(() => shown.current.update((view) => goTo(view, n, LINE.moves)));
    const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
    const saved = () => router.history.location.state.book?.view;
    return { ...test, router, shown, ply, wait, image, saved };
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

it("欄を × で閉じると、開いたときに積んだ履歴も戻し、次の「戻る」を空振りさせない", async () => {
    const { router, ply, wait, shown } = await show();
    const index = () => router.history.location.state.__TSR_index;
    const before = index();
    act(() => shown.current.update((view) => setPanel(view, "added")));
    await wait(0);
    expect(index()).toBe(before + 1);
    ply(2);
    await wait(400);
    act(() => shown.current.update((view) => setPanel(view, "moves")));
    await wait(0);
    expect([index(), shown.current.view.panel, shown.current.view.ply]).toEqual([
        before,
        "moves",
        2,
    ]);
    expect(router.state.location.search).toMatchObject({ ply: 2 });
});

it("検討は履歴に積まず、戻る・進むで始まりも止まりもしない", async () => {
    const { router, wait, shown } = await show();
    const { length } = router.history;
    act(() => shown.current.update((view) => setPanel(view, "analyze")));
    await wait(400);
    expect(router.history.length).toBe(length);
    act(() => shown.current.update((view) => choose(view, "7g7f", LINE.moves, 0)));
    await wait(0);
    await act(async () => router.history.back());
    await wait(0);
    expect(shown.current.view).toMatchObject({ panel: "analyze", ply: 0, line: LINE });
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

it("入口から欄で始めたら、後ろの盤を見るまで、端末に残した所を替えない", async () => {
    const start = fromEntrance(setPanel(startView({ ...LINE, moves: [] }), "place").view);
    const { shown, wait, saved, remembered } = await show(start);
    act(() => shown.current.update(flip));
    await wait(400);
    expect(saved()).toMatchObject({ panel: "place", flipped: true });
    expect(remembered).toEqual([]);
    act(() => shown.current.update((view) => choose(view, "7g7f", LINE.moves, 0)));
    await wait(400);
    expect(remembered.at(-1)?.line.moves).toEqual(["7g7f"]);
});

it("渡された画像が残っていなければ、画像の欄を開いていた履歴へ戻っても、欄を閉じた画面にする", async () => {
    const start = fromEntrance(openImage(startView({ ...LINE, moves: [] }), "first").view);
    const { router, wait, shown, image, saved } = await show();
    const book = { id: "sample", view: start };
    await act(() => router.navigate({ to: "/book", state: { book } } as never));
    act(() => shown.current.update((view) => choose(view, "7g7f", LINE.moves, 0)));
    await wait(0);
    await act(async () => router.history.back());
    await wait(0);
    expect(shown.current.view.panel).toBe("moves");
    expect(saved()?.panel).toBe("moves");
    // 後から別の画像を渡しても、前の画像の欄だった所には出さない。
    image.held = "second";
    await act(async () => router.history.forward());
    await wait(0);
    await act(async () => router.history.back());
    await wait(0);
    expect(shown.current.view.panel).toBe("moves");
    act(() => shown.current.update((view) => setPanel(view, "place")));
    expect(shown.current.view.startsInPanel).toBeUndefined();
});

it("画像の欄の履歴から描き始めたときも、画像が無ければ、欄を閉じた画面にして履歴に書く", async () => {
    const { shown, wait, saved } = await show(openImage(startView(LINE), "first").view);
    await wait(0);
    expect(shown.current.view.panel).toBe("moves");
    expect(saved()?.panel).toBe("moves");
});

it("画像の欄を開いていた履歴へ戻ったら、いま持っている画像のものなら欄を開き、前の画像のものなら閉じる", async () => {
    const { router, shown, wait, image } = await show();
    const give = async (id: string, usi: string) => {
        image.held = id;
        act(() => shown.current.update((view) => openImage(view, id)));
        act(() => shown.current.update((view) => choose(view, usi, LINE.moves, 0)));
        await wait(0);
    };
    const back = async () => {
        await act(async () => router.history.back());
        await wait(0);
        return shown.current.view.panel;
    };
    await give("first", "7g7f");
    await give("second", "1g1f");
    await expect(back()).resolves.toBe("image");
    await expect(back()).resolves.toBe("moves");
    await expect(back()).resolves.toBe("moves");
});

it("画像の欄で画像を差し替えてすぐ戻っても、進めば、差し替えた画像の欄を開く", async () => {
    const { router, shown, wait, image } = await show();
    const give = (id: string) => {
        image.held = id;
        act(() => shown.current.update((view) => openImage(view, id)));
    };
    give("first");
    await wait(0);
    give("second");
    await act(async () => router.history.back());
    await wait(0);
    expect(shown.current.view.panel).toBe("moves");
    await act(async () => router.history.forward());
    await wait(0);
    expect(shown.current.view.panel).toBe("image");
});
