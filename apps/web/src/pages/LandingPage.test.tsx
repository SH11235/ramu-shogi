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
vi.mock("../components/PageHeader", () => ({ PageHeader: () => null }));
vi.mock("../tsume/TodayTsume", () => ({ TodayTsume: () => null }));

async function renderLanding() {
    const rootRoute = createRootRoute({ component: () => <Outlet /> });
    const page = () => null;
    const router = createRouter({
        routeTree: rootRoute.addChildren([
            createRoute({ getParentRoute: () => rootRoute, path: "/", component: LandingPage }),
            ...["/play", "/online", "/rshogi-viewer", "/studies", "/book", "/nnue", "/games"].map(
                (path) => createRoute({ getParentRoute: () => rootRoute, path, component: page }),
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
        ["定跡", "/book"],
        ["AI（評価関数）", "/nnue"],
    ]) {
        expect(nav.getByRole("link", { name }).getAttribute("href")).toBe(href);
    }
    const records = within(screen.getByRole("navigation", { name: "棋譜を見る" }));
    expect(records.getByRole("link", { name: "マイ棋譜" }).getAttribute("href")).toBe("/games");
    expect(records.getByRole("link", { name: "観戦" }).getAttribute("href")).toBe("/rshogi-viewer");
    expect(within(screen.getByRole("main")).getAllByRole("link")).toHaveLength(7);
});

it("マイ棋譜はログインしなくても使えるので、要ログインの印を付けない", async () => {
    await renderLanding();
    const games = screen.getByRole("link", { name: "マイ棋譜" });
    expect(games.getAttribute("aria-describedby")).toBe("home-games");
    expect(document.getElementById("home-games")?.textContent).toContain("この端末での対局");
    expect(screen.queryByText("要ログイン")).toBeNull();
});
