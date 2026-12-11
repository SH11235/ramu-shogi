import {
    createMemoryHistory,
    createRootRoute,
    createRoute,
    createRouter,
    Outlet,
    RouterProvider,
} from "@tanstack/react-router";
import { act, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import LandingPage from "./LandingPage";

vi.mock("../components/HeaderNav", () => ({ HeaderNav: () => null }));
vi.mock("../components/HeroBoard", () => ({ HeroBoard: () => null }));
vi.mock("../components/PageHeader", () => ({ PageHeader: () => null }));

async function renderLanding() {
    const rootRoute = createRootRoute({ component: () => <Outlet /> });
    const page = () => null;
    const router = createRouter({
        routeTree: rootRoute.addChildren([
            createRoute({ getParentRoute: () => rootRoute, path: "/", component: LandingPage }),
            ...["/play", "/online", "/rshogi-viewer", "/studies", "/nnue", "/games"].map((path) =>
                createRoute({ getParentRoute: () => rootRoute, path, component: page }),
            ),
        ]),
        history: createMemoryHistory({ initialEntries: ["/"] }),
    });
    await act(async () => {
        render(<RouterProvider router={router} />);
        await router.load();
    });
    return router;
}

it("主な機能と保存済みの棋譜をそれぞれの画面へ案内する", async () => {
    await renderLanding();
    const nav = within(screen.getByRole("navigation", { name: "主な機能" }));
    for (const [name, href] of [
        ["AI対局", "/play"],
        ["オンライン対局", "/online"],
        ["研究ノート", "/studies"],
        ["AI（評価関数）", "/nnue"],
    ]) {
        expect(nav.getByRole("link", { name }).getAttribute("href")).toBe(href);
    }
    const records = within(screen.getByRole("navigation", { name: "棋譜を見る" }));
    expect(records.getByRole("link", { name: "マイ棋譜" }).getAttribute("href")).toBe("/games");
    expect(records.getByRole("link", { name: "観戦" }).getAttribute("href")).toBe("/rshogi-viewer");
    expect(within(screen.getByRole("main")).getAllByRole("link")).toHaveLength(6);
});

it("ログインが要る入口にだけ、メニューと同じ印を付ける", async () => {
    await renderLanding();
    const records = within(screen.getByRole("navigation", { name: "棋譜を見る" }));
    const games = records.getByRole("link", { name: "マイ棋譜" });
    expect(within(games).getByText("要ログイン")).toBeTruthy();
    expect(games.getAttribute("aria-describedby")).toBe("home-games-auth home-games");
    expect(document.getElementById("home-games-auth")?.textContent).toBe("要ログイン");
    expect(screen.getAllByText("要ログイン")).toHaveLength(1);
});
