import { expect, type Page, test } from "@playwright/test";

// 開発サーバーは /assets/ を配らず、index.html にも回復のスクリプトを入れないので、ビルドした画面で確かめる
test.skip(
    process.env.LAYOUT_LOCAL_ONLY !== "1" && process.env.LAYOUT_BASE_URL === undefined,
    "ビルドした画面だけで動く",
);

// 配備した環境は、ブラウザの言語に合わせた表示を返す
test.use({ locale: "ja-JP" });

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

test("画面の JS がずっと 404 なら、読み直しを止めてエラーを出す", async ({ page }) => {
    await page.clock.install();
    const loads = await missAssets(
        page,
        /\/assets\/PrivacyPage-[^/]+\.js$/,
        Number.POSITIVE_INFINITY,
    );
    await page.goto("/privacy");
    const reloadButton = page.getByRole("button", { name: "再読み込み" });
    await expect(async () => {
        await page.clock.runFor(20_000);
        await expect(reloadButton).toBeVisible({ timeout: 500 });
    }).toPass();
    expect(loads()).toBe(7);
    await page.clock.runFor(60_000);
    expect(loads()).toBe(7);
});

test("読み直しを待つ間に移った先の JS も 404 なら、移った先を読み直して開く", async ({ page }) => {
    const loads = await missAssets(
        page,
        /\/assets\/(PrivacyPage|RshogiViewerListPage)-[^/]+\.js$/,
        4,
    );
    await page.goto("/privacy");
    // 4 回目の失敗のあとは次の読み直しまで 4 秒あり、その間に移る。移った先の失敗も 4 秒待つ
    await expect.poll(loads, { timeout: 15_000 }).toBe(4);
    await page.getByRole("link", { name: "観戦", exact: true }).first().click();
    await expect(page).toHaveURL(/\/rshogi-viewer/);
    await expect(page.getByText("読み込み中...")).toHaveCount(0, { timeout: 20_000 });
    await expect(page.getByRole("button", { name: "再読み込み" })).toHaveCount(0);
    expect(loads()).toBe(5);
});

test("裏で読む JS がずっと 404 でも、使えている画面は 1 回しか読み直さない", async ({ page }) => {
    await page.route("**/api/auth/session", (route) =>
        route.fulfill({ json: { authenticated: false, user: null } }),
    );
    await page.clock.install();
    const loads = await missAssets(
        page,
        /\/assets\/studySync-[^/]+\.js$/,
        Number.POSITIVE_INFINITY,
    );
    await page.goto("/privacy");
    await expect.poll(loads).toBe(2);
    await expect(page.getByRole("heading", { name: "1. はじめに" })).toBeVisible();
    await page.clock.runFor(60_000);
    expect(loads()).toBe(2);
});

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
