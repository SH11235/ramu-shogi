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

/** `/play` を開く前に、別の画面で置いた引き継ぎを sessionStorage に用意する */
async function handOffToPlay(page: Page, key: string, value: string): Promise<void> {
    await page.goto("/privacy");
    await page.evaluate(([k, v]) => sessionStorage.setItem(k, v), [key, value]);
}

test("Wasm が 2 回続けて 404 でも、一覧で選んだ対局を続きから始める", async ({ page }) => {
    await handOffToPlay(page, "ramu-resume-game", "game-a");
    await page.evaluate(() => {
        const time = { mainMs: 600_000, byoyomiMs: 0, incrementMs: 0, enabled: true };
        const both = <T>(value: T) => ({ sente: value, gote: value });
        const record = {
            id: "game-a",
            startedAt: 1,
            startSfen: "startpos",
            moves: [{ usi: "7g7f" }, { usi: "3c3d" }],
            startPly: 0,
            sides: both({ role: "human" }),
            players: both("あなた"),
            nnue: both({ presetKey: null, nnueId: null }),
            timeSettings: both(time),
            searchLimits: both({ kind: "clock" }),
            engineThreads: both(0),
            clocks: both({ mainMs: 600_000, byoyomiMs: 0 }),
            hintCount: 0,
            result: null,
        };
        localStorage.setItem(
            "ramu-local-game:game-a",
            JSON.stringify({ v: 1, record, updatedAt: Date.now() }),
        );
    });
    const loads = await missAssets(page, /\/assets\/engine_wasm_bg-[^/]+\.wasm$/, 2);
    await page.goto("/play");
    await expect.poll(loads).toBe(3);
    await expect(page.getByRole("button", { name: "一時停止" }).first()).toBeVisible();
    // 始めた後は指定を消し、次に開いたときに勝手に始めない
    expect(await page.evaluate(() => sessionStorage.getItem("ramu-resume-game"))).toBeNull();
});

test("Wasm が 2 回続けて 404 でも、引き継いだ局面を読み込む", async ({ page }) => {
    await handOffToPlay(
        page,
        "ramu_review_kifu",
        JSON.stringify({ sfen: "startpos", moves: ["7g7f", "3c3d"] }),
    );
    const loads = await missAssets(page, /\/assets\/engine_wasm_bg-[^/]+\.wasm$/, 2);
    await page.goto("/play");
    await expect.poll(loads).toBe(3);
    await expect(page.getByRole("combobox", { name: "開始局面" })).toHaveValue("custom");
    // 読み込んだ後は消し、次に開いたときに前の局面を出さない
    expect(await page.evaluate(() => sessionStorage.getItem("ramu_review_kifu"))).toBeNull();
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
