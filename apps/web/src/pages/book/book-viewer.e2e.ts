import { expect, type Locator, type Page, test } from "@playwright/test";

const WINDOWS = [
    [1920, 950],
    [1440, 900],
    [1280, 800],
    [1180, 820],
    [1024, 768],
    [820, 1180],
    [810, 1000],
    [768, 950],
    [390, 664],
    [360, 640],
    [590, 746],
    [412, 430],
    [844, 390],
] as const;
/** ページを縦に送る、低い窓。 */
const LOW = new Set([430, 390]);

const board = (page: Page) => page.locator("[data-book-board]");
const next = (page: Page) => page.getByRole("button", { name: "次の手", exact: true });
const candidates = (page: Page) => page.locator("[data-book-candidate]");
const currentMove = (page: Page) => page.locator('main button[aria-current="step"]');

async function openSample(page: Page, [width, height]: readonly [number, number], query = "") {
    await page.setViewportSize({ width, height });
    await page.goto(`/book?book=sample&opening=kakugawari${query}`);
    await expect(board(page)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("heading", { name: /手目/ })).toBeVisible();
}

/** ページの中での位置。低い窓では、下にあるものを押すとページが送られる。 */
const boxOf = (locator: Locator) =>
    locator.evaluate((element) => {
        const { x, y, width, height } = element.getBoundingClientRect();
        return { x, y: y + window.scrollY, width, height };
    });
const scrolled = (page: Page) => page.evaluate(() => window.scrollY);

async function openMenuItem(page: Page, name: string) {
    await page.getByRole("button", { name: "メニュー", exact: true }).last().click();
    const menu = page.getByRole("dialog");
    await menu.getByRole("button", { name, exact: true }).click();
    // 閉じきる前に次を開くと、前の分が閉じる知らせで一緒に閉じる。
    await expect(menu).toHaveCount(0);
}

/** 局面を渡す入口。幅で、表題の行・⋯・探すのどれかにある。探すでは、名前の後に補足が付くことがある。 */
async function openEntry(page: Page, name: string) {
    const button = page.getByRole("button", { name: new RegExp(`^${name}`) });
    if (await button.first().isVisible()) return button.first().click();
    const find = page.getByRole("button", { name: "探す", exact: true });
    if (!(await find.isVisible())) return openMenuItem(page, name);
    await find.click();
    await button.last().click();
}

const SHORT_KIFU = "startpos moves 2g2f 8c8d 7g7f 8d8e 8h7g 3c3d 9g9f 9c9d";
/** 14 手目までが見本の定跡にあり、そこから外れる矢倉。 */
const YAGURA_KIFU =
    "startpos moves 7g7f 8c8d 7i6h 3c3d 6h7g 7a6b 5g5f 5c5d 3i4h 3a4b 4i5h 4a3b 6g6f 5a4a 5h6g 7c7d 6i7h 6a5b 5i6i 4a3a";

const paste = (page: Page, text: string) =>
    page.evaluate((given) => {
        const data = new DataTransfer();
        data.setData("text/plain", given);
        document.body.dispatchEvent(
            new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }),
        );
    }, text);

async function pasteKifu(page: Page) {
    await paste(page, SHORT_KIFU);
    await expect(page.getByText(/8手の棋譜を読んだ/)).toBeVisible();
    // 見出しは、候補手が届いてから替わる。届くまでは数字キーが効かない。
    await expect(page.getByRole("heading", { name: "☗9手目" })).toBeVisible();
}

