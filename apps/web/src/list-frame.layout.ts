import { fileURLToPath } from "node:url";
import { expect, type Page, test } from "@playwright/test";
import type { ListFrame } from "@shogi/ui";
import type { ListNotice } from "@shogi/ui/components/list-footer";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import { workspaceAliases } from "../../../tooling/workspace-aliases";
import type { PageContainer } from "./components/PageContainer";
import { expectNoPageScroll, expectReachable, LANDSCAPE_SIZES, SIZES } from "./layout-fit";
import { installLayoutHooks, routeApi } from "./layout-setup";

installLayoutHooks();

const sourcePath = (path: string) => fileURLToPath(new URL(path, import.meta.url));

/** 見出しの下の枠に入れたページの HTML。60 行の一覧と、一覧を読めなかった知らせの 2 つ。 */
async function listPageMarkup(): Promise<{ longList: string; failedList: string }> {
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
        const { installSourceTranslatorForTests } = (await vite.ssrLoadModule(
            sourcePath("../../../packages/i18n/src/testing.ts"),
        )) as typeof import("@shogi/i18n/testing");
        installSourceTranslatorForTests();
        const { ListFrame: Frame } = (await vite.ssrLoadModule(
            sourcePath("../../../packages/ui/src/components/list-frame.tsx"),
        )) as { ListFrame: typeof ListFrame };
        const { ListNotice: Notice } = (await vite.ssrLoadModule(
            sourcePath("../../../packages/ui/src/components/list-footer.tsx"),
        )) as { ListNotice: typeof ListNotice };
        const { PageContainer: Container } = (await vite.ssrLoadModule(
            sourcePath("./components/PageContainer.tsx"),
        )) as { PageContainer: typeof PageContainer };
        const page = (heading: ReactNode, rows: ReactNode): string =>
            renderToStaticMarkup(
                createElement(Container, {
                    fill: true,
                    children: [
                        createElement("div", { key: "heading" }, heading),
                        createElement(Frame, {
                            key: "list",
                            footer: createElement(
                                "button",
                                { type: "button", className: "h-10" },
                                "次へ",
                            ),
                            children: rows,
                        }),
                    ],
                }),
            );
        return {
            longList: page(
                createElement("h1", null, "一覧"),
                Array.from({ length: 60 }, (_, index) =>
                    createElement(
                        "p",
                        { key: index, className: "h-11" },
                        `${index + 1} 件目`,
                        createElement("span", { className: "sr-only" }, "読み上げ用の文字"),
                    ),
                ),
            ),
            failedList: page(
                createElement("div", { "data-conditions": "" }),
                createElement(Notice, {
                    isError: true,
                    onRetry: () => {},
                    children: "棋譜一覧の取得に失敗しました",
                }),
            ),
        };
    } finally {
        await vite.close();
    }
}

let markup = { longList: "", failedList: "" };
test.beforeAll(async () => {
    markup = await listPageMarkup();
});

/** アプリの CSS が当たった画面の中身を、一覧のページに差し替える。 */
async function openList(
    page: Page,
    baseURL: string | undefined,
    kind: keyof typeof markup = "longList",
): Promise<void> {
    if (!baseURL) throw new Error("baseURL がありません");
    await routeApi(page, baseURL);
    await page.goto("/privacy");
    await page.locator("main h1").waitFor();
    await page.evaluate((html) => {
        document.body.innerHTML = `<div style="height: 41px"></div>${html}`;
    }, markup[kind]);
}

for (const name of ["pc", "hd", "laptop"] as const) {
    test(`読み上げ用の文字のある長い一覧でも、ページは送れない ${name}`, async ({
        page,
        baseURL,
    }) => {
        await page.setViewportSize(SIZES[name]);
        await openList(page, baseURL);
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
        await openList(page, baseURL);
        await expectReachable({ 次へ: page.getByRole("button", { name: "次へ" }) });
    });
}

// 上の欄の高さは、条件の欄がいちばん高い画面（新しい研究ノートで選ぶ観戦の棋譜）と同じにする。
for (const [name, size, conditionsHeight] of [
    ["landscape-667", LANDSCAPE_SIZES["landscape-667"], 186],
    ["landscape-740", LANDSCAPE_SIZES["landscape-740"], 138],
    ["landscape-330", { width: 812, height: 330 }, 134],
] as const) {
    test(`横に倒しても、一覧を読めなかったときの再試行が足に隠れない ${name}`, async ({
        page,
        baseURL,
    }) => {
        await page.setViewportSize(size);
        await openList(page, baseURL, "failedList");
        await page.locator("[data-conditions]").evaluate((element, height) => {
            (element as HTMLElement).style.height = `${height}px`;
        }, conditionsHeight);
        await expectReachable({
            失敗の文: page.getByRole("alert"),
            再試行: page.getByRole("button", { name: "再試行" }),
            足: page.getByRole("button", { name: "次へ" }),
        });
    });
}
