import { expect, type Locator, test } from "@playwright/test";

test.use({ isMobile: true, hasTouch: true });

test("320pxの研究ノートで両端の手送りをすべて表示する", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto("/studies");
    await page.locator("input[type=file]").setInputFiles({
        name: "game.kif",
        mimeType: "text/plain",
        buffer: Buffer.from(
            "手合割：平手\n手数----指手---------消費時間--\n1 ７六歩(77)\n2 ３四歩(33)\n",
        ),
    });
    await page.getByRole("tab", { name: "棋譜", exact: true }).tap();
    await page.addStyleTag({
        content: 'div:has(> nav[aria-label="局面の移動"]) { max-width: 266px; }',
    });
    const navigation = page.getByRole("navigation", { name: "局面の移動" });
    expect((await navigation.boundingBox())?.width).toBeLessThanOrEqual(266);
    const start = navigation.getByRole("button", { name: "最初へ" });
    const end = navigation.getByRole("button", { name: "最後へ" });
    await expect(start).toBeInViewport({ ratio: 1 });
    await expect(end).toBeInViewport({ ratio: 1 });
    await end.tap();
    await expect(navigation.getByText("2/2", { exact: true })).toBeVisible();
    await start.tap();
    await expect(navigation.getByText("0/2", { exact: true })).toBeVisible();
});

// Viewport intersection alone does not detect overlap from the sticky column header.
async function expectFullyReadableMove(row: Locator) {
    await expect(row).toHaveAttribute("aria-current", "true");
    await expect(row).toBeInViewport({ ratio: 1 });
    await expect
        .poll(() =>
            row.evaluate((button) => {
                const stickyHeader = button
                    .closest("section")
                    ?.querySelector("[data-move-list-header]");
                const { top, bottom } = button.getBoundingClientRect();
                if (!stickyHeader || top < stickyHeader.getBoundingClientRect().bottom - 0.5) {
                    return false;
                }
                for (let parent = button.parentElement; parent; parent = parent.parentElement) {
                    if (
                        !["auto", "hidden", "scroll"].includes(getComputedStyle(parent).overflowY)
                    ) {
                        continue;
                    }
                    const clip = parent.getBoundingClientRect();
                    if (top < clip.top - 0.5 || bottom > clip.bottom + 0.5) return false;
                }
                return true;
            }),
        )
        .toBe(true);
}

for (const touch of [false, true]) {
    test.describe(touch ? "タッチ操作" : "PC操作", () => {
        test.use({ isMobile: touch, hasTouch: touch });
        test("800×600の研究ノートで棋譜・盤・操作欄を保つ", async ({ page }) => {
            await page.setViewportSize({ width: 800, height: 600 });
            await page.route("**/api/auth/session", (route) =>
                route.fulfill({ json: { authenticated: false } }),
            );
            await page.goto("/studies");
            await page.locator("input[type=file]").setInputFiles({
                name: "game.kif",
                mimeType: "text/plain",
                buffer: Buffer.from(
                    "開始日時：2026/11/15 04:08:26\n終了日時：2026/11/15 04:13:34\n場所：東京\n手合割：平手\n先手：先手\n後手：後手\n手数----指手---------消費時間--\n1 ７六歩(77)\n2 ３四歩(33)\n",
                ),
            });
            await expect(page.getByText("対局日時", { exact: false })).toBeVisible({
                timeout: 15_000,
            });
            const moves = page.getByRole("region", { name: "棋譜と変化" });
            const first = moves.getByRole("button", { name: /^1 .*7六歩/ });
            await first.click();
            await expect(first).toHaveAttribute("aria-current", "true");
            await expect(page.locator('[data-square="3c"]:visible')).toHaveAccessibleName(
                /後手の歩/,
            );
            const saveKif = page.getByRole("button", { name: "棋譜をファイルに保存（KIF）" });
            for (const control of [
                first,
                page.locator('[data-square="9a"]:visible'),
                page.locator('[data-square="1i"]:visible'),
                page.getByRole("button", { name: "最後の局面へ" }),
                saveKif,
            ]) {
                await expect(control).toBeInViewport({ ratio: 1 });
            }
            await expectFullyReadableMove(first);
            expect(await page.evaluate(() => window.scrollY)).toBe(0);

            const graphToggle = page.getByRole("button", { name: "評価値グラフ", exact: true });
            const before = await Promise.all(
                [first, page.locator('[data-square="9a"]:visible'), saveKif].map((el) =>
                    el.boundingBox(),
                ),
            );
            await graphToggle.click();
            const graph = page.getByRole("dialog", { name: "評価値グラフ" });
            await expect(graph.getByRole("img", { name: "評価値推移グラフ" })).toBeVisible();
            await expectFullyReadableMove(first);
            expect(
                await Promise.all(
                    [first, page.locator('[data-square="9a"]:visible'), saveKif].map((el) =>
                        el.boundingBox(),
                    ),
                ),
            ).toEqual(before);
            await page.keyboard.press("Escape");
            await expect(graph).toBeHidden();
            await expect(graphToggle).toBeFocused();

            await page.getByRole("button", { name: "コメントを開く" }).click();
            const comment = page.getByRole("textbox", { name: "コメント" });
            await comment.fill("この手をあとで確認する");
            await page.getByRole("button", { name: "完了", exact: true }).click();
            await page.getByRole("button", { name: "コメントを開く" }).click();
            await expect(comment).toHaveValue("この手をあとで確認する");
            await page.getByRole("button", { name: "完了", exact: true }).click();
            await page.getByRole("button", { name: "最後の局面へ" }).click();
            await expectFullyReadableMove(moves.getByRole("button", { name: /^2 .*3四歩/ }));
            expect(await page.evaluate(() => window.scrollY)).toBe(0);
        });
    });
}