for (const size of WINDOWS) {
    const [width, height] = size;
    test(`${width}×${height} で、どの状態でも盤が動かず、横にはみ出さない`, async ({ page }) => {
        await openSample(page, size);
        const start = await boxOf(board(page));
        const same = async (state: string) => {
            expect(await boxOf(board(page)), state).toEqual(start);
            if (!LOW.has(height)) expect(await scrolled(page), state).toBe(0);
            const over = await page.evaluate(() => {
                const { scrollWidth, clientWidth } = document.documentElement;
                return scrollWidth - clientWidth;
            });
            expect(over, state).toBeLessThanOrEqual(0);
        };
        await page.keyboard.press("ArrowLeft");
        await same("手送り");
        await page.keyboard.press("3");
        await same("分岐");
        await openMenuItem(page, "盤を反転");
        await same("反転");
        await page.getByRole("button", { name: /^検討/ }).last().click();
        await expect(page.getByRole("heading", { name: "検討", exact: true })).toBeVisible();
        await same("検討");
        await page.keyboard.press("Escape");
        await expect(page.getByRole("heading", { name: "検討", exact: true })).toBeHidden();
        await same("検討から戻った後");
        const chooser = page.waitForEvent("filechooser");
        await openEntry(page, "画像から探す");
        await (await chooser).setFiles({
            name: "board.png",
            mimeType: "image/png",
            buffer: await board(page).screenshot(),
        });
        await expect(page.getByRole("heading", { name: "画像から探す" })).toBeVisible();
        await same("画像");
        await page.keyboard.press("Escape");
        await expect(page.getByRole("heading", { name: "画像から探す" })).toBeHidden();
        await same("画像から戻った後");
        await openEntry(page, "駒を並べる");
        await expect(page.getByRole("heading", { name: "駒を並べる" })).toBeVisible();
        await same("駒を並べる");
        await page.keyboard.press("Escape");
        await openEntry(page, "似た局面");
        await expect(page.getByRole("heading", { name: "似た局面" })).toBeVisible();
        await same("似た局面");
        const found = page.locator("[data-kifu-scroll], main").getByRole("button", { name: /→/ });
        await found.first().click();
        await expect(page.getByRole("button", { name: "元の局面へ" })).toBeVisible();
        await same("似た局面の札");
        await page.goBack();
        await expect(page.getByRole("button", { name: "元の局面へ" })).toBeHidden();
        await same("似た局面から戻った後");
        for (const panel of ["足した手", "書き出す", "ここから切り出す"]) {
            await openMenuItem(page, panel);
            await expect(page.getByRole("heading", { name: panel })).toBeVisible();
            await same(panel);
            await page.keyboard.press("Escape");
            await same(`${panel}から戻った後`);
        }
        await page.keyboard.press("End");
        await expect(next(page)).toBeDisabled();
        await same("手順の終わり");

        const { scrollHeight, clientHeight } = await page.evaluate(() => {
            const { scrollHeight, clientHeight } = document.documentElement;
            return { scrollHeight, clientHeight };
        });
        if (LOW.has(height)) expect(scrollHeight).toBeGreaterThan(clientHeight);
        else expect(scrollHeight).toBe(clientHeight);
    });
}

for (const size of WINDOWS) {
    const [width, height] = size;
    test(`${width}×${height} で、開く前から棋譜・似た局面・戻るまで通しても盤が動かない`, async ({
        page,
    }) => {
        await page.setViewportSize({ width, height });
        await page.goto("/book");
        await page.getByRole("button", { name: "矢倉", exact: true }).click();
        await expect(board(page)).toBeVisible({ timeout: 20_000 });
        await expect(candidates(page).first()).toBeVisible();
        const start = await boxOf(board(page));
        const same = async (state: string) =>
            expect(await boxOf(board(page)), state).toEqual(start);
        const at = (ply: number) => expect(page).toHaveURL(new RegExp(`[?&]ply=${ply}(&|$)`));
        await page.keyboard.press("Home");
        await at(0);
        for (let ply = 1; ply <= 10; ply++) {
            await candidates(page).first().click();
            await expect(page.getByRole("heading", { name: `${ply + 1}手目` })).toBeVisible();
            await same(`候補手を ${ply} 手進めた`);
        }
        await at(10);

        // 進む前の局面で、手順の続きでない手を選ぶ。
        await page.keyboard.press("Home");
        await at(0);
        await expect(candidates(page).nth(1)).toBeEnabled();
        await candidates(page).nth(1).click();
        await at(1);
        await same("別の手へ分岐した");
        const previous = page.getByRole("button", { name: "前の手順へ", exact: true });
        await previous.click();
        await at(0);
        await expect(previous).toBeVisible();
        await same("前の手順へ戻った");

        await paste(page, YAGURA_KIFU);
        await expect(page.getByText("20手の棋譜を読んだ。定跡は14手目まで")).toBeVisible();
        await at(13);
        await same("棋譜を貼った");

        await page.keyboard.press("ArrowRight");
        await page.keyboard.press("ArrowRight");
        await at(15);
        await expect(page.getByText(/^(定跡は14手目[☗☖]|15手目.*候補手に無い)/)).toBeVisible();
        await same("定跡に無い局面");
        const arrows = page.locator("[data-arrow]");
        await expect(arrows).toHaveCount(0);
        const cards = page.locator("main button").filter({ hasText: /^(最善|評価値) / });
        await expect(cards).toHaveCount(3);
        await same("似た局面が届いた");
        await cards.nth(1).click();
        const origin = page.getByRole("button", { name: "元の局面へ" });
        await expect(origin).toBeVisible();
        // 違う升の印が出ている間は、候補手の矢印を引かない。
        await expect(arrows).toHaveCount(0);
        await same("似た局面へ移った");
        await origin.click();
        await expect(origin).toBeHidden();
        await at(15);
        await same("元の局面へ戻った");

        await page.getByRole("button", { name: /^14手目の候補手へ/ }).click();
        await at(13);
        await same("候補手がある所へ戻った");
        await page.keyboard.press("Shift+ArrowLeft");
        await at(3);
        const played = candidates(page).filter({ hasText: "棋譜" });
        await expect(played).toBeVisible();
        const other = candidates(page).filter({ hasNotText: "棋譜" }).first();
        await other.click();
        await at(4);
        const name = (await currentMove(page).textContent()) ?? "";
        const back = page.getByRole("button", { name: "棋譜へ戻る", exact: true });
        await expect(back).toBeVisible();
        await same("棋譜から分岐した");
        await back.click();
        await at(3);
        await expect(back).toBeHidden();
        await same("棋譜へ戻った");

        await page.goBack();
        await at(4);
        await expect(currentMove(page)).toHaveText(name);
        await expect(back).toBeVisible();
        await same("ブラウザの戻る");
    });
}

