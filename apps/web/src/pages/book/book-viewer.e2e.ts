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
    // 保存していない新しい定跡がある間は、名前の後に続きが付く。
    await page.getByRole("button", { name: /^定跡のメニュー( |$)/ }).click();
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

/** 平手の初期局面の手。 */
type StartMove = readonly [usi: "9i9h" | "1i1h", value: number];

const START = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b -";
const bookText = (positions: readonly (readonly [sfen: string, rows: string[]])[]) =>
    [
        "#YANEURAOU-DB2016 1.00",
        ...positions.flatMap(([sfen, rows]) => [`sfen ${sfen}`, ...rows]),
        "",
    ].join("\n");
const upload = (name: string, text: string) => ({
    name,
    mimeType: "application/octet-stream",
    buffer: Buffer.from(text),
});

/** 開く・保存する画面を持たないブラウザにする。選ぶのは `<input>`、保存はダウンロードになる。 */
const withoutPickers = (page: Page) =>
    page.addInitScript(() => {
        Reflect.deleteProperty(window, "showOpenFilePicker");
        Reflect.deleteProperty(window, "showSaveFilePicker");
    });

/** 足した手の欄を開き、`sfen` の局面の手を `.db` から読み込む。 */
async function importRows(page: Page, sfen: string, rows: string[]) {
    await openMenuItem(page, "足した手");
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "足した手の操作" }).click();
    await page.getByRole("button", { name: "足した手を読み込む" }).click();
    await (await chooser).setFiles(upload("足した手.db", bookText([[sfen, rows]])));
    await expect(page.getByText(`足した手 ${rows.length} を読み込んだ`)).toBeVisible();
}
const importMoves = (page: Page, ...moves: StartMove[]) =>
    importRows(
        page,
        `${START} 1`,
        moves.map(([usi, value]) => `${usi} none ${value} 20 1`),
    );

/** 足した手を、端末に残せないようにする。 */
const refuseAdditions = (page: Page) =>
    page.evaluate(() => {
        const { put } = IDBObjectStore.prototype;
        IDBObjectStore.prototype.put = function (...args) {
            if (this.name === "additions") throw new DOMException("", "QuotaExceededError");
            return put.apply(this, args);
        };
    });

async function exportBook(page: Page) {
    await openMenuItem(page, "書き出す");
    await page.getByRole("button", { name: "新しい定跡を書き出す" }).click();
    await expect(page.getByText("1位の値が変わった局面")).toBeVisible({ timeout: 20_000 });
}

const panelTitle = (page: Page, name: string) => page.getByRole("heading", { name, exact: true });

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
        // 入口のシートが重なる前に撮る。暗く写ると、盤として読めない。
        const buffer = await board(page).screenshot();
        const chooser = page.waitForEvent("filechooser");
        await openEntry(page, "画像から探す");
        await (await chooser).setFiles({ name: "board.png", mimeType: "image/png", buffer });
        await expect(page.getByRole("heading", { name: "画像から探す" })).toBeVisible();
        // 幅のある画面では、盤の場所に渡した画像が入り、読み取った盤は欄の中に出る。
        const image = page.getByAltText("渡した画像");
        await expect(board(page)).toHaveCount(1);
        if ((await image.count()) === 0) await same("画像");
        else expect((await boxOf(image)).y).toBeGreaterThanOrEqual(start.y);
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
        const cards = page.locator("main button").filter({ hasText: /か所違い/ });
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

test("390×664 の定跡に無い局面で、似た局面の 1 枚目が送らずに見える", async ({ page }) => {
    await openSample(page, [390, 664]);
    await paste(page, YAGURA_KIFU);
    await expect(page.getByText(/20手の棋譜を読んだ/)).toBeVisible();
    await page.keyboard.press("End");
    const cards = page.locator("main button").filter({ hasText: /か所違い/ });
    await expect(cards).toHaveCount(3);
    await expect(cards.first()).toBeInViewport({ ratio: 1 });
});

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
        // 手順が先まで延びると、描く行が入れ替わる。測るのはその後にする。
        await expect(page.getByRole("button", { name: "最後へ" })).toBeEnabled();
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

