import { expect, test } from "@playwright/test";

for (const [width, height] of [
    [1000, 768],
    [1024, 768],
    [1280, 800],
] as const) {
    test(`${width}x${height} の開始局面の編集で、盤の右の操作が横に切れない`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await page.goto("/play");
        await page.getByRole("button", { name: "対局開始", exact: true }).waitFor();
        await page.getByLabel("相手", { exact: true }).selectOption("material");
        await page.getByLabel("開始局面", { exact: true }).selectOption("edit");

        // click すると横にスクロールしてしまうため、開いたままで判定する。
        for (const name of ["簡易AI（後手）", "この局面に決める", "研究ノートで調べる"]) {
            await expect(page.getByRole("button", { name, exact: true })).toBeInViewport({
                ratio: 1,
            });
        }
    });
}

for (const [width, height] of [
    [1280, 800],
    [390, 664],
] as const) {
    test(`${width}x${height} で、駒箱から押すだけで詰将棋を並べ、盤を動かさずに研究ノートへ渡せる`, async ({
        page,
    }) => {
        await page.setViewportSize({ width, height });
        await page.goto("/play");
        await page.getByRole("button", { name: "対局開始", exact: true }).waitFor();
        await page.getByLabel("開始局面", { exact: true }).selectOption("edit");
        const square = (name: string) => page.locator(`[data-square="${name}"]:visible`).first();
        const boardAt = async () => ({
            corner: await square("9a").boundingBox(),
            height: await page.evaluate(() => document.documentElement.scrollHeight),
        });
        const before = await boardAt();

        await page.getByRole("button", { name: "駒箱", exact: true }).click();
        await page.getByRole("button", { name: "詰将棋", exact: true }).click();
        await page.getByRole("button", { name: "先手の金、残り4枚" }).click();
        await square("5c").click();
        await square("6c").click();
        await page.keyboard.press("Escape");
        await expect(square("5c")).toHaveAccessibleName(/先手.*金/);
        await expect(square("5a")).toHaveAccessibleName(/後手.*玉/);
        expect(await boardAt()).toEqual(before);

        await page.getByRole("button", { name: "研究ノートで調べる", exact: true }).click();
        await page.waitForURL(/\/studies\//);
        await expect(square("5c")).toHaveAccessibleName(/先手.*金/);
        await expect(square("6c")).toHaveAccessibleName(/先手.*金/);
    });
}