test("手を進め続けても盤が動かない", async ({ page }) => {
    await openSample(page, [390, 664], "&ply=0");
    const start = await boxOf(board(page));
    for (let i = 0; i < 47 && (await next(page).isEnabled()); i++) {
        await next(page).click();
        expect(await boxOf(board(page))).toEqual(start);
    }
    await expect(next(page)).toBeDisabled();
});

for (const [size, rows] of [
    [[390, 664], 4],
    [[360, 640], 4],
    [[590, 746], 5],
    [[768, 950], 5],
    [[1180, 820], 16],
    [[1280, 800], 16],
    [[1920, 950], 16],
] as const) {
    test(`${size.join("×")} で候補手 ${rows} 行が送らずに見える`, async ({ page }) => {
        await openSample(page, size, "&ply=0");
        await expect(board(page)).toBeInViewport({ ratio: 1 });
        await expect(next(page)).toBeInViewport({ ratio: 1 });
        const row = candidates(page).nth(rows - 1);
        await expect(row).toBeInViewport({ ratio: 1 });
        // 送れる欄の外に切れた分も、見えていないと数える。
        const cut = await row.evaluate((element) => {
            const scroller = element.closest("[data-kifu-scroll]");
            const { bottom } = element.getBoundingClientRect();
            return scroller ? bottom - scroller.getBoundingClientRect().bottom : 0;
        });
        expect(cut).toBeLessThanOrEqual(0.5);
    });
}

for (const size of [
    [412, 430],
    [844, 390],
] as const) {
    test(`${size.join("×")} でページを送ると候補手 2 行に届く`, async ({ page }) => {
        await openSample(page, size, "&ply=0");
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        await expect(next(page)).toBeInViewport({ ratio: 1 });
        await expect(candidates(page).nth(0)).toBeInViewport({ ratio: 1 });
        await expect(candidates(page).nth(1)).toBeInViewport({ ratio: 1 });
        const top = await scrolled(page);
        await next(page).click();
        await candidates(page).nth(1).click();
        expect(await scrolled(page)).toBe(top);
    });
}

test("押す的が 40px 以上ある", async ({ page }) => {
    for (const size of [
        [390, 664],
        [1280, 800],
        [820, 1180],
    ] as const) {
        await openSample(page, size);
        const small = await page
            .locator("main button:visible, main a:visible")
            .evaluateAll((buttons) =>
                buttons
                    // 盤の升は、窓に合わせて決まる大きさ。駒は升の中にある。
                    .filter((button) => !button.closest("[data-book-board]"))
                    .map((button) => {
                        const { width, height } = button.getBoundingClientRect();
                        return { name: button.textContent, width, height };
                    })
                    .filter(({ width, height }) => width < 39.5 || height < 39.5),
            );
        expect(small, size.join("×")).toEqual([]);
    }
});

test("後手番でも、差は 1 位から離れるほど大きい", async ({ page }) => {
    await openSample(page, [1440, 900], "&ply=5");
    await expect(page.getByRole("heading", { name: "☖6手目" })).toBeVisible();
    const losses = await candidates(page).evaluateAll((rows) =>
        rows.map((row) => ({
            loss: Number(row.children[2]?.children[0]?.textContent),
            bar: row.children[2]?.children[1]?.getBoundingClientRect().width ?? 0,
        })),
    );
    expect(losses.length).toBeGreaterThan(5);
    for (const [i, { loss, bar }] of losses.slice(1).entries()) {
        expect(loss).toBeGreaterThanOrEqual(losses[i].loss);
        expect(bar).toBeGreaterThanOrEqual(losses[i].bar);
    }
});

