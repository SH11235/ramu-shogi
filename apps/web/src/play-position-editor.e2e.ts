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
