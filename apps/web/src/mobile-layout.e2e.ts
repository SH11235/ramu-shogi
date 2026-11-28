import { expect, test } from "@playwright/test";

test.use({ isMobile: true, hasTouch: true });

for (const viewport of [
    { width: 320, height: 568 },
    { width: 375, height: 667 },
    { width: 667, height: 375 },
]) {
    test(`モバイルの対局の設定・操作・ページメニューに到達できる ${viewport.width}x${viewport.height}`, async ({
        page,
    }) => {
        await page.setViewportSize(viewport);
        await page.goto("/play");
        // 最初の画面は対局の設定（相手・手番・時間を選んで始める）。
        const start = page.getByRole("button", { name: /対局開始$/ });
        await start.waitFor();
        await expect
            .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
            .toBeLessThanOrEqual(viewport.width);
        await start.click({ trial: true });
        await page.getByLabel("相手", { exact: true }).selectOption("material");
        await page.getByRole("button", { name: "詳細設定", exact: true }).click({ trial: true });
        await page.getByRole("button", { name: "メニュー", exact: true }).click();
        await expect(page.getByRole("dialog")).toBeVisible();
    });
}

for (const { viewport, isMobile } of [
    { viewport: { width: 375, height: 553 }, isMobile: true },
    { viewport: { width: 1280, height: 800 }, isMobile: false },
]) {
    test.describe(`対局の詳細設定 ${viewport.width}px`, () => {
        test.use({ viewport, isMobile, hasTouch: isMobile });

        test("キーボードのフォーカスが詳細設定に入り、閉じると開いたボタンへ戻る", async ({
            page,
        }) => {
            await page.goto("/play");
            const trigger = page.getByRole("button", { name: "詳細設定", exact: true });
            await trigger.focus();
            await page.keyboard.press("Enter");

            const dialog = page.getByRole("dialog", { name: "詳細設定" });
            await expect(dialog.getByRole("checkbox", { name: "時間制限あり" })).toBeFocused();
            await page.keyboard.press("Shift+Tab");
            await expect(dialog.getByRole("button", { name: "閉じる", exact: true })).toBeFocused();
            await page.keyboard.press("Escape");
            await expect(dialog).toBeHidden();
            await expect(trigger).toBeFocused();
        });
    });
}

// 高さはブラウザのバーを除いた実際の表示域（iPhone SE・大きめの iPhone）。
for (const viewport of [
    { width: 320, height: 568 },
    { width: 375, height: 553 },
    { width: 430, height: 717 },
]) {
    test(`対局の設定が縦にはみ出さず 1 画面に収まる ${viewport.width}x${viewport.height}`, async ({
        page,
    }) => {
        await page.setViewportSize(viewport);
        await page.goto("/play");
        const start = page.getByRole("button", { name: "対局開始", exact: true });
        await start.waitFor();
        // 駒落ちは「どちらから指すか」の 1 行が増えるので、その状態でも測る。
        for (const startPosition of ["hirate", "bishop"]) {
            await page.getByLabel("開始局面", { exact: true }).selectOption(startPosition);
            await expect(start).toBeInViewport({ ratio: 1 });
            await expect
                .poll(() => page.evaluate(() => document.documentElement.scrollHeight))
                .toBeLessThanOrEqual(viewport.height);
        }
    });
}

test("持ち時間の「指定」は時間だけを聞き、決めた時間が選択肢に出て、設定は 1 画面に収まる", async ({
    page,
}) => {
    await page.setViewportSize({ width: 375, height: 553 });
    await page.goto("/play");
    await page.getByRole("button", { name: "対局開始", exact: true }).waitFor();
    const myTime = page.getByRole("group", { name: "あなたの持ち時間" });
    await myTime.getByRole("button", { name: "指定", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "あなたの持ち時間を指定" });
    await dialog.getByLabel("持ち時間").fill("5");
    await dialog.getByLabel("秒読み").fill("20");
    await dialog.getByRole("button", { name: "この時間にする" }).click();
    await expect(dialog).toBeHidden();
    await expect(myTime.getByRole("button", { name: "5分 秒読み20秒" })).toHaveAttribute(
        "aria-pressed",
        "true",
    );
    await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollHeight))
        .toBeLessThanOrEqual(553);
});