test("別の手を 1 回で選び、戻るで元の手数に、前の手順へ 2 回で元の手順に戻る", async ({ page }) => {
    await openSample(page, [1280, 800], "&ply=9");
    const line = page.getByRole("region").or(page.locator("section")).filter({ hasText: "1位" });
    await expect(line.getByRole("button", { pressed: true }).first()).toBeVisible();
    await expect(page).toHaveURL(/ply=9/);

    // 8 手目の行の、通っていない手。
    const other = line.locator("li").nth(7).locator('button[aria-pressed="false"]').first();
    const name = (await other.textContent()) ?? "";
    await other.click();
    await expect(page).toHaveURL(/ply=8/);
    await expect(currentMove(page)).toHaveText(name);

    await page.goBack();
    await expect(page).toHaveURL(/ply=9/);
    await expect(currentMove(page)).toHaveText("7七銀");
    await page.goForward();
    await expect(currentMove(page)).toHaveText(name);

    const previous = page.getByRole("button", { name: "前の手順へ" });
    await previous.click();
    await expect(page).toHaveURL(/ply=9/);
    await previous.click();
    await expect(currentMove(page)).toHaveText(name);
});

test("ほかの手数の候補を開いている間の戻るは、欄だけを閉じる", async ({ page }) => {
    await openSample(page, [390, 664], "&ply=9");
    await candidates(page).nth(1).click();
    await expect(page).toHaveURL(/ply=10/);
    const length = await page.evaluate(() => window.history.length);
    await page
        .getByRole("button", { name: /手目 ほか\d/ })
        .last()
        .click();
    const close = page.getByRole("button", { name: "閉じる" });
    await expect(close).toBeVisible();
    await page.goBack();
    await expect(close).toBeHidden();
    await expect(page).toHaveURL(/ply=10/);
    expect(await page.evaluate(() => window.history.length)).toBe(length);
});

test("棋譜を渡して分岐し、棋譜へ戻るとブラウザの戻るで元の手数に戻る", async ({ page }) => {
    await openSample(page, [1280, 800]);
    await pasteKifu(page);
    const url = page.url();
    const ply = Number(new URL(url).searchParams.get("ply"));
    expect(ply).toBeGreaterThan(0);
    await expect(page.getByRole("button", { name: "棋譜へ戻る" })).toHaveCount(0);

    await page.keyboard.press("1");
    await page.keyboard.press("2");
    const back = page.getByRole("button", { name: "棋譜へ戻る" });
    await expect(back).toBeVisible();
    await back.click();
    await expect(page).toHaveURL(new RegExp(`ply=${ply}`));
    await expect(back).toHaveCount(0);
});

for (const size of [
    [1160, 800],
    [820, 1180],
    [768, 950],
    [360, 640],
] as const) {
    test(`${size.join("×")} で帰り道が出ても、上の行のボタンが重ならない`, async ({ page }) => {
        await openSample(page, size);
        await pasteKifu(page);
        await page.keyboard.press("1");
        await page.keyboard.press("2");
        const back = page.getByRole("button", { name: "棋譜へ戻る" });
        await expect(back).toBeVisible();
        const row = await boxOf(back);
        const boxes = await page.getByRole("button").evaluateAll((buttons) =>
            buttons
                .map((button) => button.getBoundingClientRect())
                .filter(({ width }) => width > 0)
                .map(({ left, right, top }) => ({ left, right, top })),
        );
        const line = boxes
            .filter(({ top }) => Math.abs(top - row.y) < 12)
            .sort((a, b) => a.left - b.left);
        expect(line.length).toBeGreaterThan(2);
        line.forEach(({ left, right }, i) => {
            expect(left).toBeGreaterThanOrEqual(line[i - 1]?.right ?? 0);
            expect(right).toBeLessThanOrEqual(size[0]);
        });
    });
}

test("URL に手順・局面・評価値を出さず、読み込み直しても同じ手順を開く", async ({ page }) => {
    await openSample(page, [1280, 800], "&ply=6");
    await page.keyboard.press("2");
    await expect(page).toHaveURL(/ply=7/);
    const { searchParams, pathname } = new URL(page.url());
    expect(pathname).toBe("/book");
    expect([...searchParams.keys()].sort()).toEqual(["book", "ply"]);
    await expect(page).toHaveTitle("定跡 | ラム将棋");

    const move = (await currentMove(page).textContent()) ?? "";
    await openMenuItem(page, "書き出す");
    await expect(page).toHaveURL(/view=export/);
    await page.reload();
    await expect(currentMove(page)).toHaveText(move);
    await expect(page.getByRole("heading", { name: "書き出す" })).toHaveCount(0);
});

