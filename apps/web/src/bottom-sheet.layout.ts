import { expect, type Page, test } from "@playwright/test";
import { expectReachable, LANDSCAPE_SIZES, SIZES } from "./layout-fit";
import { installLayoutHooks, routeApi } from "./layout-setup";

installLayoutHooks();
test.use({ locale: "ja-JP" });

const SHEET_SIZES = {
    sp: SIZES.sp,
    se: SIZES.se,
    android: SIZES.android,
    "landscape-812": LANDSCAPE_SIZES["landscape-812"],
};

async function openPlaySettings(page: Page): Promise<void> {
    await page.goto("/play");
    await page.getByRole("button", { name: "詳細設定" }).click();
}

async function openFullAnalysisSettings(page: Page): Promise<void> {
    await page.goto("/studies");
    await page.locator("main form textarea").first().fill("1 ７六歩(77)\n2 ３四歩(33)");
    await page.locator("main form button[type=submit]").first().click();
    await page.locator("#study-tab-graph").click();
    await page.locator('[data-usage-action="study.full_analysis_open"]:visible').click();
}

// 対局の詳細設定は、一番高いタブを送らずに見せるため、高さ 700px までを低い画面として扱う。
for (const [height, open, lowHeight] of [
    ["full", openPlaySettings, 700],
    ["auto", openFullAnalysisSettings, 600],
] as const) {
    for (const [name, size] of Object.entries(SHEET_SIZES)) {
        test(`中身の長い ${height} のシートは、低い画面では画面いっぱい、ほかは 85% まで ${name}`, async ({
            page,
            baseURL,
        }) => {
            await page.setViewportSize(size);
            await routeApi(page, baseURL ?? "");
            await open(page);
            const sheet = page.getByRole("dialog");
            await sheet.locator("> .overflow-y-auto").evaluate((body) => {
                const filler = document.createElement("div");
                filler.style.height = "3000px";
                body.append(filler);
            });
            const expected = size.height <= lowHeight ? size.height : size.height * 0.85;
            await expect
                .poll(() => sheet.evaluate((element) => element.getBoundingClientRect().height))
                .toBeCloseTo(expected, 0);
            // シートは下から出てくるので、画面の中で止まってから確かめる。
            const close = sheet.getByRole("button", { name: "閉じる" });
            await expect(close).toBeInViewport({ ratio: 0.99 });
            await expectReachable({ 閉じる: close });
        });
    }
}
