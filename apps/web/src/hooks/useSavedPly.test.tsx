import {
    createMemoryHistory,
    createRootRoute,
    createRoute,
    createRouter,
    Outlet,
    RouterProvider,
} from "@tanstack/react-router";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { type ReactElement, useEffect } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useSavedPlyKey } from "./useSavedPly";

const mounted = vi.fn();

function Viewer({ storageKey }: { storageKey: string }): ReactElement {
    useEffect(() => {
        mounted(storageKey);
    }, [storageKey]);
    return <p>棋譜</p>;
}

async function openGame() {
    let finishLoading = (): void => {};
    const loading = new Promise<void>((resolve) => {
        finishLoading = resolve;
    });
    const root = createRootRoute({ component: Outlet });
    const game = createRoute({
        getParentRoute: () => root,
        path: "/game/$gameId",
        component: function GameRoute() {
            const { gameId } = game.useParams();
            const storageKey = useSavedPlyKey("rshogi-game", gameId);
            return <Viewer key={storageKey} storageKey={storageKey} />;
        },
    });
    const next = createRoute({
        getParentRoute: () => root,
        path: "/next",
        loader: () => loading,
        component: () => <p>移った先</p>,
    });
    const router = createRouter({
        routeTree: root.addChildren([game, next]),
        history: createMemoryHistory({ initialEntries: ["/game/a"] }),
        defaultPendingMs: 60_000,
    });
    render(<RouterProvider router={router as never} />);
    await screen.findByText("棋譜");
    return { router, finishLoading };
}

afterEach(() => {
    cleanup();
    mounted.mockClear();
});

describe("useSavedPlyKey", () => {
    it("ほかの画面へ移る途中で名前が変わらず、画面を作り直さない", async () => {
        const { router, finishLoading } = await openGame();
        expect(mounted).toHaveBeenCalledTimes(1);
        act(() => {
            router.history.push("/next");
        });
        await waitFor(() => expect(router.state.location.pathname).toBe("/next"));
        expect(screen.getByText("棋譜")).toBeTruthy();
        finishLoading();
        await screen.findByText("移った先");
        expect(mounted).toHaveBeenCalledTimes(1);
    });

    it("同じ棋譜を開き直したときと別の棋譜では別の名前になり、「戻る」では元の名前に戻る", async () => {
        const { router } = await openGame();
        const keys = () => mounted.mock.calls.map(([key]) => key as string);
        const go = async (gameId: string) => {
            const opened = keys().length;
            act(() => router.history.push(`/game/${gameId}`));
            await waitFor(() => expect(keys()).toHaveLength(opened + 1));
        };
        await go("b");
        await go("a");
        expect(new Set(keys()).size).toBe(3);
        const [, other] = keys();
        expect(other).toContain(":b:");
        act(() => router.history.back());
        await waitFor(() => expect(keys().at(-1)).toBe(other));
    });
});