test("開始局面の編集が縦にはみ出さず、先に指す側を対局者で選べる", async ({ page }) => {
    await page.setViewportSize({ width: 430, height: 717 });
    await page.goto("/play");
    await page.getByRole("button", { name: "対局開始", exact: true }).waitFor();
    await page.getByLabel("相手", { exact: true }).selectOption("material");
    await page.getByLabel("開始局面", { exact: true }).selectOption("edit");
    const decide = page.getByRole("button", { name: "この局面に決める", exact: true });
    await expect(decide).toBeInViewport({ ratio: 1 });
    await page.getByRole("button", { name: /^簡易AI（後手）$/ }).click();
    await expect(page.getByRole("button", { name: /^簡易AI（後手）$/ })).toHaveAttribute(
        "aria-pressed",
        "true",
    );
    await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollHeight))
        .toBeLessThanOrEqual(717);
});

test("小画面の対局中、操作が画面の中に留まり、AI の読みの詳細も読める", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto("/play");
    await page.getByRole("button", { name: /対局開始$/ }).waitFor();
    await page.getByLabel("相手", { exact: true }).selectOption("material");
    // AI が先に指す（読みは AI が考え始めると帯に出る）。
    await page.getByRole("button", { name: "☖ 後手", exact: true }).click();
    await page.getByRole("button", { name: "対局開始", exact: true }).click();
    const reading = page.getByRole("button", { name: /^AI の読み 深さ/ });
    await expect(reading).toBeVisible();
    // 対局の操作は画面の下端に留まり、読みに覆われない。
    const resign = page.getByRole("button", { name: "投了", exact: true });
    await expect(resign).toBeInViewport();
    await resign.click({ trial: true });
    await reading.click();
    const sheet = page.getByRole("dialog", { name: /の読み$/ });
    await expect(sheet).toContainText("深さ");
    await page.getByRole("button", { name: "閉じる", exact: true }).click();
    await expect(sheet).toBeHidden();
    await resign.click({ trial: true });
});

// ブラウザのバー込みで高さ 553px の端末（iPhone SE）でも、対局中も終局後もページを縦に動かさず、
// 終局で盤の大きさ・位置を変えない。
test("375x553 で対局から終局まで、縦にはみ出さず盤が動かない", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 553 });
    await page.goto("/play");
    await page.getByRole("button", { name: /対局開始$/ }).waitFor();
    await page.getByLabel("相手", { exact: true }).selectOption("material");
    await page.getByLabel("AI の考慮時間", { exact: true }).selectOption("1");
    await page.getByRole("button", { name: "対局開始", exact: true }).click();
    const scrollHeight = () => page.evaluate(() => document.documentElement.scrollHeight);
    const square = page.locator('[data-square="5e"]');

    await page.locator('[data-square="7g"]').click();
    await page.locator('[data-square="7f"]').click();
    await expect(page.getByText("あなたの番です")).toBeVisible();
    await expect.poll(scrollHeight).toBeLessThanOrEqual(553);
    const board = await square.boundingBox();

    await page.getByRole("button", { name: "投了", exact: true }).click();
    await page.getByRole("button", { name: "投了する", exact: true }).click();
    const result = page.getByRole("dialog", { name: "あなたの負け" });
    await expect(result).toBeVisible();
    await result.getByRole("button", { name: "盤を見る" }).click();
    await expect(result).toBeHidden();
    await expect.poll(scrollHeight).toBeLessThanOrEqual(553);
    expect(await square.boundingBox()).toEqual(board);

    const kifuButton = page.getByRole("button", { name: "棋譜を表示（2/2）" });
    await expect(kifuButton).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole("button", { name: "もう一局", exact: true })).toBeInViewport({
        ratio: 1,
    });
    await kifuButton.click();
    const kifu = page.getByRole("dialog", { name: "棋譜", exact: true });
    const aiMove = kifu.getByRole("button", { name: /^2\D/ });
    await aiMove.focus();
    await page.keyboard.press("Enter");
    const reading = page.getByRole("dialog", { name: /の読み$/ });
    await expect(reading.getByRole("button", { name: "閉じる", exact: true })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(reading.getByRole("button", { name: "閉じる", exact: true })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(reading).toBeHidden();
    await expect(aiMove).toBeFocused();

    await kifu.getByRole("button", { name: /^1.*7六歩/ }).click();
    await kifu.getByRole("button", { name: "閉じる", exact: true }).click();
    await expect(kifu).toBeHidden();
    await expect(page.getByRole("button", { name: "棋譜を表示（1/2）" })).toBeFocused();
});