test.describe("背の低い PC の取り込み棋譜", () => {
    test.use({ isMobile: false, hasTouch: false });
    test("800×600で棋譜を手送りしても選択行が完全に読める", async ({ page }) => {
        await page.setViewportSize({ width: 800, height: 600 });
        await page.route("**/api/auth/session", (route) =>
            route.fulfill({ json: { authenticated: false } }),
        );
        await page.goto("/studies");
        const files = Array.from({ length: 9 }, (_, index) => index + 1);
        const opening = files.flatMap((file) => [`+${file}7${file}6FU`, `-${file}3${file}4FU`]);
        const continuation = [1, 3, 5, 7].flatMap((file) => [
            `+${file}6${file}5FU`,
            `-${file + 1}4${file + 1}5FU`,
        ]);
        await page.locator("input[type=file]").setInputFiles({
            name: "game.csa",
            mimeType: "text/plain",
            buffer: Buffer.from(
                [
                    "V2.2",
                    "N+RAMU",
                    "N-Panda",
                    "PI",
                    "+",
                    ...opening,
                    ...continuation.flatMap((move, index) => [move, `'** ${100 + index * 50}`]),
                    "%TORYO",
                ].join("\n"),
            ),
        });

        const moves = page.getByRole("region", { name: "棋譜と変化" });
        const row = (ply: number) => moves.getByRole("button", { name: new RegExp(`^${ply} `) });
        await page.getByRole("button", { name: "最後の局面へ" }).click();
        await expectFullyReadableMove(row(26));
        await page.keyboard.press("ArrowLeft");
        await expectFullyReadableMove(row(25));
        await row(24).click();
        await expectFullyReadableMove(row(24));

        await page.getByRole("button", { name: "評価値グラフ", exact: true }).click();
        const graph = page.getByRole("dialog", { name: "評価値グラフ" });
        await expect(graph.getByText("棋譜の値", { exact: true })).toBeVisible();
        await expectFullyReadableMove(row(24));
        await page.keyboard.press("Escape");
        await expect(graph).toBeHidden();

        await page.getByRole("button", { name: "コメントを開く" }).click();
        const comment = page.getByRole("textbox", { name: "コメント" });
        await expect(comment).toBeInViewport({ ratio: 1 });
        await comment.fill("終盤の変化");
        await page.getByRole("button", { name: "完了", exact: true }).click();
        await page.getByRole("button", { name: "コメントを開く" }).click();
        await expect(comment).toHaveValue("終盤の変化");
        await page.getByRole("button", { name: "完了", exact: true }).click();
        await page.keyboard.press("ArrowLeft");
        await expectFullyReadableMove(row(23));
        expect(await page.evaluate(() => window.scrollY)).toBe(0);
    });
});

