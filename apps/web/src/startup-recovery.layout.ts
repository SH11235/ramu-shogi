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

const WASM = /\/assets\/engine_wasm_bg-[^/]+\.wasm$/;

/** 別の画面 (プライバシーポリシー) を開き、続きから指す対局を選んだ状態にする */
async function chooseSavedGame(page: Page): Promise<void> {
    await page.goto("/privacy");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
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
        sessionStorage.setItem("ramu-resume-game", "game-a");
    });
}

const openPlay = (page: Page) => page.locator('a[href$="/play"]').first().click();
const pauseButton = (page: Page) => page.getByRole("button", { name: "一時停止" }).first();
const startButton = (page: Page) => page.getByRole("button", { name: "対局開始" }).first();

test("Wasm が続けて 404 でも、一覧で選んだ対局を続きから始める", async ({ page }) => {
    await chooseSavedGame(page);
    const loads = await missAssets(page, WASM, 1);
    await openPlay(page);
    await expect.poll(loads).toBe(2);
    await expect(pauseButton(page)).toBeVisible();
    // 始めた後は指定を消し、次に開いたときに勝手に始めない
    expect(await page.evaluate(() => sessionStorage.getItem("ramu-resume-game"))).toBeNull();
});

for (const prefix of ["", "/en"]) {
    test(`Wasm が続けて 404 でも、引き継いだ局面を読み込む (${prefix || "/"})`, async ({
        page,
    }) => {
        await page.goto(`${prefix}/privacy`);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await page.evaluate(() =>
            sessionStorage.setItem(
                "ramu_review_kifu",
                JSON.stringify({ sfen: "startpos", moves: ["7g7f", "3c3d"] }),
            ),
        );
        const loads = await missAssets(page, WASM, 1);
        await openPlay(page);
        await expect.poll(loads).toBe(2);
        await expect(page.locator("#play-setup-start-position")).toHaveValue("custom");
        // 読み込んだ後は消し、次に開いたときに前の局面を出さない
        expect(await page.evaluate(() => sessionStorage.getItem("ramu_review_kifu"))).toBeNull();
    });
}

test("対局の画面が開く前に別の画面へ移ったら、選んだ対局を後で勝手に始めない", async ({ page }) => {
    await chooseSavedGame(page);
    const loads = await missAssets(page, /\/assets\/App-[^/]+\.js$/, 2);
    await openPlay(page);
    // 3 回目の失敗のあとは次の読み直しまで 2 秒あり、その間に移る
    await expect.poll(loads).toBe(2);
    await page.getByRole("link", { name: "観戦", exact: true }).first().click();
    await expect(page).toHaveURL(/\/rshogi-viewer/);
    await page.unroute(/\/assets\/App-[^/]+\.js$/);
    await page.reload();
    await openPlay(page);
    await expect(startButton(page)).toBeEnabled();
    await expect(pauseButton(page)).toHaveCount(0);
});

test("盤の準備の前に URL で別のページを開いたら、選んだ対局を後で勝手に始めない", async ({
    page,
}) => {
    await chooseSavedGame(page);
    await page.route(WASM, () => {});
    const waitingForWasm = page.waitForRequest(WASM);
    await openPlay(page);
    await waitingForWasm;
    await page.goto("about:blank");
    await page.unroute(WASM);
    await page.goto("/play");
    await expect(startButton(page)).toBeEnabled();
    await expect(pauseButton(page)).toHaveCount(0);
});

// 移った先の待ち画面が出ても、元の画面は隠れて残り、戻るとそのまま出てくる
for (const pending of [false, true]) {
    test(`読み直しを待つ間に別の画面へ移りかけて、待ち画面が${pending ? "出た後" : "出る前"}に戻っても、読み直して開く`, async ({
        page,
    }) => {
        const loads = await missAssets(page, WASM, 4);
        await page.route(/\/assets\/RshogiViewerListPage-[^/]+\.js$/, () => {});
        await page.goto("/privacy");
        await openPlay(page);
        // 4 回目の失敗のあとは次の読み直しまで 4 秒ある
        await expect.poll(loads, { timeout: 15_000 }).toBe(4);
        await page.waitForFunction(() => document.documentElement.dataset.staleReload);
        await page.getByRole("link", { name: "観戦", exact: true }).first().click();
        await page.waitForFunction(() => !document.documentElement.dataset.staleReload);
        if (pending) await expect(page.getByText("読み込み中...", { exact: true })).toBeVisible();
        await page.goBack();
        await expect.poll(loads, { timeout: 15_000 }).toBe(5);
        await expect(startButton(page)).toBeEnabled({ timeout: 15_000 });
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