test("対局 → 投了 → 結果 → もう一局まで、盤が動かず操作に届く", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto("/play");
    await page.getByRole("button", { name: /対局開始$/ }).waitFor();
    await page.getByLabel("相手", { exact: true }).selectOption("material");
    await page.getByLabel("AI の考慮時間", { exact: true }).selectOption("1");
    await page.getByRole("button", { name: "対局開始", exact: true }).click();

    // 対局中: 盤と操作が 1 画面に収まり、縦にも横にもはみ出さない。
    const resign = page.getByRole("button", { name: "投了", exact: true });
    await expect(resign).toBeInViewport();
    const square = page.locator('[data-square="5e"]');
    const boardTop = (await square.boundingBox())?.y;
    await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollHeight))
        .toBeLessThanOrEqual(667);

    // 1 手指して、AI の応手を待つ。
    await page.locator('[data-square="7g"]').click();
    await page.locator('[data-square="7f"]').click();
    await expect(page.getByText("あなたの番です")).toBeVisible();

    // 投了すると、結果と次の一歩のシートが下から開く。盤は動かない。
    await resign.click();
    await page.getByRole("button", { name: "投了する", exact: true }).click();
    const result = page.getByRole("dialog", { name: "あなたの負け" });
    await expect(result).toBeVisible();
    await expect(result.getByRole("button", { name: "ノート", exact: true })).toBeInViewport();
    expect((await square.boundingBox())?.y).toBe(boardTop);

    // 閉じると、結果は盤の上の行と下端の操作に残る。
    await result.getByRole("button", { name: "盤を見る" }).click();
    await expect(result).toBeHidden();
    await expect(page.getByRole("heading", { name: "あなたの負け" })).toBeVisible();
    await expect(page.getByRole("button", { name: "ノート", exact: true })).toBeInViewport();
    expect((await square.boundingBox())?.y).toBe(boardTop);

    // もう一局は、同じ設定ですぐ始まる。
    await page.getByRole("button", { name: "もう一局", exact: true }).click();
    await expect(page.getByText("あなたの番です")).toBeVisible();
    expect((await square.boundingBox())?.y).toBe(boardTop);
});

// 入力欄とボタンを横に並べた行・盤・パンくずが、いちばん狭い幅でも横にはみ出さないこと。
for (const [path, settled] of [
    ["/online", "ルームID を入力して参加"],
    ["/online/create", "部屋を作成する"],
    ["/book-viewer", "定跡ファイルを選ぶ"],
    ["/studies", "研究ノートにする"],
    // 節の番号は改訂で変わるので、見出しの言葉だけで待つ。
    ["/privacy", /^\d+\. ポリシーの変更$/],
] as const) {
    test(`320px 幅で横にはみ出さない ${path}`, async ({ page }) => {
        await page.setViewportSize({ width: 320, height: 568 });
        await page.goto(path);
        // 本文が出そろってから測る（出る前は、はみ出していなくて当たり前なので）。
        await page.getByText(settled, { exact: true }).waitFor();
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
            320,
        );
    });
}

test("ルームID の「参加する」が縦書きに折れない", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto("/online");
    const box = await page.getByRole("button", { name: "参加する", exact: true }).boundingBox();
    expect(box?.height).toBeLessThanOrEqual(48);
});

test("定跡ビュアーの盤が画面の幅に収まる", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto("/book-viewer");
    await page.getByLabel("定跡ファイル").setInputFiles({
        name: "book.db",
        mimeType: "text/plain",
        buffer: Buffer.from(
            [
                "#YANEURAOU-DB2016 1.00",
                "sfen lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1",
                "7g7f 3c3d 0 32 1",
                "",
            ].join("\n"),
        ),
    });
    const square = page.locator('[data-square="1a"]');
    await square.waitFor();
    await expect
        .poll(async () => {
            const box = await square.boundingBox();
            return box ? box.x + box.width : Number.POSITIVE_INFINITY;
        })
        .toBeLessThanOrEqual(320);
    await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
        .toBeLessThanOrEqual(320);
});