test("760pxの研究ノートで盤と棋譜を見ながら指し手を選べる", async ({ page }) => {
    await page.setViewportSize({ width: 760, height: 900 });
    await page.goto("/");
    await page
        .getByRole("navigation", { name: "主な機能" })
        .getByRole("link", { name: "研究ノート" })
        .tap();
    await page.getByRole("button", { name: "平手から研究ノートを作る" }).tap();
    await page.getByRole("tab", { name: "棋譜", exact: true }).tap();
    await page.locator('[data-square="7g"]:visible').tap();
    await page.locator('[data-square="7f"]:visible').tap();
    await page.locator('[data-square="3c"]:visible').tap();
    await page.locator('[data-square="3d"]:visible').tap();

    const moves = page.getByRole("region", { name: "棋譜と変化" });
    const first = moves.getByRole("button", { name: /^1 .*7六歩/ });
    await first.tap();
    await expect(first).toHaveAttribute("aria-current", "true");
    await expect(page.locator('[data-square="3c"]:visible')).toHaveAccessibleName(/後手の歩/);
});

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
            await expect(dialog.getByRole("tab", { name: "☗ 先手" })).toBeFocused();
            // 準備が済むまで「対局開始」は押せず、フォーカスの順にも入らない。
            const start = dialog.getByRole("button", { name: "対局開始", exact: true });
            await expect(start).toBeEnabled({ timeout: 15_000 });
            await page.keyboard.press("Shift+Tab");
            await expect(start).toBeFocused();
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

