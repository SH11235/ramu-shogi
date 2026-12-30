import { expect, type Page, test } from "@playwright/test";

// 開発サーバーは /assets/ を配らず、index.html にも回復のスクリプトを入れないので、ビルドした画面で確かめる
test.skip(
    process.env.LAYOUT_LOCAL_ONLY !== "1" && process.env.LAYOUT_BASE_URL === undefined,
    "ビルドした画面だけで動く",
);

/** `misses` 回目までのページの読み込みで、`file` に当たるアセットを 404 にする */
async function missAssets(page: Page, file: RegExp, misses: number): Promise<() => number> {
    let loads = 0;
    page.on("request", (request) => {
        if (request.isNavigationRequest() && request.frame() === page.mainFrame()) loads++;
    });
    await page.route(file, (route) =>
        loads <= misses ? route.fulfill({ status: 404, body: "Not Found" }) : route.continue(),
    );
    return () => loads;
}

for (const [name, file] of [
    ["起動用の JS", /\/assets\/index-[^/]+\.js$/],
    ["起動用の JS が読む JS", /\/assets\/app-core-[^/]+\.js$/],
    ["起動用の CSS", /\/assets\/app-shell-[^/]+\.css$/],
    ["辞書", /\/assets\/catalog\.ja-[^/]+\.js$/],
    ["画面の JS", /\/assets\/PrivacyPage-[^/]+\.js$/],
] as const) {
    test(`${name}が 2 回続けて 404 でも、読み直して開く`, async ({ page }) => {
        const loads = await missAssets(page, file, 2);
        await page.goto("/privacy");
        // CSS だけが欠けた画面は開けてしまうので、読み直しが済むのを先に待つ
        await expect.poll(loads).toBe(3);
        await expect(page.getByRole("heading", { name: "1. はじめに" })).toBeVisible();
    });
}

test("起動用の JS がずっと 404 なら、読み直しを止めて伝える", async ({ page }) => {
    await page.clock.install();
    const loads = await missAssets(page, /\/assets\/index-[^/]+\.js$/, Number.POSITIVE_INFINITY);
    await page.goto("/privacy");
    const failure = page.getByRole("alert");
    await expect(async () => {
        await page.clock.runFor(20_000);
        await expect(failure).toBeVisible({ timeout: 500 });
    }).toPass();
    expect(loads()).toBe(7);
    await page.clock.runFor(60_000);
    expect(loads()).toBe(7);
});
