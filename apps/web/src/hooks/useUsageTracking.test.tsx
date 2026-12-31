import {
    createMemoryHistory,
    createRootRoute,
    createRoute,
    createRouter,
    Outlet,
    RouterProvider,
} from "@tanstack/react-router";
import { act, render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { USAGE_UI_ACTIONS } from "../../worker/usage-events";
import { createUsageClient } from "../platform/usage";
import { useUsageTracking } from "./useUsageTracking";

let authState = { session: { authenticated: true }, isLoadingSession: false };
const authListeners = new Set<() => void>();
function setAuthState(next: typeof authState) {
    authState = next;
    for (const listener of authListeners) listener();
}

vi.mock("./useAuthSession", async () => {
    const { useSyncExternalStore } = await import("react");
    const subscribe = (listener: () => void) => {
        authListeners.add(listener);
        return () => authListeners.delete(listener);
    };
    return { useAuthSession: () => useSyncExternalStore(subscribe, () => authState) };
});

function setup() {
    const sent: Record<string, unknown>[] = [];
    const storage = new Map<string, string>();
    const client = createUsageClient({
        hostname: "ramu-shogi.sh11235.com",
        search: "",
        referrer: "",
        locale: () => undefined,
        browserLanguage: undefined,
        automated: false,
        storage: {
            getItem: (key) => storage.get(key) ?? null,
            setItem: (key, value) => void storage.set(key, value),
            removeItem: (key) => void storage.delete(key),
        },
        randomUUID: () => "3f2b8c1e-4d5a-4b6c-9d7e-0123456789ab",
        send: (_path, body) => sent.push(JSON.parse(body)),
    });

    const rootRoute = createRootRoute({
        component: () => {
            useUsageTracking(client);
            return <Outlet />;
        },
    });
    const page = () => null;
    const router = createRouter({
        routeTree: rootRoute.addChildren([
            createRoute({ getParentRoute: () => rootRoute, path: "/", component: page }),
            createRoute({ getParentRoute: () => rootRoute, path: "/play", component: page }),
            createRoute({
                getParentRoute: () => rootRoute,
                path: "/games/$gameId",
                component: page,
            }),
        ]),
        history: createMemoryHistory({ initialEntries: ["/"] }),
    });
    return { router, sent };
}

describe("useUsageTracking", () => {
    beforeEach(() => {
        authState = { session: { authenticated: true }, isLoadingSession: false };
    });

    it("最初のページと移動した先のページを、ルートの型で 1 回ずつ送る", async () => {
        const { router, sent } = setup();
        await act(async () => {
            render(<RouterProvider router={router} />);
            await router.load();
        });
        await act(() => router.navigate({ to: "/play" }));
        await act(() => router.navigate({ to: "/games/$gameId", params: { gameId: "abc" } }));
        await act(() =>
            router.navigate({ to: "/games/$gameId", params: { gameId: "abc" }, search: { q: 1 } }),
        );
        await act(() => router.navigate({ to: "/games/$gameId", params: { gameId: "xyz" } }));
        expect(sent.map((body) => (body.props as { route: string }).route)).toEqual([
            "/",
            "/play",
            "/games/$gameId",
            "/games/$gameId",
        ]);
        expect(sent.every((body) => body.loggedIn === true)).toBe(true);
    });

    it("セッションを読み込んでいる間は送らない", async () => {
        authState = { session: { authenticated: true }, isLoadingSession: true };
        const { router, sent } = setup();
        await act(async () => {
            render(<RouterProvider router={router} />);
            await router.load();
        });
        await act(() => router.navigate({ to: "/play" }));
        expect(sent).toEqual([]);
    });

    it("router の読み込みが先に終わっても、セッションを読み終えた時点でいまのページを送る", async () => {
        authState = { session: { authenticated: false }, isLoadingSession: true };
        const { router, sent } = setup();
        await act(async () => {
            render(<RouterProvider router={router} />);
            await router.load();
        });
        expect(sent).toEqual([]);
        await act(async () => {
            setAuthState({ session: { authenticated: false }, isLoadingSession: false });
        });
        expect(sent.map((body) => (body.props as { route: string }).route)).toEqual(["/"]);
        expect(sent[0]).not.toHaveProperty("loggedIn");
    });

    it("印の付いた要素の中を押すと、操作を送る。押せない要素と印の無い要素は送らない", async () => {
        const { router, sent } = setup();
        await act(async () => {
            render(<RouterProvider router={router} />);
            await router.load();
        });
        const area = document.createElement("div");
        area.innerHTML = `
            <button data-usage-action="play.undo"><span id="inner">待った</span></button>
            <button data-usage-action="play.pause" disabled>一時停止</button>
            <button data-usage-action="play.resume" aria-disabled="true">再開</button>
            <button id="plain">印なし</button>`;
        // 部品が伝播を止めても数える
        area.addEventListener("click", (event) => event.stopPropagation());
        document.body.append(area);
        for (const selector of [
            "#inner",
            "[data-usage-action='play.pause']",
            "[aria-disabled]",
            "#plain",
        ]) {
            area.querySelector<HTMLElement>(selector)?.click();
        }
        area.remove();
        expect(sent.filter((body) => body.event === "ui_action").map((body) => body.props)).toEqual(
            [{ route: "/", action: "play.undo" }],
        );
    });

    // 画面側の印は文字列で書くので、Worker の一覧との食い違いを型では止められない
    it("Worker が受け付ける操作の ID と、画面の部品に付けた ID が一致する", () => {
        const sources = import.meta.glob<string>(
            [
                "../**/*.{ts,tsx}",
                "../../../../packages/ui/src/**/*.{ts,tsx}",
                "!**/*.{test,layout}.{ts,tsx}",
            ],
            { query: "?raw", import: "default", eager: true },
        );
        const literal = /data-usage-action="([^"]+)"|usageAction: "([^"]+)"/g;
        const used = new Set<string>();
        for (const text of Object.values(sources)) {
            for (const match of text.matchAll(literal)) used.add(match[1] ?? match[2] ?? "");
        }
        expect([...used].sort()).toEqual([...USAGE_UI_ACTIONS].sort());
    });
});
