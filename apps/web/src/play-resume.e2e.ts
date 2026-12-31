import { expect, type Page, test } from "@playwright/test";

const square = (page: Page, name: string) =>
    page.locator(`[data-square="${name}"]:visible`).first();

async function startAndPlayOneMove(page: Page): Promise<void> {
    await page.route("**/api/games", (route) => route.fulfill({ status: 401, json: {} }));
    await page.addInitScript(() => {
        if (localStorage.getItem("shogi-match-time-settings")) return;
        const time = (byoyomiMs: number) => ({
            mainMs: 0,
            byoyomiMs,
            incrementMs: 0,
            enabled: byoyomiMs > 0,
        });
        localStorage.setItem(
            "shogi-match-time-settings",
            JSON.stringify({ sente: time(0), gote: time(1000) }),
        );
    });
    await page.goto("/play");
    await page.getByRole("button", { name: "対局開始", exact: true }).waitFor();
    await page.getByLabel("相手", { exact: true }).selectOption("material");
    await page.getByRole("button", { name: "対局開始", exact: true }).click();
    await square(page, "7g").click();
    await square(page, "7f").click();
    await expect(page.getByText("あなたの番です").first()).toBeVisible({ timeout: 20_000 });
}

test("対局中に読み込み直しても、続きから指せて、終局後は端末の一覧に残る", async ({ page }) => {
    await startAndPlayOneMove(page);
    await page.reload();
    await page.getByRole("button", { name: "続きから指す" }).click();
    await expect(page.getByText("あなたの番です").first()).toBeVisible({ timeout: 20_000 });
    await expect(square(page, "7f")).toHaveAccessibleName(/歩/);

    await page.getByRole("button", { name: "投了", exact: true }).first().click();
    await page.getByRole("alertdialog").getByRole("button", { name: /投了/ }).click();
    await page.getByRole("dialog", { name: "あなたの負け" }).waitFor();
    await page.goto("/games");
    const list = page.getByRole("region", { name: "この端末の対局" });
    await expect(list.getByRole("listitem")).toHaveCount(1);
    await expect(list.getByText("簡易AI 勝ち (投了)")).toBeVisible();
});

test("別のタブで指している対局は、続きから指せる対局として出さない", async ({ page, context }) => {
    await startAndPlayOneMove(page);
    const other = await context.newPage();
    await other.goto("/play");
    await other.getByRole("button", { name: "対局開始", exact: true }).waitFor();
    await expect(other.getByRole("button", { name: "続きから指す" })).toHaveCount(0);
    await page.close();
    await other.reload();
    await expect(other.getByRole("button", { name: "続きから指す" })).toBeVisible();
});

test("パス権ありの設定でも、残した対局の続きをパス権なしで指せて、その後も記録する", async ({
    page,
}) => {
    await startAndPlayOneMove(page);
    await page.evaluate(() =>
        localStorage.setItem(
            "shogi-pass-rights-settings",
            JSON.stringify({
                enabled: true,
                senteInitialCount: 2,
                goteInitialCount: 2,
                confirmDialogThresholdMs: 0,
            }),
        ),
    );
    await page.reload();
    await page.getByRole("button", { name: "続きから指す" }).click();
    await expect(page.getByText("あなたの番です").first()).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("button", { name: /^パス/ })).toHaveCount(0);

    await page.getByRole("button", { name: "投了", exact: true }).first().click();
    await page.getByRole("alertdialog").getByRole("button", { name: /投了/ }).click();
    await page.getByRole("dialog", { name: "あなたの負け" }).waitFor();
    await page.goto("/games");
    await expect(page.getByText("簡易AI 勝ち (投了)")).toBeVisible();
});

test("終局後に開いた研究ノートから戻ると、同じ結果の画面から次の対局へ進める", async ({ page }) => {
    await startAndPlayOneMove(page);
    await page.getByRole("button", { name: "投了", exact: true }).first().click();
    await page.getByRole("alertdialog").getByRole("button", { name: /投了/ }).click();
    const dialog = page.getByRole("dialog", { name: "あなたの負け" });
    await dialog.getByRole("button", { name: "研究ノートで開く" }).click();
    await page.waitForURL(/\/studies?\//);
    const studyUrl = page.url();

    await page.goBack();
    const headline = page.getByRole("heading", { name: "あなたの負け" }).first();
    await expect(headline).toBeVisible({ timeout: 20_000 });
    await expect(square(page, "7f")).toHaveAccessibleName(/歩/);
    await expect(dialog).toHaveCount(0);

    // もう一度開いても、同じノートに移る。
    await page.getByRole("button", { name: "研究ノートで開く" }).first().click();
    await page.waitForURL(studyUrl);
    await page.goBack();
    await expect(headline).toBeVisible({ timeout: 20_000 });

    await page.getByRole("button", { name: "もう一局" }).first().click();
    await expect(page.getByText("あなたの番です").first()).toBeVisible({ timeout: 20_000 });
    await expect(square(page, "7g")).toHaveAccessibleName(/歩/);
    await page.goto("/games");
    const list = page.getByRole("region", { name: "この端末の対局" });
    await expect(list.getByText("簡易AI 勝ち (投了)")).toHaveCount(1);
});