test("キーボードで手を送り、候補手を選ぶ", async ({ page }) => {
    await openSample(page, [1280, 800], "&ply=0");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await expect(page).toHaveURL(/ply=2/);
    await page.keyboard.press("Shift+ArrowRight");
    await expect(page).toHaveURL(/ply=12/);
    await page.keyboard.press("Home");
    await expect(page).toHaveURL(/ply=0/);

    await candidates(page).first().focus();
    await page.keyboard.press("ArrowDown");
    await expect(candidates(page).nth(1)).toBeFocused();
    await expect(page).toHaveURL(/ply=0/);
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/ply=1/);
    await page.keyboard.press("Shift+?");
    await expect(page.getByRole("dialog", { name: "印と操作" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("盤で駒を動かすと、その手へ進む", async ({ page }) => {
    await openSample(page, [390, 664], "&ply=0");
    await page.locator('[data-square="7g"]').click();
    await page.locator('[data-square="7f"]').click();
    await expect(page).toHaveURL(/ply=1/);
    await expect(currentMove(page)).toHaveText("7六歩");
});

test("盤を触った後も、矢印キーで手を送れる", async ({ page }) => {
    await openSample(page, [1280, 800], "&ply=0");
    await page.locator('[data-square="7g"]').click();
    await page.locator('[data-square="7f"]').click();
    await expect(page).toHaveURL(/ply=1/);
    await page.keyboard.press("ArrowLeft");
    await expect(page).toHaveURL(/ply=0/);

    await openMenuItem(page, "足した手");
    await page.locator('[data-square="7g"]').click();
    await page.keyboard.press("Escape");
    // 1 回目の Esc は、選んだ駒を放すだけで、欄は閉じない。
    await expect(page.getByRole("heading", { name: "足した手" })).toBeVisible();
    await page.keyboard.press("ArrowRight");
    await expect(page).toHaveURL(/ply=1/);
});

test("似た局面を開いて戻ると、同じ手数の候補手に戻る", async ({ page }) => {
    for (const size of [
        [390, 664],
        [1280, 800],
    ] as const) {
        await openSample(page, size, "&ply=9");
        await candidates(page).nth(1).click();
        await expect(page).toHaveURL(/ply=10/);
        await openEntry(page, "似た局面");
        const title = page.getByRole("heading", { name: "似た局面" });
        await expect(title).toBeVisible();
        await page.goBack();
        await expect(title).toBeHidden();
        await expect(page).toHaveURL(/ply=10/);
        await expect(candidates(page).first()).toBeVisible();
    }
});

test("手を送ってすぐ読み込み直しても、送った所を開く", async ({ page }) => {
    await openSample(page, [1280, 800], "&ply=9");
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft");
    await page.reload();
    await expect(page.getByRole("heading", { name: "☖8手目" })).toBeVisible();
    await expect(page).toHaveURL(/ply=7/);
});

test("候補手を押してから欄が替わるまでの時間を測る", async ({ page }) => {
    await openSample(page, [1280, 800], "&ply=0");
    const times: number[] = [];
    for (let i = 0; i < 16; i++) {
        const row = candidates(page).nth(i % 3);
        if (!(await row.isVisible())) break;
        times.push(
            await row.evaluate(
                (button) =>
                    new Promise<number>((resolve) => {
                        const list = button.closest("ul");
                        const before = list?.textContent;
                        const from = performance.now();
                        const check = () => {
                            const stale = getComputedStyle(
                                list?.parentElement ?? document.body,
                            ).pointerEvents;
                            if (list?.textContent !== before && stale !== "none") {
                                resolve(performance.now() - from);
                            } else {
                                requestAnimationFrame(check);
                            }
                        };
                        (button as HTMLElement).click();
                        requestAnimationFrame(check);
                    }),
            ),
        );
    }
    const median = times.sort((a, b) => a - b)[Math.floor(times.length / 2)];
    test.info().annotations.push({
        type: "候補手の欄が替わるまで",
        description: `中央値 ${median.toFixed(1)} ms、最大 ${times.at(-1)?.toFixed(1)} ms、${times.length} 回`,
    });
    expect(times.length).toBeGreaterThan(5);
});