// 局面編集の下端に留める行（先に指す人・この局面に決める）が、開いた直後に何を覆うかを確かめる。
// 押せるかは中心の点に何が描かれているかで見る（click は覆われていても画面を送って押してしまう）。
for (const [width, height] of [
    [375, 812],
    [390, 664],
    [320, 568],
] as const) {
    test(`${width}x${height} の開始局面の編集で、先に指す人を選べ、決めるボタンが画面に入る`, async ({
        page,
    }) => {
        await page.setViewportSize({ width, height });
        await page.goto("/play");
        await page.getByRole("button", { name: "対局開始", exact: true }).waitFor();
        await page.getByLabel("相手", { exact: true }).selectOption("material");
        await page.getByLabel("開始局面", { exact: true }).selectOption("edit");
        const decide = page.getByRole("button", { name: "この局面に決める", exact: true });
        await expect(decide).toBeInViewport({ ratio: 1 });
        const ai = page.getByRole("button", { name: /^簡易AI（後手）$/ });
        await expect(ai).toBeInViewport({ ratio: 1 });
        const layout = await page.evaluate(() => {
            const fieldset = document.querySelector("fieldset");
            if (!fieldset) throw new Error("先に指す人の選択肢がありません");
            const options = [...fieldset.querySelectorAll("button")].map((option) => {
                const box = option.getBoundingClientRect();
                const hit = document.elementFromPoint(
                    box.left + box.width / 2,
                    box.top + box.height / 2,
                );
                return hit !== null && option.contains(hit);
            });
            const pinnedTop = fieldset.closest("section")?.getBoundingClientRect().top ?? 0;
            const handButtons = [
                ...document.querySelectorAll<HTMLElement>('[data-zone^="hand-"] button'),
            ]
                .filter((button) => button.checkVisibility())
                .map((button) => button.getBoundingClientRect().bottom);
            return {
                options,
                pinnedTop,
                handButtonCount: handButtons.length,
                handBottom: Math.max(...handButtons),
            };
        });
        expect(layout.options).toEqual([true, true]);
        // 両方の持ち駒（7 種ずつ。押すと枚数を変えられる）
        expect(layout.handButtonCount).toBe(14);
        // 盤と両方の持ち駒も、下端に留める行に覆われずに入る。
        expect(layout.handBottom).toBeLessThanOrEqual(layout.pinnedTop);
        await ai.click();
        await expect(ai).toHaveAttribute("aria-pressed", "true");
    });
}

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
for (const width of [375, 320]) {
    test(`${width}x553 で対局から終局まで、縦にはみ出さず盤が動かない`, async ({ page }) => {
        await page.setViewportSize({ width, height: 553 });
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
        for (const name of ["結果", "もう一局", "研究ノートで開く"]) {
            await expect(page.getByRole("button", { name, exact: true })).toBeInViewport({
                ratio: 1,
            });
        }
        await kifuButton.press("Enter");
        const kifu = page.getByRole("dialog", { name: "棋譜", exact: true });
        const aiMove = kifu.getByRole("button", { name: /^2\D/ });
        await expect(aiMove).toBeFocused();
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
}

// 自分の帯は、盤を縮めずに盤の下へ入る画面だけ盤の下に出す。どちらの画面でも縦にはみ出さない。
for (const { width, height, myBar } of [
    { width: 375, height: 742, myBar: true },
    { width: 390, height: 664, myBar: false },
]) {
    test(`${width}x${height} の対局中、自分の帯を${myBar ? "盤の下に出す" : "出さず時間を操作の帯に出す"}`, async ({
        page,
    }) => {
        await page.setViewportSize({ width, height });
        await page.goto("/play");
        await page.getByRole("button", { name: /対局開始$/ }).waitFor();
        await page.getByLabel("相手", { exact: true }).selectOption("material");
        await page.getByLabel("AI の考慮時間", { exact: true }).selectOption("1");
        await page.getByRole("button", { name: "10分 秒読み30秒", exact: true }).click();
        await page.getByRole("button", { name: "対局開始", exact: true }).click();
        await page.locator('[data-square="7g"]').click();
        await page.locator('[data-square="7f"]').click();
        await expect(page.getByText("あなたの番です")).toBeVisible();
        await expect(page.getByText("あなた", { exact: true })).toHaveCount(myBar ? 1 : 0);
        // 自分の時間は帯か操作の帯のどちらか一方だけに出る。
        const clock = page.getByText(/^残り \d+:\d{2}$/);
        await expect(clock).toHaveCount(1);
        await expect(clock).toBeInViewport();
        await expect
            .poll(() => page.evaluate(() => document.documentElement.scrollHeight))
            .toBeLessThanOrEqual(height);
    });
}

test("終局後に棋譜を確認し、次の対局の設定と同じ設定での再戦に進める", async ({ page }) => {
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
    await expect(
        result.getByRole("button", { name: "研究ノートで開く", exact: true }),
    ).toBeInViewport();
    expect((await square.boundingBox())?.y).toBe(boardTop);

    // 閉じると、結果は盤の上の行と下端の操作に残る。
    await result.getByRole("button", { name: "盤を見る" }).click();
    await expect(result).toBeHidden();
    await expect(page.getByRole("heading", { name: "あなたの負け" })).toBeVisible();
    await expect(
        page.getByRole("button", { name: "研究ノートで開く", exact: true }),
    ).toBeInViewport();
    expect((await square.boundingBox())?.y).toBe(boardTop);

    const hand = await page.locator('[data-zone="hand-sente"]:visible').boundingBox();
    const firstMove = page.getByRole("button", { name: /^1.*7六歩/ });
    const move = await firstMove.boundingBox();
    if (!hand || !move) throw new Error("持ち駒または棋譜が画面にありません");
    expect(hand.y + hand.height).toBeLessThanOrEqual(move.y);
    await firstMove.tap();
    const kifuButton = page.getByRole("button", { name: "棋譜を表示（1/2）", exact: true });
    await expect(kifuButton).toBeVisible();
    await kifuButton.click();
    const kifu = page.getByRole("dialog", { name: "棋譜", exact: true });
    for (const format of ["KIF", "CSA", "USI"]) {
        const copy = kifu.getByRole("button", { name: `${format} 形式でコピー` });
        await expect(copy).toBeVisible();
        await expect
            .poll(async () => (await copy.boundingBox())?.height)
            .toBeGreaterThanOrEqual(40);
    }
    await kifu.getByRole("button", { name: "閉じる", exact: true }).click();
    await expect(kifu).toBeHidden();

    // 閉じた後も「結果」でシートを開き直し、条件を変えて次の対局へ進める。
    await page.getByRole("button", { name: "結果", exact: true }).click();
    await expect(result).toBeVisible();
    await result.getByRole("button", { name: "設定を変える", exact: true }).click();
    await expect(page.getByRole("button", { name: "対局開始", exact: true })).toBeInViewport({
        ratio: 1,
    });
    await expect(page.getByLabel("相手", { exact: true })).toHaveValue("material");
    await expect(page.getByLabel("AI の考慮時間", { exact: true })).toHaveValue("1");

    await page.getByRole("button", { name: "対局開始", exact: true }).click();
    await expect(page.getByText("あなたの番です")).toBeVisible();
    const board = await square.boundingBox();
    await resign.click();
    await page.getByRole("button", { name: "投了する", exact: true }).click();
    await result.getByRole("button", { name: "もう一局", exact: true }).click();
    await expect(result).toBeHidden();
    await expect(page.getByText("あなたの番です")).toBeVisible();
    await expect(page.getByText("簡易AI", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("1手1秒", { exact: true })).toBeVisible();
    expect(await square.boundingBox()).toEqual(board);
});

test.describe("PC の対局設定", () => {
    test.use({ isMobile: false, hasTouch: false });

    for (const width of [1024, 980]) {
        test(`${width}x600 で対局開始とフォーカス中の開始局面が見える`, async ({ page }) => {
            await page.setViewportSize({ width, height: 600 });
            await page.goto("/play");
            const start = page.getByRole("button", { name: "対局開始", exact: true });
            await expect(start).toBeInViewport({ ratio: 1 });
            await start.click({ trial: true });
            expect(await page.evaluate(() => window.scrollY)).toBe(0);

            const opponent = page.getByLabel("相手", { exact: true });
            await opponent.selectOption("material");
            await opponent.focus();
            const startPosition = page.getByLabel("開始局面", { exact: true });
            for (let tab = 0; tab < 30; tab++) {
                await page.keyboard.press("Tab");
                if (await startPosition.evaluate((element) => element === document.activeElement)) {
                    break;
                }
            }
            await expect(startPosition).toBeFocused();
            await expect(startPosition).toBeInViewport({ ratio: 1 });
            await expect(start).toBeInViewport({ ratio: 1 });
            await expect
                .poll(async () => {
                    const position = await startPosition.boundingBox();
                    const button = await start.boundingBox();
                    if (!position || !button) throw new Error("開始局面または対局開始がありません");
                    return position.y + position.height - button.y;
                })
                .toBeLessThanOrEqual(0);
            await start.click();
            await expect(page.getByRole("heading", { name: "対局中" })).toBeAttached();
        });
    }

    for (const height of [720, 800]) {
        test(`1280x${height} で対局開始が通常の位置にある`, async ({ page }) => {
            await page.setViewportSize({ width: 1280, height });
            await page.goto("/play");
            const start = page.getByRole("button", { name: "対局開始", exact: true });
            await expect(start).toBeInViewport({ ratio: 1 });
            const stickyBox = await start.boundingBox();
            const wrapper = start.locator("..");
            await wrapper.evaluate((element) => {
                element.style.position = "static";
            });
            expect(await start.boundingBox()).toEqual(stickyBox);
        });
    }
});

// 入力欄とボタンを横に並べた行・盤・パンくずが、いちばん狭い幅でも横にはみ出さないこと。
for (const [path, settled] of [
    ["/online", "招待リンクまたはルーム ID で参加"],
    ["/online/create", "持ち時間（先手・後手で同じ）"],
    ["/studies", "研究ノートを作る"],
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

test("ルーム ID の「参加する」が縦書きに折れない", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto("/online");
    const box = await page.getByRole("button", { name: "参加する", exact: true }).boundingBox();
    expect(box?.height).toBeLessThanOrEqual(48);
});

test("ルームを作る画面で、AI サポートやパス権を切り替えても作成ボタンの位置が変わらない", async ({
    page,
}) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/online/create");
    await page.getByPlaceholder("プレイヤー名").fill("Alice");
    const submit = page.getByRole("button", { name: "ルームを作る", exact: true });
    const createY = (await submit.boundingBox())?.y;
    await page.getByRole("button", { name: "詳細設定" }).click();
    await page.getByRole("checkbox", { name: "AI サポート" }).check();
    for (const side of ["先手（▲）", "後手（△）"]) {
        await page
            .getByRole("group", { name: `${side}が AI に聞ける回数` })
            .getByRole("radio", { name: "回数を決める" })
            .check();
        await page.getByRole("spinbutton", { name: `${side}が AI に聞ける回数` }).fill("-1");
    }
    await page.getByRole("spinbutton", { name: "1 回に考える時間" }).fill("1.2345");

    // 詳細設定の中は送れるので、最初の欄から最後の欄までの距離を比べる
    const lastFieldY = () =>
        page.getByRole("dialog").evaluate((dialog) => {
            const top = (selector: string) =>
                dialog.querySelector(selector)?.getBoundingClientRect().top;
            return (top("#ai-search-time") ?? 0) - (top("[name='pass-rights']") ?? 0);
        });
    const initialY = await lastFieldY();
    expect(initialY).toBeGreaterThan(0);

    await page
        .getByRole("group", { name: "先手（▲）が AI に聞ける回数" })
        .getByRole("radio", { name: "何回でも" })
        .check();
    expect(await lastFieldY()).toBe(initialY);

    await page.getByRole("checkbox", { name: "AI サポート" }).uncheck();
    expect(await lastFieldY()).toBe(initialY);

    await page.getByRole("radio", { name: "あり", exact: true }).check();
    expect(await lastFieldY()).toBe(initialY);
    await page.getByRole("radio", { name: "なし", exact: true }).check();
    expect(await lastFieldY()).toBe(initialY);

    await page.getByRole("button", { name: "閉じる" }).click();
    expect(createY).toBeDefined();
    expect((await submit.boundingBox())?.y).toBe(createY);
});
