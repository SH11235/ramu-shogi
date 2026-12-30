import { fileURLToPath } from "node:url";
import { expect, type Page, test } from "@playwright/test";
import type { ListFrame } from "@shogi/ui";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import { workspaceAliases } from "../../../tooling/workspace-aliases";
import type { PageContainer } from "./components/PageContainer";
import { expectNoPageScroll, expectReachable, SIZES } from "./layout-fit";
import { installLayoutHooks, routeApi } from "./layout-setup";

installLayoutHooks();

const sourcePath = (path: string) => fileURLToPath(new URL(path, import.meta.url));

/** 読み上げ用の文字を持つ 60 行の一覧を、見出しの下の枠に入れたページの HTML。 */
async function longListMarkup(): Promise<string> {
    // Playwright は .tsx の JSX を部品の試験用の値に変えるので、React の部品としては Vite で読む。
    const vite = await createServer({
        configFile: false,
        appType: "custom",
        logLevel: "error",
        optimizeDeps: { noDiscovery: true },
        resolve: { alias: workspaceAliases },
        server: { middlewareMode: true, ws: false, watch: null },
    });
    try {
        const { ListFrame: Frame } = (await vite.ssrLoadModule(
            sourcePath("../../../packages/ui/src/components/list-frame.tsx"),
        )) as { ListFrame: typeof ListFrame };
        const { PageContainer: Container } = (await vite.ssrLoadModule(
            sourcePath("./components/PageContainer.tsx"),
        )) as { PageContainer: typeof PageContainer };
        const rows = Array.from({ length: 60 }, (_, index) =>
            createElement(
                "p",
                { key: index, className: "h-11" },
                `${index + 1} 件目`,
                createElement("span", { className: "sr-only" }, "読み上げ用の文字"),
            ),
        );
        const footer = createElement("button", { type: "button", className: "h-10" }, "次へ");
        return renderToStaticMarkup(
            createElement(Container, {
                fill: true,
                children: [
                    createElement("h1", { key: "heading" }, "一覧"),
                    createElement(Frame, { key: "list", footer, children: rows }),
                ],
            }),
        );
    } finally {
        await vite.close();
    }
}

let markup = "";
test.beforeAll(async () => {
    markup = await longListMarkup();
});

/** アプリの CSS が当たった画面の中身を、長い一覧に差し替える。 */
async function openLongList(page: Page, baseURL: string | undefined): Promise<void> {
    if (!baseURL) throw new Error("baseURL がありません");
    await routeApi(page, baseURL);
    await page.goto("/privacy");
    await page.locator("main h1").waitFor();
    await page.evaluate((html) => {
        document.body.innerHTML = `<div style="height: 41px"></div>${html}`;
    }, markup);
}

for (const name of ["pc", "hd", "laptop"] as const) {
    test(`読み上げ用の文字のある長い一覧でも、ページは送れない ${name}`, async ({
        page,
        baseURL,
    }) => {
        await page.setViewportSize(SIZES[name]);
        await openLongList(page, baseURL);
        const hidden = await page
            .locator("[data-list-scroll]")
            .evaluate((list) => list.scrollHeight - list.clientHeight);
        expect(hidden).toBeGreaterThan(0);
        await expectNoPageScroll(page);
        await expectReachable({ 次へ: page.getByRole("button", { name: "次へ" }) });
    });
}

for (const name of ["sp", "se"] as const) {
    test(`ページごと送る大きさでも、足は下端に見えている ${name}`, async ({ page, baseURL }) => {
        await page.setViewportSize(SIZES[name]);
        await openLongList(page, baseURL);
        await expectReachable({ 次へ: page.getByRole("button", { name: "次へ" }) });
    });
}