test("別の手を試して戻ると、その先も元の手順に戻る", async ({ page }) => {
    await openSample(page, [1280, 800]);
    // 13 手目から先は、1 位の手で延ばした分。
    const played = page.locator('main li button[aria-pressed="true"]');
    await expect.poll(() => played.count()).toBeGreaterThan(12);
    const before = await played.allTextContents();
    await candidates(page).nth(1).click();
    await expect(page).toHaveURL(/ply=13/);
    await expect(played).not.toHaveText(before);
    await page.goBack();
    await expect(page).toHaveURL(/ply=12/);
    await expect(played).toHaveText(before);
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
    // スクロールバーの 15px を除いて、表題の行を持つ 2 つの配置の最小の幅になる窓。
    [1175, 800],
    [783, 950],
    [820, 1180],
    [360, 640],
] as const) {
    test(`${size.join("×")} で帰り道・足した手・書き出しが全部出ても、上の行のボタンが重ならない`, async ({
        page,
    }) => {
        await withoutPickers(page);
        await openSample(page, size);
        await importMoves(page, ["9i9h", 500]);
        await exportBook(page);
        await page.keyboard.press("Escape");
        await expect(panelTitle(page, "書き出す")).toBeHidden();
        await pasteKifu(page);
        await page.keyboard.press("1");
        await page.keyboard.press("2");
        const back = page.getByRole("button", { name: "棋譜へ戻る" });
        await expect(back).toBeVisible();
        if (size[0] >= 783) {
            const wide = size[0] >= 1175;
            for (const name of [
                "足した手 1",
                "新しい定跡を保存する",
                ...(wide ? ["前の手順へ"] : []),
            ]) {
                await expect(page.getByRole("button", { name, exact: true })).toBeVisible();
            }
        }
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

for (const size of [
    [1280, 800],
    [390, 664],
] as const) {
    test(`${size.join("×")} で駒を並べて見つけた局面を開き、戻ると駒も一覧も残る`, async ({
        page,
    }) => {
        await openSample(page, size);
        await openEntry(page, "駒を並べる");
        await page.getByRole("button", { name: "先手の銀" }).click();
        await board(page).locator('[data-square="7g"]').click();
        await page.getByRole("button", { name: "後手の銀" }).click();
        await board(page).locator('[data-square="2b"]').click();
        const cards = page.getByRole("button", { name: /^\d+手目 .*持ち駒/ });
        const list = page.getByRole("button", { name: /^見つかった局面/ });
        if (await list.isVisible()) await list.click();
        await expect(cards.first()).toBeVisible();
        const third = cards.nth(2);
        await third.scrollIntoViewIfNeeded();
        const [name, ply] = /^(\d+)手目 [☗☖]/.exec((await third.textContent()) ?? "") ?? [];
        await third.click();
        await expect(page).toHaveURL(new RegExp(`ply=${ply}`));
        await expect(page.getByText(`${name}`).first()).toBeVisible();

        await page.goBack();
        await expect(panelTitle(page, "見つかった局面")).toBeVisible();
        await expect(cards.nth(2)).toBeInViewport();
        await expect(board(page).locator('[data-square="7g"] img')).toHaveCount(1);
        await expect(board(page).locator('[data-square="7f"] img')).toHaveCount(0);
    });
}

test("画像と並べかけの盤は、読み込み直すと閲覧に戻る", async ({ page }) => {
    await openSample(page, [1280, 800], "&ply=6");
    await openEntry(page, "駒を並べる");
    await expect(page).toHaveURL(/view=place/);
    await page.reload();
    await expect(candidates(page).first()).toBeVisible();
    await expect(panelTitle(page, "駒を並べる")).toHaveCount(0);

    const buffer = await board(page).screenshot();
    const chooser = page.waitForEvent("filechooser");
    await openEntry(page, "画像から探す");
    await (await chooser).setFiles({ name: "board.png", mimeType: "image/png", buffer });
    await expect(page).toHaveURL(/view=image/);
    await page.reload();
    await expect(candidates(page).first()).toBeVisible();
    await expect(panelTitle(page, "画像から探す")).toHaveCount(0);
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

test("評価値の線は、触れた後には枠を出さず、キーで来たときに出す", async ({ page }) => {
    await openSample(page, [1280, 800]);
    const graph = page.getByRole("slider");
    const frame = () =>
        graph.evaluate((e) => getComputedStyle(e.parentElement as Element).outlineStyle);
    await graph.click({ position: { x: 200, y: 40 } });
    await expect(graph).toBeFocused();
    expect(await frame()).toBe("none");
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    await expect(graph).toBeFocused();
    expect(await frame()).not.toBe("none");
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

test("検討で足した手を選んで A を押しても、取り消さない", async ({ page }) => {
    await withoutPickers(page);
    await openSample(page, [1280, 800]);
    const sfen = "lnsgk2nl/1r4gs1/p1pppp1pp/6p2/1p5P1/2P6/PPSPPPP1P/7R1/LN1GKGSNL b Bb 13";
    await importRows(page, sfen, ["9i9h none 500 20 1"]);
    await page.getByRole("button", { name: /^検討/ }).last().click();
    await expect(page.getByRole("button", { name: "9八香 取り消す" })).toBeVisible();
    await page.keyboard.press("a");
    await page.keyboard.press("Escape");
    await expect(panelTitle(page, "検討")).toBeHidden();
    await expect(candidates(page).first()).toContainText("9八香");
    await expect(page.getByRole("button", { name: "足した手 1", exact: true })).toBeVisible();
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

/** 候補手を押してから、次の局面の候補手が押せるようになるまでの ms。 */
const timeToReplace = (row: Locator) =>
    row.evaluate(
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
    );

function record(type: string, times: number[]) {
    const sorted = times.toSorted((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    test.info().annotations.push({
        type,
        description: `中央値 ${median.toFixed(1)} ms、最大 ${sorted.at(-1)?.toFixed(1)} ms、${sorted.length} 回`,
    });
    expect(times.length).toBeGreaterThan(5);
}

test("候補手を押してから欄が替わるまでの時間を測る", async ({ page }) => {
    await openSample(page, [1280, 800], "&ply=0");
    const times: number[] = [];
    for (let i = 0; i < 16; i++) {
        const row = candidates(page).nth(i % 3);
        if (!(await row.isVisible())) break;
        times.push(await timeToReplace(row));
    }
    record("候補手の欄が替わるまで", times);
});

test("候補手が 424 件ある局面へ進む時間を測る", async ({ page }) => {
    // 後手が駒を全部持ち、どこにでも打てる局面。
    const squares = Array.from("987654321").flatMap((file) =>
        Array.from("abcdefghi", (rank) => `${file}${rank}`),
    );
    const drops = Array.from("RBGSL")
        .flatMap((piece) =>
            squares
                .filter((square) => square !== "5a" && square !== "5i")
                .filter((square) => piece !== "L" || !square.endsWith("i"))
                .map((square) => `${piece}*${square}`),
        )
        .concat(squares.filter((square) => /[b-g]$/.test(square)).map((square) => `N*${square}`))
        .slice(0, 424);
    const hand = "2r2b4g4s4n4l18p";
    const text = bookText([
        [`4k4/9/9/9/9/9/9/4K4/9 b ${hand} 1`, ["5h5i none -900 1 1"]],
        [`4k4/9/9/9/9/9/9/9/4K4 w ${hand} 2`, drops.map((usi, i) => `${usi} none ${900 - i} 1 1`)],
    ]);
    await withoutPickers(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/book");
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "定跡ファイルを選ぶ" }).click();
    await (await chooser).setFiles(upload("候補手が多い.db", text));
    const only = candidates(page).filter({ hasText: "5九玉" });
    const times: number[] = [];
    for (let i = 0; i < 8; i++) {
        await expect(only).toBeVisible();
        times.push(await timeToReplace(only));
        await expect(page.getByRole("heading", { name: "☖2手目" })).toBeVisible();
        await page.keyboard.press("ArrowLeft");
    }
    record("候補手 424 件の欄に替わるまで", times);
});

test("書き出した定跡を開いても、元のファイルと元の定跡の足した手は変わらず、後から足した手を引き継ぐ", async ({
    page,
}) => {
    const text = bookText([
        [`${START} 1`, ["7g7f none 30 10 1", "2g2f none 20 10 1"]],
        [
            "lnsgkgsnl/1r5b1/ppppppppp/9/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL w - 2",
            ["3c3d none -30 9 1"],
        ],
    ]);
    // 選ぶ画面は自動では押せないので、ブラウザの中のファイルを渡す。
    await page.addInitScript((text) => {
        const handleOf = async (name: string) =>
            (await navigator.storage.getDirectory()).getFileHandle(name, { create: true });
        Object.assign(window, {
            async showOpenFilePicker() {
                const handle = await handleOf("自作.db");
                if ((await handle.getFile()).size === 0) {
                    const output = await handle.createWritable();
                    await output.write(text);
                    await output.close();
                }
                return [handle];
            },
            showSaveFilePicker: ({ suggestedName }: { suggestedName: string }) =>
                handleOf(suggestedName),
        });
    }, text);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/book");
    await page.getByRole("button", { name: "定跡ファイルを選ぶ" }).click();
    await expect(candidates(page).first()).toContainText("7六歩");

    await importMoves(page, ["9i9h", 500]);
    await exportBook(page);
    await importMoves(page, ["1i1h", 400]);
    await openMenuItem(page, "新しい定跡を保存する");
    await page.getByRole("button", { name: "ファイルに保存", exact: true }).click();
    await page.getByRole("button", { name: "この定跡を開く" }).click();
    await expect(page.getByRole("heading", { name: "自作-merged.db" })).toBeVisible();
    // 書き出しに入れた手は定跡の手になり、後から足した手だけが足した手として残る。
    await expect(candidates(page).nth(0)).toContainText("9八香");
    await expect(candidates(page).nth(1)).toContainText("1八香");
    await expect(page.getByRole("button", { name: "足した手 1", exact: true })).toBeVisible();

    await openMenuItem(page, "別の定跡を開く");
    await page.getByRole("button", { name: /^自作\.db .*局面/ }).click();
    await expect(page.getByRole("heading", { name: "自作.db" })).toBeVisible();
    await expect(page.getByRole("button", { name: "足した手 2", exact: true })).toBeVisible();
    const original = await page.evaluate(async () => {
        const root = await navigator.storage.getDirectory();
        return (await (await root.getFileHandle("自作.db")).getFile()).text();
    });
    expect(original).toBe(text);
});

for (const size of [
    [390, 664],
    [412, 430],
] as const) {
    test(`${size.join("×")} で、押すまで残る知らせが、どの欄も隠したままにしない`, async ({
        page,
    }) => {
        await openSample(page, size);
        await refuseAdditions(page);
        await importMoves(page, ["9i9h", 500]);
        const closePanel = () => page.getByRole("button", { name: "閉じる" }).first().click();
        await closePanel();
        const notice = page.getByRole("status").filter({ hasText: "足した手の変更を残せなかった" });
        const enter = {
            候補手: async () => undefined,
            検討: () => page.getByRole("button", { name: /^検討/ }).last().click(),
            似た局面: () => openEntry(page, "似た局面"),
            駒を並べる: () => openEntry(page, "駒を並べる"),
            書き出す: () => openMenuItem(page, "書き出す"),
            ここから切り出す: () => openMenuItem(page, "ここから切り出す"),
        };
        for (const [name, open] of Object.entries(enter)) {
            await open();
            if (name !== "候補手") await expect(panelTitle(page, name)).toBeVisible();
            await expect(notice).toBeVisible();
            // 低い窓では、ページを下端まで送れば、欄の全部が見える。
            await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
            const { y } = await boxOf(notice);
            const hidden = await page
                .locator("[data-book-board], main section, main [data-kifu-scroll]")
                .evaluateAll(
                    (elements, top) =>
                        elements
                            .map((element) => element.getBoundingClientRect())
                            .filter(({ bottom, height }) => height > 0 && bottom > top + 1).length,
                    y - (await scrolled(page)),
                );
            expect(hidden, name).toBe(0);
            if (name !== "候補手") {
                await page.locator("main").getByRole("button", { name: "閉じる" }).last().click();
            }
        }
    });
}

test("足した手を残せていない定跡から戻るときは、離れるかを 1 度だけ尋ねる", async ({ page }) => {
    await openSample(page, [1280, 800]);
    await page.evaluate(
        (text) => {
            const data = new DataTransfer();
            data.items.add(new File([text], "自作.db"));
            document.body.dispatchEvent(
                new DragEvent("drop", { dataTransfer: data, bubbles: true, cancelable: true }),
            );
        },
        bookText([[`${START} 1`, ["7g7f none 30 10 1"]]]),
    );
    await expect(page).not.toHaveURL(/book=sample/);
    await expect(page.getByRole("heading", { name: "自作.db" })).toBeVisible();
    const opened = page.url();
    await refuseAdditions(page);
    await importMoves(page, ["9i9h", 500]);
    while (page.url() !== opened) await page.goBack();
    const question = page.getByRole("alertdialog");
    await page.evaluate(() => window.history.back());
    await question.getByRole("button", { name: "離れる" }).click();
    await expect(candidates(page).first()).toBeVisible({ timeout: 20_000 });
    await expect(page).toHaveURL(/book=sample/);
    await expect(question).toHaveCount(0);
});

test("保存していない新しい定跡があるときだけ、離れる前に 1 度尋ねる", async ({ page }) => {
    await withoutPickers(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/book");
    await page.getByRole("button", { name: "矢倉", exact: true }).click();
    await expect(candidates(page).first()).toBeVisible({ timeout: 20_000 });
    await importMoves(page, ["9i9h", 500]);
    await exportBook(page);
    const question = page.getByRole("alertdialog");
    const stay = question.getByRole("button", { name: "とどまる" });

    await openMenuItem(page, "別の定跡を開く");
    await stay.click();
    await expect(question).toHaveCount(0);
    await expect(page.getByText("1位の値が変わった局面")).toBeVisible();

    while (new URL(page.url()).searchParams.has("view")) {
        const url = page.url();
        await page.goBack();
        await expect(page).not.toHaveURL(url);
    }
    await expect(question).toHaveCount(0);
    await page.evaluate(() => window.history.back());
    await stay.click();
    await expect(board(page)).toBeVisible();

    const closing = page.waitForEvent("dialog");
    await page.close({ runBeforeUnload: true });
    const dialog = await closing;
    expect(dialog.type()).toBe("beforeunload");
    await dialog.dismiss();

    await openMenuItem(page, "別の定跡を開く");
    await question.getByRole("button", { name: "離れる" }).click();
    await expect(page.getByRole("button", { name: "定跡ファイルを選ぶ" })).toBeVisible();
    await expect(question).toHaveCount(0);
});

test("ブラウザに残した定跡を、一覧からファイルに取り出せる", async ({ page }) => {
    await withoutPickers(page);
    await openSample(page, [390, 664]);
    await importMoves(page, ["9i9h", 500]);
    await exportBook(page);
    await page.getByRole("button", { name: "ブラウザに残す", exact: true }).click();
    await expect(page.getByRole("button", { name: "この定跡を開く" })).toBeVisible();
    const contentOf = async (button: Locator) => {
        const download = page.waitForEvent("download");
        await button.click();
        const chunks: Buffer[] = [];
        for await (const chunk of await (await download).createReadStream()) chunks.push(chunk);
        return Buffer.concat(chunks);
    };
    const save = page.getByRole("button", { name: "ファイルに保存", exact: true });
    const exported = await contentOf(save);

    await openMenuItem(page, "別の定跡を開く");
    await page.getByRole("button", { name: "sample-merged.ybb の操作" }).click();
    const kept = await contentOf(save);
    expect(kept.equals(exported)).toBe(true);
});

test("数えている間に押して盤を進めても、押した局面から切り出して開き、評価値は元と同じ", async ({
    page,
}) => {
    await openSample(page, [390, 664], "&ply=12");
    // 続く手数は、評価値より後から届く。
    await expect(candidates(page).first()).toContainText(/\d手$/);
    const best = (await candidates(page).first().textContent()) ?? "";
    await openMenuItem(page, "ここから切り出す");
    await page.getByRole("button", { name: "差10以内" }).first().click();
    await page.getByRole("button", { name: "切り出して開く" }).click();
    await page.keyboard.press("ArrowLeft");
    await expect(page).not.toHaveURL(/book=sample/);
    await expect(page).toHaveURL(/ply=12/);
    await expect(candidates(page).first()).toHaveText(best);
});

test("定跡でないファイルは、理由と次の手を出し、選び直すと開く", async ({ page }) => {
    await withoutPickers(page);
    await page.goto("/book");
    const choose = async (name: string, file: ReturnType<typeof upload>) => {
        const chooser = page.waitForEvent("filechooser");
        await page.getByRole("button", { name }).click();
        await (await chooser).setFiles(file);
    };
    await choose("定跡ファイルを選ぶ", upload("メモ.txt", "定跡ではない"));
    await expect(page.getByRole("alert")).toContainText("定跡ファイルとして読めない");
    await choose(
        "別のファイルを選ぶ",
        upload("自作.db", bookText([[`${START} 1`, ["7g7f none 30 10 1"]]])),
    );
    await expect(candidates(page).first()).toContainText("7六歩");
});

test("研究ノートの変化の途中から定跡へ移り、見て回った後でも 1 回で同じ局面に戻る", async ({
    page,
}) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/studies");
    await page.locator("input[type=file]").setInputFiles({
        name: "変化.kif",
        mimeType: "text/plain",
        buffer: Buffer.from(
            [
                "手合割：平手",
                "手数----指手---------消費時間--",
                "1 ７六歩(77)",
                "2 ８四歩(83)",
                "3 ６八銀(79)",
                "4 ３四歩(33)",
                "5 ７七銀(68)",
                "6 ６二銀(71)",
                "",
                "変化：5手",
                "5 ６六歩(67)",
                "6 ６二銀(71)",
                "",
            ].join("\n"),
        ),
    });
    const moves = page.getByRole("region", { name: "棋譜と変化" });
    await moves.getByRole("button", { name: /^変化 ☗6六歩.*手$/ }).click();
    const branch = moves.getByRole("button", { name: /^5 .*6六歩/ });
    await expect(branch).toHaveAttribute("aria-current", "true");
    const study = page.url();

    await page.getByRole("button", { name: "定跡で見る", exact: true }).click();
    await expect(board(page)).toBeVisible({ timeout: 20_000 });
    await expect(currentMove(page)).toContainText("6六歩");
    const { pathname, searchParams } = new URL(page.url());
    expect(pathname).toBe("/book");
    expect([...searchParams.keys()].sort()).toEqual(["book", "ply"]);
    // 変化の続きも渡っている。
    await next(page).click();
    await expect(currentMove(page)).toContainText("6二銀");

    for (const ply of [7, 8]) {
        await candidates(page).nth(1).click();
        await expect(page).toHaveURL(new RegExp(`ply=${ply}`));
    }
    await page.getByRole("button", { name: "研究ノートへ" }).click();
    await expect(page).toHaveURL(study);
    await expect(branch).toHaveAttribute("aria-current", "true");
});
