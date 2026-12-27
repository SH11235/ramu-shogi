import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { preloadCurrentRoute, readPageRoutes, routePreloads } from "./route-preload";

const router = readFileSync(path.join(import.meta.dirname, "src/router.tsx"), "utf-8");
const FILES = ["ja.js", "en.js", "room.js", "new.js", "study.js", "study.css"];
const ROUTES = routePreloads(
    [
        { path: "/studies/$studyId", module: "study" },
        { path: "/studies/new", module: "new" },
        { path: "/studies/old" },
        { path: "/online/$roomId", module: "room" },
        { path: "/", module: "home" },
    ],
    (module) => FILES.filter((file) => file.startsWith(module)),
).map(([pattern, files]) => [pattern, files.map((file) => FILES.indexOf(file))] as const);

function preloadsAt(url: string): string[] {
    window.history.replaceState(null, "", url);
    preloadCurrentRoute("/", FILES, ROUTES, { ja: 0, en: 1 });
    const [catalog, ...others] = document.head.querySelectorAll("link");
    expect(others).toEqual([]);
    catalog.dispatchEvent(new Event("load"));
    return [...document.head.querySelectorAll("link")].map(
        (link) => `${link.rel} ${link.getAttribute("href")}`,
    );
}

afterEach(() => {
    document.head.replaceChildren();
    window.history.replaceState(null, "", "/");
});

it("ルーターの遅らせて読む画面を、1 つも漏らさず読み取る", () => {
    const routes = readPageRoutes(router);
    expect(routes.filter((route) => route.module)).toHaveLength(
        router.match(/lazyRouteComponent\(/g)?.length ?? 0,
    );
    expect(routes).toContainEqual({
        path: "/online/$roomId",
        module: "/src/pages/online/RoomPage",
    });
});

describe("開いた URL の画面と辞書だけを取りに行く", () => {
    it.each([
        ["/online/abc", ["modulepreload /ja.js", "modulepreload /room.js"]],
        ["/en/online/abc", ["modulepreload /en.js", "modulepreload /room.js"]],
        [
            "/studies/n-1?node=x",
            ["modulepreload /ja.js", "modulepreload /study.js", "preload /study.css"],
        ],
        ["/studies/new", ["modulepreload /ja.js", "modulepreload /new.js"]],
        ["/EN/online/abc", ["modulepreload /en.js", "modulepreload /room.js"]],
        ["/studies/old", ["modulepreload /ja.js"]],
        ["/en", ["modulepreload /en.js"]],
        ["/ja/online/abc", ["modulepreload /ja.js"]],
        ["/constructor", ["modulepreload /ja.js"]],
        ["/no/such/page", ["modulepreload /ja.js"]],
    ])("%s", (url, expected) => {
        expect(preloadsAt(url)).toEqual(expected);
    });
});
