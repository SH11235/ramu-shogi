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

// 検討を押したときに、配布の AI をダウンロードするかの確認が、環境によって出たり出なかったりしないようにする。
test.beforeEach(({ page }) => page.route("**/nnue/manifest.json", (route) => route.abort()));

const board = (page: Page) => page.locator("[data-book-board]");
const next = (page: Page) => page.getByRole("button", { name: "1 手進む（→）", exact: true });
/** 次の手の表の行。ツリーの、いままでの手の列の「ほか n」は入れない。 */
const candidates = (page: Page) => page.locator("[data-kifu-scroll] [data-book-candidate]");
/** 棋譜の欄の、いまの手。欄は、狭い窓では開くまで出ない。 */
const currentMove = (page: Page) => page.locator('main button[aria-current="step"]');
/** いまの手数と手の読み上げ。手送りの手数は、手の名前を持たない。 */
const position = (page: Page, ply: number) =>
    page
        .locator("main")
        .getByRole("status")
        .filter({ hasText: new RegExp(`^${ply}手目 \\S+$`) });
const at = (page: Page, ply: number) => expect(position(page, ply)).toBeAttached();
/** 似た局面の札。 */
const similarCards = (page: Page) => page.locator("main button").filter({ hasText: /か所違い/ });
/** 似た局面の札から開いた所。欄の見出しと違い、画面の題になる。 */
const similarTitle = (page: Page) =>
    page.getByRole("heading", { name: /^似た局面( 付属の定跡)?$/, level: 1 });
/** 棋譜から分かれた所へ戻るボタン。いまの手数と違えば、戻り先の手数が付く。 */
const backToKifu = (page: Page) => page.getByRole("button", { name: /^棋譜(の.+)?へ(戻る)?$/ });
/** 棋譜の、定跡に無い初めの手。押すと、その手を選ぶ局面へ移る。 */
const leaveAt = (page: Page, ply: number) =>
    page.getByText(new RegExp(`^${ply}手目 \\S+ からは定跡にありません$`));

async function openSample(page: Page, [width, height]: readonly [number, number], query = "") {
    await page.setViewportSize({ width, height });
    await page.goto(`/book?book=sample&opening=kakugawari${query}`);
    await expect(board(page)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("heading", { name: /^(次の)?\d+手目/ })).toBeVisible();
}

/** ページの中での位置。低い窓では、下にあるものを押すとページが送られる。 */
const boxOf = (locator: Locator) =>
    locator.evaluate((element) => {
        const { x, y, width, height } = element.getBoundingClientRect();
        return { x, y: y + window.scrollY, width, height };
    });
const scrolled = (page: Page) => page.evaluate(() => window.scrollY);

async function pick(page: Page, menu: Locator, name: string) {
    await menu.click();
    const list = page.getByRole("dialog");
    await list.getByRole("button", { name, exact: true }).click();
    // 閉じきる前に次を開くと、前の分が閉じる知らせで一緒に閉じる。
    await expect(list).toHaveCount(0);
}
// 保存していない新しい定跡がある間は、名前の後に続きが付く。
const openMenuItem = (page: Page, name: string) =>
    pick(page, page.getByRole("button", { name: /^定跡のメニュー( |$)/ }), name);
/** 題を押すと、別の戦型を選ぶか、定跡の一覧へ戻れる。 */
const openAnotherBook = (page: Page) =>
    pick(page, page.getByRole("heading", { level: 1 }).getByRole("button"), "定跡の一覧へ");

/** 「局面を探す」から、局面を渡す入口を開く。 */
async function openEntry(page: Page, name: string) {
    await page.getByRole("button", { name: "局面を探す", exact: true }).click();
    const entry = page.getByRole("dialog").getByRole("button", { name: new RegExp(`^${name}`) });
    await entry.click();
    await expect(entry).toHaveCount(0);
}

/** 最後まで付属の定跡にある 8 手。 */
const SHORT_KIFU = "startpos moves 2g2f 8c8d 7g7f 8d8e 8h7g 3c3d 7i8h 2b7g+";
/** その最後の局面で、動いた駒。 */
const SHORT_KIFU_END = [
    ["7g", "後手の角成"],
    ["8h", "先手の銀"],
    ["8e", "後手の歩"],
    ["2f", "先手の歩"],
] as const;
/** 14 手目までが付属の定跡にあり、その先の無い矢倉。 */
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
    await expect(page.getByText("最後まで定跡にある手です")).toBeVisible();
    await at(page, 8);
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

/** 足した手の欄の見出し。定跡にある手を足すと、値を替えた手として数える。 */
const addedTitle = (page: Page) =>
    page.getByRole("heading", { name: /^(足した手|替えた値)( \d+)?$/ });

/** 足した手と書き出しの欄を開く。もう開いていれば何もしない。 */
async function openAdded(page: Page) {
    const panel = addedTitle(page);
    if (!(await panel.isVisible())) await openMenuItem(page, "足した手と書き出し");
    await expect(panel).toBeVisible();
}

/** 足した手の欄を開き、`sfen` の局面の手を `.db` から読み込む。 */
async function importRows(page: Page, sfen: string, rows: string[]) {
    await openAdded(page);
    const chooser = page.waitForEvent("filechooser");
    // 1 手も足していなければ、読み込むボタンが欄の中に出ている。
    const load = page.getByRole("button", { name: "足した手を読み込む" });
    if (!(await load.isVisible())) {
        await page.getByRole("button", { name: "その他", exact: true }).click();
    }
    await load.click();
    await (await chooser).setFiles(upload("足した手.db", bookText([[sfen, rows]])));
    await expect(page.getByText(`${rows.length}手を読み込みました`)).toBeVisible();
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
    await openAdded(page);
    await page.getByRole("button", { name: "新しい定跡を書き出す" }).click();
    await expect(page.getByRole("button", { name: "保存する", exact: true })).toBeVisible({
        timeout: 20_000,
    });
}

const NO_EVALUATOR = "AI を取得できませんでした";
/** 使える AI が無いので、次の手の見出しの下に、そう出る。 */
async function startAnalysis(page: Page) {
    await page.getByRole("button", { name: /^検討/ }).last().click();
    await expect(page.getByText(NO_EVALUATOR)).toBeVisible();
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
        await startAnalysis(page);
        await same("検討");
        await page.keyboard.press("Escape");
        await expect(page.getByText(NO_EVALUATOR)).toBeHidden();
        await same("検討から戻った後");
        // 入口のシートが重なる前に撮る。暗く写ると、盤として読めない。
        const buffer = await board(page).screenshot();
        const chooser = page.waitForEvent("filechooser");
        await openEntry(page, "画像から");
        await (await chooser).setFiles({ name: "board.png", mimeType: "image/png", buffer });
        await expect(page.getByRole("heading", { name: "画像から" })).toBeVisible();
        // 幅のある画面では、盤の場所に元の画像が入り、読み取った盤は欄の中に出る。
        const image = page.getByAltText("元の画像");
        await expect(board(page)).toHaveCount(1);
        if ((await image.count()) === 0) await same("画像");
        else expect((await boxOf(image)).y).toBeGreaterThanOrEqual(start.y);
        await page.keyboard.press("Escape");
        await expect(page.getByRole("heading", { name: "画像から" })).toBeHidden();
        await same("画像から戻った後");
        await openEntry(page, "駒を並べる");
        await expect(page.getByRole("heading", { name: "駒を並べる" })).toBeVisible();
        await same("駒を並べる");
        await page.keyboard.press("Escape");
        await openEntry(page, "似た局面");
        await expect(page.getByRole("heading", { name: "似た局面" })).toBeVisible();
        await same("似た局面");
        await similarCards(page).first().click();
        const opened = similarTitle(page);
        await expect(opened).toBeVisible();
        await same("似た局面の札");
        await page.goBack();
        await expect(opened).toBeHidden();
        await same("似た局面から戻った後");
        for (const [item, panel] of [
            ["足した手と書き出し", "足した手"],
            ["ここから先を切り出す", "ここから先を切り出す"],
        ]) {
            await openMenuItem(page, item);
            await expect(panelTitle(page, panel)).toBeVisible();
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
        await page.getByRole("button", { name: /^矢倉/ }).click();
        await expect(board(page)).toBeVisible({ timeout: 20_000 });
        await expect(candidates(page).first()).toBeVisible();
        const start = await boxOf(board(page));
        const same = async (state: string) =>
            expect(await boxOf(board(page)), state).toEqual(start);
        await page.keyboard.press("Home");
        await at(page, 0);
        // 矢倉と違う 1 位の手をたどるので、初めの手で手順から分かれる。
        for (let ply = 1; ply <= 10; ply++) {
            await candidates(page).first().click();
            await at(page, ply);
            await same(`候補手を ${ply} 手進めた`);
        }
        const toOpening = page.getByRole("button", { name: /^(矢倉の)?開始局面へ(戻る)?$/ });
        await toOpening.click();
        await at(page, 0);
        await expect(toOpening).toBeHidden();
        await same("矢倉へ戻った");
        await page.goBack();
        await at(page, 10);
        await expect(toOpening).toBeVisible();
        await same("矢倉へ戻る前へ戻った");

        await paste(page, YAGURA_KIFU);
        const told = leaveAt(page, 15);
        await expect(told).toBeVisible();
        await at(page, 14);
        await same("棋譜を貼った");

        await page.keyboard.press("ArrowRight");
        await at(page, 15);
        await expect(told).toBeVisible();
        await same("定跡に無い局面");
        // 薦める手が無い局面では、棋譜の次の手だけを引くと、薦めているように見える。
        const arrows = page.locator("[data-arrow]");
        await expect(arrows).toHaveCount(0);
        const cards = similarCards(page);
        await expect(cards.nth(1)).toBeVisible();
        await same("似た局面が届いた");
        await cards.nth(1).click();
        const opened = similarTitle(page);
        await expect(opened).toBeVisible();
        await expect(arrows).toHaveCount(1);
        await same("似た局面へ移った");
        const toKifu = backToKifu(page);
        await toKifu.click();
        await expect(opened).toBeHidden();
        await at(page, 15);
        await same("棋譜の局面へ戻った");

        await told.click();
        await at(page, 14);
        await same("定跡に無い手を選ぶ局面へ戻った");
        await page.keyboard.press("Shift+ArrowLeft");
        await at(page, 4);
        const played = candidates(page).filter({ hasText: "棋譜の手" });
        await expect(played).toBeVisible();
        await candidates(page).filter({ hasNotText: "棋譜の手" }).first().click();
        await at(page, 5);
        const name = (await position(page, 5).textContent()) ?? "";
        await expect(toKifu).toBeVisible();
        await same("棋譜から分岐した");
        await toKifu.click();
        await at(page, 4);
        await expect(toKifu).toBeHidden();
        await same("棋譜へ戻った");

        await page.goBack();
        await expect(position(page, 5)).toHaveText(name);
        await expect(toKifu).toBeVisible();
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
    [[590, 746], 4],
    [[768, 950], 4],
    [[1180, 820], 12],
    [[1280, 800], 12],
    [[1920, 950], 12],
] as const) {
    test(`${size.join("×")} で候補手 ${rows} 行が送らずに見える`, async ({ page }) => {
        await openSample(page, size);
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
    [1920, 1080],
    [1280, 800],
] as const) {
    test(`${size.join("×")} の定跡に無い局面で、似た局面の札が切れずに見える`, async ({ page }) => {
        await openSample(page, size);
        await paste(page, YAGURA_KIFU);
        await at(page, 14);
        await page.keyboard.press("End");
        await expect(similarCards(page).nth(1)).toBeInViewport({ ratio: 1 });
        await expect(similarCards(page).last()).toBeInViewport({ ratio: 1 });
    });
}

test("820×1180 の定跡に無い局面で、似た局面の 1 枚目が切れずに見え、送ると 2 枚目も見える", async ({
    page,
}) => {
    await openSample(page, [820, 1180]);
    await paste(page, YAGURA_KIFU);
    await at(page, 14);
    await page.keyboard.press("End");
    await expect(similarCards(page)).toHaveCount(2);
    await expect(similarCards(page).first()).toBeInViewport({ ratio: 1 });
    await similarCards(page).last().hover();
    await page.mouse.wheel(0, 400);
    await expect(similarCards(page).last()).toBeInViewport({ ratio: 1 });
});

test("390×664 の定跡に無い局面で、戻る道と、似た局面の違いが送らずに見える", async ({ page }) => {
    await openSample(page, [390, 664]);
    await paste(page, YAGURA_KIFU);
    await at(page, 14);
    await page.keyboard.press("End");
    await expect(similarCards(page)).toHaveCount(3);
    await expect(leaveAt(page, 15)).toBeInViewport({ ratio: 1 });
    await expect(
        similarCards(page)
            .first()
            .getByText(/か所違い/),
    ).toBeInViewport({ ratio: 1 });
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

for (const size of [
    [390, 664],
    [1280, 800],
] as const) {
    test(`${size.join("×")} で「ほか」を開いた候補手を、ホイールで先まで送れる`, async ({
        page,
    }) => {
        await openSample(page, size);
        await candidates(page).filter({ hasText: /^ほか/ }).click();
        const first = candidates(page).first();
        await first.hover();
        await page.mouse.wheel(0, 400);
        await expect(first).not.toBeInViewport();
        // 畳むのは、一覧の終わりから。
        const fold = candidates(page).filter({ hasText: /たたむ$/ });
        await expect(fold).not.toBeInViewport();
        await page.mouse.wheel(0, 4000);
        await expect(fold).toBeInViewport({ ratio: 1 });
        await expect(board(page)).toBeInViewport({ ratio: 1 });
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
        await expect(page.getByRole("button", { name: "最後の局面へ" })).toBeEnabled();
        const small = await page
            .locator("main button:visible, main a:visible")
            .evaluateAll((buttons) =>
                buttons
                    // 盤の升は、窓に合わせて決まる大きさ。駒は升の中にある。棋譜の行は、間を空けずに詰める。
                    .filter((button) => !button.closest("[data-book-board], [data-book-line]"))
                    .map((button) => {
                        const { width, height } = button.getBoundingClientRect();
                        return { name: button.textContent, width, height };
                    })
                    .filter(({ width, height }) => width < 39.5 || height < 39.5),
            );
        expect(small, size.join("×")).toEqual([]);
    }
});

test("棋譜の「別の手」を一覧から選び、戻るで選ぶ前に、表題の横のボタンで元の手順に戻る", async ({
    page,
}) => {
    await openSample(page, [1280, 800], "&ply=9");
    const rows = page.locator("[data-book-line]");
    await rows.filter({ hasText: /^8☖/ }).hover();
    const others = page.getByRole("dialog", { name: "8手目 ☖7七角成 の代わり" });
    const button = page.getByRole("button", { name: /^8手目 別の手/ });
    await button.click();
    await expect(others.locator("[aria-current]")).toContainText("7七角成");
    // 開いて閉じるだけでは、見ていた局面を離れない。
    await page.keyboard.press("Escape");
    await expect(others).toHaveCount(0);
    await expect(page).toHaveURL(/ply=9/);

    await button.click();
    await others.locator("button:not([aria-current])").first().click();
    await expect(page).toHaveURL(/ply=8/);
    const name = (await currentMove(page).textContent()) ?? "";
    expect(name).not.toContain("7七角成");

    await page.goBack();
    await expect(page).toHaveURL(/ply=9/);
    await expect(rows.filter({ hasText: /^8☖7七角成/ })).toBeVisible();
    await page.goForward();
    await expect(currentMove(page)).toHaveText(name);

    // 一覧を開いている間の「戻る」は、一覧だけを閉じる。
    await button.click();
    await page.goBack();
    await expect(others).toHaveCount(0);
    await expect(page).toHaveURL(/ply=8/);
    await expect(currentMove(page)).toHaveText(name);

    await page.getByRole("button", { name: /^\d+手目へ戻る$/ }).click();
    await expect(page).toHaveURL(/ply=[79]/);
    await expect(rows.filter({ hasText: /^8☖7七角成/ })).toBeVisible();
});

test("別の手を試して戻ると、その先も元の手順に戻る", async ({ page }) => {
    await openSample(page, [1280, 800]);
    // 13 手目から先は、1 位の手で延ばした分。
    const played = page.locator("[data-book-line]");
    await expect.poll(() => played.count()).toBeGreaterThan(12);
    const before = await played.allTextContents();
    await candidates(page).nth(1).click();
    await expect(page).toHaveURL(/ply=13/);
    await expect(played).not.toHaveText(before);
    await page.goBack();
    await expect(page).toHaveURL(/ply=12/);
    await expect(played).toHaveText(before);
});

/** ツリーの、いままでの手の列。 */
const past = (page: Page) => page.getByRole("region", { name: "いままでの手" });
const pastMove = (page: Page, name: string) =>
    past(page).locator(`[data-tree-move][aria-label^="${name}"]`);
const rowOf = (page: Page, usi: string) => page.locator(`[data-book-row="${usi}"]`);
const reply = (row: Locator, name: string) => row.getByRole("button", { name, exact: true });

async function openTree(page: Page, size: readonly [number, number]) {
    await openSample(page, size);
    await page.getByRole("button", { name: "ツリー", exact: true }).click();
    await expect(pastMove(page, "12手目 ☖3二金")).toHaveAttribute("aria-current", "step");
}

for (const size of [
    [1280, 800],
    [820, 1180],
    [390, 664],
] as const) {
    test(`${size.join("×")} のツリーで手を押しても、盤と次の候補の列は動かず、別の手には 1 回で替わる`, async ({
        page,
    }) => {
        await openTree(page, size);
        const before = await boxOf(board(page));
        const first = await boxOf(candidates(page).first());
        await candidates(page).nth(2).click();
        await expect(page).toHaveURL(/ply=13/);
        const now = pastMove(page, "13手目 ☗4八銀");
        await expect(now).toHaveAttribute("aria-current", "step");
        await expect(now).toBeInViewport({ ratio: 1 });
        await expect.poll(async () => (await boxOf(candidates(page).first())).y).toBe(first.y);
        await expect.poll(async () => (await boxOf(candidates(page).first())).x).toBe(first.x);

        await pastMove(page, "13手目 ☗1六歩").click();
        await expect(pastMove(page, "13手目 ☗1六歩")).toHaveAttribute("aria-current", "step");
        await expect(page).toHaveURL(/ply=13/);
        expect(await boxOf(board(page))).toEqual(before);

        await page.keyboard.press("ArrowLeft");
        await expect(page).toHaveURL(/ply=12/);
        await page.reload();
        await expect(past(page).locator("[aria-current]")).toHaveAttribute(
            "aria-label",
            /^12手目 ☖3二金/,
        );
    });

    test(`${size.join("×")} で最善の続きを並べて開き、終わりの手まで進んで、元の手数へ戻る`, async ({
        page,
    }) => {
        await openTree(page, size);
        const before = await boxOf(board(page));
        const [first, second] = [rowOf(page, "1g1f"), rowOf(page, "6i7h")];
        // 下の行から開くと、上の行が送られて隠れない。
        await reply(second, "7八金 の続き").click();
        await expect(reply(second, "20手目 ☖7二銀")).toBeVisible();
        await expect(second).toContainText("ここから先は ☗1六歩 の続きと同じ");
        await reply(first, "1六歩 の続き").click();
        const last = reply(first, "31手目 ☗7九玉");
        await expect(last).toBeVisible();
        await last.hover();
        await page.mouse.wheel(0, 200);
        await expect(reply(second, "20手目 ☖7二銀")).toBeVisible();
        // 同じ手が続く先も、この行から押して進める。
        await expect(second.getByRole("button", { name: /^21手目/ })).toHaveCount(1);
        await page.mouse.wheel(0, -200);
        await expect(page).toHaveURL(/ply=12/);
        expect(await boxOf(board(page))).toEqual(before);

        await last.click();
        await expect(page).toHaveURL(/ply=31/);
        await expect(page.getByText("定跡は31手目 ☗7九玉 までです")).toBeVisible();
        await page.goBack();
        await expect(page).toHaveURL(/ply=12/);
        await page.goForward();
        await expect(page).toHaveURL(/ply=31/);
        await page.getByRole("button", { name: /^12手目へ(戻る)?$/ }).click();
        await expect(page).toHaveURL(/ply=12/);
        // 開いた続きは、離れて戻っても開いたまま。列の幅が替わるので、表に替えたら畳む。
        await expect(last).toBeVisible();
        await page.getByRole("button", { name: "表", exact: true }).click();
        await expect(candidates(page).first()).toBeVisible();
        await expect(last).toHaveCount(0);
    });
}

for (const size of [
    [1280, 800],
    [390, 664],
] as const) {
    test(`${size.join("×")} で「ほか」を開いても、送って行の続きを開いても、一覧の位置が飛ばない`, async ({
        page,
    }) => {
        await openTree(page, size);
        const list = page.locator("[data-kifu-scroll]", {
            has: page.locator("[data-book-row]"),
        });
        const top = () => list.evaluate((element) => element.scrollTop);
        const more = page.getByRole("button", { name: /^13手目 ほか/ });
        await more.scrollIntoViewIfNeeded();
        const before = await top();
        await more.click();
        await expect(more).toHaveCount(0);
        expect(await top()).toBe(before);
        await list.evaluate((element) => {
            element.scrollTop = 0;
        });
        const first = rowOf(page, "1g1f");
        await reply(first, "1六歩 の続き").click();
        await expect(reply(first, "31手目 ☗7九玉")).toBeVisible();
        await expect(first.getByRole("button", { name: /^1六歩,/ })).toBeInViewport({ ratio: 1 });
        expect(await top()).toBe(0);
    });
}

test("続けて押すと、1 位の手は押した数だけ進み、ほかの手は 1 手だけ進む", async ({ page }) => {
    await openTree(page, [1280, 800]);
    const rows = await Promise.all([0, 2].map((i) => boxOf(candidates(page).nth(i))));
    const press = async (row: (typeof rows)[number], every = 40) => {
        for (let i = 0; i < 4; i++) {
            await page.mouse.click(row.x + 40, row.y + row.height / 2);
            await page.waitForTimeout(every);
        }
    };
    await press(rows[0]);
    await expect(page).toHaveURL(/ply=16/);
    for (const every of [40, 300]) {
        await page.goto("/book?book=sample&opening=kakugawari&ply=12");
        await at(page, 12);
        await press(rows[1], every);
        await expect(page).toHaveURL(/ply=13/);
        await expect(position(page, 13)).toHaveText("13手目 ☗4八銀");
    }
});

test("棋譜を渡して分岐し、棋譜へ戻ると元の手数に戻る", async ({ page }) => {
    await openSample(page, [1280, 800]);
    await pasteKifu(page);
    const back = backToKifu(page);
    await expect(back).toHaveCount(0);

    await page.keyboard.press("ArrowLeft");
    await at(page, 7);
    await page.keyboard.press("2");
    await at(page, 8);
    await expect(next(page)).toBeEnabled();
    await page.keyboard.press("ArrowRight");
    await at(page, 9);
    await back.click();
    await at(page, 7);
    await expect(back).toHaveCount(0);
});

for (const size of [
    // スクロールバーの 15px を除いて、表題の行を持つ 2 つの配置の最小の幅になる窓。
    [1175, 800],
    [783, 950],
    [820, 1180],
    [360, 640],
] as const) {
    test(`${size.join("×")} で帰り道と、保存を待つ定跡が出ても、上の行のボタンが重ならない`, async ({
        page,
    }) => {
        await withoutPickers(page);
        await openSample(page, size);
        await importMoves(page, ["9i9h", 500]);
        await exportBook(page);
        await page.keyboard.press("Escape");
        await expect(addedTitle(page)).toBeHidden();
        await pasteKifu(page);
        await page.keyboard.press("ArrowLeft");
        await at(page, 7);
        await page.keyboard.press("2");
        const back = backToKifu(page);
        await expect(back).toBeVisible();
        if (size[0] >= 783) {
            const save = page.getByRole("button", { name: "新しい定跡を保存する", exact: true });
            await expect(save).toBeVisible();
        }
        const row = await boxOf(back);
        const boxes = await page.getByRole("button").evaluateAll((buttons) =>
            buttons
                // 棋譜の欄の、送って隠れた行も、同じ高さに来ることがある。
                .filter((button) => !button.closest("main"))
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

test("見本の URL は、別のタブでも同じ手順の同じ局面を開き、分かれた所へ戻れる", async ({
    page,
    browser,
}) => {
    await openSample(page, [1280, 800], "&ply=6");
    await page.keyboard.press("2");
    await expect(page).toHaveURL(/ply=7/);
    await expect(page).toHaveTitle("角換わり 7手目 | 定跡 | ラム将棋");
    const move = (await currentMove(page).textContent()) ?? "";
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await openMenuItem(page, "共有リンクをコピー");
    await expect(page.getByText("共有リンクをコピーしました。")).toBeVisible();
    const url = await page.evaluate(() => navigator.clipboard.readText());
    await openMenuItem(page, "ここから先を切り出す");
    await expect(page).toHaveURL(/view=cut/);
    await page.reload();
    await expect(panelTitle(page, "ここから先を切り出す")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(currentMove(page)).toHaveText(move);

    const context = await browser.newContext();
    const other = await context.newPage();
    await other.setViewportSize({ width: 1280, height: 800 });
    await other.goto(url);
    await expect(currentMove(other)).toHaveText(move, { timeout: 20_000 });
    await other.getByRole("button", { name: /^\d+手目へ戻る$/ }).click();
    await at(other, 6);
    await context.close();
});

test("途中が壊れたリンクは、読めた所までを開いて、そう知らせる", async ({ page }) => {
    await openSample(page, [390, 664], "&moves=2g2f.8c8d.7g7f.こわれた.8h7g&ply=5");
    await at(page, 3);
    await expect(page.getByText("リンクが壊れているので、3手目までを開きました")).toBeVisible();
});

test("読み込んだ棋譜は、URL に局面を書かず、別のタブでも入口からでも、見ていた手数で開き直せる", async ({
    page,
    context,
}) => {
    await openSample(page, [1280, 800]);
    await pasteKifu(page);
    await page.keyboard.press("ArrowLeft");
    await at(page, 7);
    expect([...new URL(page.url()).searchParams.keys()]).toEqual(["book", "given"]);
    const name = (await position(page, 7).textContent()) ?? "";
    await page.reload();
    await expect(position(page, 7)).toHaveText(name);

    const other = await context.newPage();
    await other.goto(page.url());
    await expect(position(other, 7)).toHaveText(name, { timeout: 20_000 });
    // 次を見始めた後は、入口の一覧から開き直す。
    await paste(other, YAGURA_KIFU);
    await at(other, 14);
    await other.goto("/book");
    await other.getByRole("button", { name: /^8手の棋譜.* 7手目/ }).click();
    await expect(position(other, 7)).toHaveText(name);

    // 記録の無いブラウザでは、別の局面を開かずにそう言う。
    await other.goto("/book?book=sample&given=0123456789abcdef");
    await expect(other.getByRole("alert")).toHaveText("このブラウザに残っていない棋譜です");
});

test("コピーした棋譜を Enter だけで開き、外れる手の代わりに、1 手で定跡の局面に着く手を選べる", async ({
    page,
    context,
}) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await openSample(page, [1280, 800]);
    // 19 手目の 5六銀 が定跡になく、6八玉 なら定跡の局面に着く。
    const kifu =
        "startpos moves 2g2f 8c8d 7g7f 8d8e 8h7g 3c3d 6i7h 4a3b 7i6h 2b7g+ 6h7g 3a2b 3i3h 7a6b 4g4f 6c6d 3h4g 6b6c 4g5f 5a4b";
    await page.evaluate((text) => navigator.clipboard.writeText(text), kifu);
    await openEntry(page, "棋譜を貼る");
    await expect(page.getByRole("textbox")).toHaveValue(kifu);
    await page.keyboard.press("Enter");
    await expect(leaveAt(page, 19)).toBeVisible();
    await at(page, 18);

    const back = candidates(page).filter({ hasText: "定跡の局面" });
    await expect(back).toHaveCount(1);
    await expect(back).toContainText("6八玉");
    await back.click();
    await at(page, 19);
    await expect(candidates(page).first()).toBeVisible();
    await page.getByRole("button", { name: "棋譜の18手目へ戻る" }).click();
    await at(page, 18);
});

test("反則のある棋譜は、手前までを開き、その先へは送れない", async ({ page }) => {
    await openSample(page, [390, 664]);
    await paste(page, "startpos moves 2g2f 8c8d 7g7f 8d8e P*8g 3c3d");
    const told = page.getByText("5手目 ☗8七歩 は反則", { exact: true });
    await expect(told).toBeVisible();
    await at(page, 4);
    await expect(next(page)).toBeDisabled();
    await page.getByRole("button", { name: "棋譜", exact: true }).click();
    await expect(told).toHaveCount(1);
    await page.keyboard.press("ArrowRight");
    await at(page, 4);
});

test("棋譜を貼るは、写しが入っていても、開くを押すまで画面を替えない", async ({
    page,
    context,
}) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await openSample(page, [1280, 800]);
    await page.evaluate((text) => navigator.clipboard.writeText(text), SHORT_KIFU);
    await openEntry(page, "棋譜を貼る");
    const dialog = page.getByRole("dialog", { name: "棋譜を貼る" });
    await expect(dialog.getByRole("textbox")).toHaveValue(SHORT_KIFU);
    await at(page, 12);
    await dialog.getByRole("button", { name: "開く", exact: true }).click();
    await expect(page.getByText("最後まで定跡にある手です")).toBeVisible();
    await at(page, 8);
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
        // 見ていた局面の駒から始まる。
        await expect(board(page).locator('[data-square="7g"] img')).toHaveCount(1);
        await page.getByRole("button", { name: "空の盤" }).click();
        await page.getByRole("button", { name: "先手の銀" }).click();
        await board(page).locator('[data-square="7g"]').click();
        const found = page.locator('main [aria-live="polite"]').filter({ hasText: /^[\d,]+$/ });
        const one = await found.textContent();
        await page.getByRole("button", { name: "後手の銀" }).click();
        await board(page).locator('[data-square="2b"]').click();
        // 1 枚目の駒だけで見つけた一覧が、2 枚目で探し直すまで残る。
        await expect(found).not.toHaveText(one ?? "");
        const cards = page.getByRole("button", { name: /^\d+手目 .*持ち駒/ });
        const list = page.getByRole("button", { name: /^見つかった局面/ });
        if (await list.isVisible()) await list.click();
        await expect(cards.first()).toBeVisible();
        const third = cards.nth(2);
        const ply = Number(/^(\d+)手目 [☗☖]/.exec((await third.textContent()) ?? "")?.[1]);
        await third.click();
        await at(page, ply);

        await page.getByRole("button", { name: "見つかった局面へ戻る", exact: true }).click();
        await expect(panelTitle(page, "見つかった局面")).toBeVisible();
        await expect(cards.nth(2)).toBeInViewport();
        await expect(board(page).locator('[data-square="7g"] img')).toHaveCount(1);
        await expect(board(page).locator('[data-square="7f"] img')).toHaveCount(0);
    });
}

for (const size of [
    [1280, 800],
    [390, 664],
] as const) {
    test(`${size.join("×")} で駒を並べる盤に、写した局面を貼り、動かして、元に戻せる`, async ({
        page,
        context,
    }) => {
        await context.grantPermissions(["clipboard-read", "clipboard-write"]);
        await page.setViewportSize({ width: size[0], height: size[1] });
        await page.goto("/book");
        await page.getByRole("button", { name: "駒を並べる" }).click();
        const pieces = board(page).locator("[data-square] img");
        await expect(panelTitle(page, "駒を並べる")).toBeVisible();
        await expect(pieces).toHaveCount(0);

        const expectKifuEnd = async () => {
            await expect(pieces).toHaveCount(39);
            for (const [square, piece] of SHORT_KIFU_END) {
                await expect(board(page).locator(`[data-square="${square}"] img`)).toHaveAttribute(
                    "alt",
                    piece,
                );
            }
        };
        const put = page.getByRole("button", { name: "局面を貼る" });
        await page.evaluate((text) => navigator.clipboard.writeText(text), SHORT_KIFU);
        await put.click();
        await expectKifuEnd();
        await expect(page.getByRole("textbox")).toHaveCount(0);

        // 盤の部分だけの SFEN を、読めない写しの代わりに書く。
        await page.evaluate(() => navigator.clipboard.writeText("今日の天気"));
        await put.click();
        const field = page.getByRole("textbox", { name: "局面（SFEN・局面図）を貼り付ける" });
        await expect(field).toHaveValue("");
        await field.fill("9/9/9/9/9/9/9/1B5R1/9");
        await page.getByRole("dialog").getByRole("button", { name: "並べる" }).click();
        await expect(pieces).toHaveCount(2);
        await expect(board(page).locator('[data-square="8h"] img')).toHaveAttribute(
            "alt",
            "先手の角",
        );
        await expect(field).toHaveCount(0);

        await page.getByRole("button", { name: "元に戻す" }).click();
        await expectKifuEnd();
        await paste(page, START);
        await expect(pieces).toHaveCount(40);
        await expect(page).toHaveURL(/view=place/);

        // 一覧へ離れても、戻るでも、入口からもう一度でも、並べかけの続きになる。
        const leave = async () => {
            await page.locator("main").getByRole("button", { name: "閉じる" }).last().click();
            await expect(page).toHaveURL(/\/book$/);
        };
        await leave();
        await page.goBack();
        await expect(pieces).toHaveCount(40);
        await leave();
        await page.getByRole("button", { name: "駒を並べる" }).click();
        await expect(pieces).toHaveCount(40);
    });
}

for (const size of [
    [1280, 800],
    [390, 664],
] as const) {
    test(`${size.join("×")} で画像から開いた局面を見た後、戻るボタンでも、別の画面から戻っても、画像の欄に着く`, async ({
        page,
    }) => {
        await openSample(page, size, "&ply=6");
        const buffer = await board(page).screenshot();
        const chooser = page.waitForEvent("filechooser");
        await openEntry(page, "画像から");
        await (await chooser).setFiles({ name: "board.png", mimeType: "image/png", buffer });
        const open = page.locator("main").getByRole("button", { name: "この局面を開く" });
        await expect(open.first()).toBeVisible({ timeout: 20_000 });
        await open.first().click();
        await at(page, 6);
        await next(page).click();
        await at(page, 7);
        await page.getByRole("button", { name: /^画像へ(戻る)?$/ }).click();
        await expect(panelTitle(page, "画像から")).toBeVisible();
        await expect(open.first()).toBeVisible();

        const studies = page.getByRole("link", { name: "研究ノート", exact: true }).first();
        if (!(await studies.isVisible()))
            await page.getByRole("button", { name: "メニュー", exact: true }).click();
        await studies.click();
        await expect(page).toHaveURL(/\/studies/);
        await page.goBack();
        await expect(panelTitle(page, "画像から")).toBeVisible({ timeout: 20_000 });
        await expect(open.first()).toBeVisible();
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
    await openEntry(page, "画像から");
    await (await chooser).setFiles({ name: "board.png", mimeType: "image/png", buffer });
    await expect(page).toHaveURL(/view=image/);
    await page.reload();
    await expect(candidates(page).first()).toBeVisible();
    await expect(panelTitle(page, "画像から")).toHaveCount(0);
});

test("入口から駒を並べる欄を開いて閉じただけなら、「続きから」は前に見ていた所のまま", async ({
    page,
}) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const place = async () => {
        await page.getByRole("button", { name: "駒を並べる", exact: true }).click();
        await expect(panelTitle(page, "駒を並べる")).toBeVisible({ timeout: 20_000 });
    };
    const heading = page.getByRole("heading", { name: "続きから" });
    const opening = page.getByRole("button", { name: /^矢倉/ });
    await page.goto("/book");
    await place();
    await page.goBack();
    await expect(opening).toBeVisible();
    await expect(heading).toBeHidden();

    await opening.click();
    await expect(candidates(page).first()).toBeVisible();
    await page.goBack();
    const card = page.getByRole("button", { name: /^矢倉 10手目/ });
    await expect(card).toBeVisible();
    await place();
    await page.getByRole("button", { name: "閉じる", exact: true }).click();
    await expect(card).toBeVisible();
    await expect(page.getByRole("button", { name: /開始局面/ })).toHaveCount(0);
});

test("スマホで画像を開いて読み込み直し、戻る・進むで移っても、手送りと検討のボタンが残る", async ({
    page,
}) => {
    await openSample(page, [390, 664], "&ply=6");
    const buffer = await board(page).screenshot();
    const chooser = page.waitForEvent("filechooser");
    await openEntry(page, "画像から");
    await (await chooser).setFiles({ name: "board.png", mimeType: "image/png", buffer });
    await expect(page).toHaveURL(/view=image/);
    const usable = async () => {
        await expect(next(page)).toBeVisible();
        await expect(page.getByRole("button", { name: "検討", exact: true })).toBeVisible();
    };
    await page.reload();
    await usable();
    await candidates(page).nth(1).click();
    await at(page, 7);
    await page.goBack();
    await usable();
    await page.goBack();
    await usable();
    await page.goForward();
    await usable();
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
    await expect(page.getByRole("dialog", { name: "キー操作" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("候補手の行と、その続きを開くボタンを、Tab で順に行き来できる", async ({ page }) => {
    await openTree(page, [1280, 800]);
    const focused = () =>
        page.evaluate(() => document.activeElement?.getAttribute("aria-label")?.split(",")[0]);
    const order = ["1六歩", "1六歩 の続き", "7八金", "7八金 の続き", "4八銀"];
    await candidates(page).first().focus();
    for (const [i, name] of order.entries()) {
        if (i > 0) await page.keyboard.press("Tab");
        await expect.poll(focused).toBe(name);
    }
    for (const name of order.slice(0, -1).reverse()) {
        await page.keyboard.press("Shift+Tab");
        await expect.poll(focused).toBe(name);
    }
    // 選んで行が替わったら、新しい先頭の手から続けられる。
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/ply=13/);
    await expect(candidates(page).first()).toBeFocused();
});

test("開いたメニューの外を押すと、閉じるだけで、下にある物は動かない", async ({ page }) => {
    await openSample(page, [390, 664]);
    await at(page, 12);
    // どのメニューも下から上がってきて、候補手を隠す。外に残るのは盤。
    const { x, y, width, height } = await boxOf(page.locator('[data-square="1c"]'));
    for (const name of ["定跡のメニュー", "局面を探す", "角換わり 付属の定跡"]) {
        await page.getByRole("button", { name, exact: true }).click();
        const menu = page.getByRole("dialog");
        await expect(menu).toBeVisible();
        await page.mouse.click(x + width / 2, y + height / 2);
        await expect(menu).toHaveCount(0);
        await at(page, 12);
    }
});

test("盤で駒を動かすと、その手へ進む", async ({ page }) => {
    await openSample(page, [390, 664], "&ply=0");
    await page.locator('[data-square="7g"]').click();
    await page.locator('[data-square="7f"]').click();
    await expect(page).toHaveURL(/ply=1/);
    await expect(position(page, 1)).toHaveText("1手目 ☗7六歩");
});

test("盤を触った後も、矢印キーで手を送れる", async ({ page }) => {
    await openSample(page, [1280, 800], "&ply=0");
    await page.locator('[data-square="7g"]').click();
    await page.locator('[data-square="7f"]').click();
    await expect(page).toHaveURL(/ply=1/);
    await page.keyboard.press("ArrowLeft");
    await expect(page).toHaveURL(/ply=0/);

    await openMenuItem(page, "足した手と書き出し");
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
    await expect(position(page, 7)).toBeAttached();
    await expect(page).toHaveURL(/ply=7/);
});

/** 候補手を押してから、次の局面の候補手が押せるようになるまでの ms。 */
const timeToReplace = (row: Locator) =>
    row.evaluate(
        (button) =>
            new Promise<number>((resolve) => {
                const list = button.closest("ul");
                // 続く手順は後から届くので、行の字でなく手の並びが替わるのを待つ。
                const moves = () =>
                    Array.from(
                        list?.querySelectorAll("[data-book-candidate]") ?? [],
                        (row) => row.getAttribute("aria-label")?.split(",")[0],
                    ).join();
                const before = moves();
                const from = performance.now();
                const check = () => {
                    const stale = getComputedStyle(
                        list?.parentElement ?? document.body,
                    ).pointerEvents;
                    if (moves() !== before && stale !== "none") {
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
    // 最善の手をたどれば、途中で定跡が終わらない。
    for (let i = 0; i < 16; i++) times.push(await timeToReplace(candidates(page).first()));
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
    await page.getByRole("button", { name: "定跡ファイルを開く" }).click();
    await (await chooser).setFiles(upload("候補手が多い.db", text));
    const only = candidates(page).filter({ hasText: "5九玉" });
    const times: number[] = [];
    for (let i = 0; i < 8; i++) {
        await expect(only).toBeVisible();
        times.push(await timeToReplace(only));
        await expect(position(page, 1)).toBeAttached();
        await page.keyboard.press("ArrowLeft");
    }
    record("候補手 424 件の欄に替わるまで", times);
});

test("書き出した定跡を開いても、元のファイルと元の定跡の足した手は変わらず、後から足した手も書き出し直せる", async ({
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
    await page.getByRole("button", { name: "定跡ファイルを開く" }).click();
    await expect(candidates(page).first()).toContainText("7六歩");

    await importMoves(page, ["9i9h", 500]);
    await exportBook(page);
    await importMoves(page, ["1i1h", 400]);
    // 後から足した手の入っていない定跡は、もう保存させない。
    const save = page.getByRole("button", { name: "保存する", exact: true });
    await expect(save).toHaveCount(0);
    await page.getByRole("button", { name: "もう一度書き出す" }).click();
    await save.click();
    await page.getByRole("button", { name: "この定跡を開く" }).click();
    await expect(
        page.getByRole("heading", { name: "足した手入り 自作", exact: true }),
    ).toBeVisible();
    // 書き出しに入れた手は、定跡の手になる。
    await expect(candidates(page).nth(0)).toContainText("9八香");
    await expect(candidates(page).nth(1)).toContainText("1八香");
    await expect(page.getByRole("button", { name: /^足した手 \d+$/ })).toHaveCount(0);

    await openAnotherBook(page);
    await page.getByRole("button", { name: /^自作 .*開始局面/ }).click();
    await expect(page.getByRole("heading", { name: "自作", exact: true })).toBeVisible();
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
        const notice = page
            .getByRole("status")
            .filter({ hasText: "足した手の変更を残せませんでした" });
        const enter = {
            候補手: async () => undefined,
            検討: () => startAnalysis(page),
            似た局面: () => openEntry(page, "似た局面"),
            駒を並べる: () => openEntry(page, "駒を並べる"),
            ここから先を切り出す: () => openMenuItem(page, "ここから先を切り出す"),
        };
        const inMoves = ["候補手", "検討"];
        for (const [name, open] of Object.entries(enter)) {
            await open();
            if (!inMoves.includes(name)) await expect(panelTitle(page, name)).toBeVisible();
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
            if (name === "検討") await page.keyboard.press("Escape");
            if (!inMoves.includes(name)) {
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
    await expect(page.getByRole("heading", { name: "自作", exact: true })).toBeVisible();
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
    await page.getByRole("button", { name: /^矢倉/ }).click();
    await expect(candidates(page).first()).toBeVisible({ timeout: 20_000 });
    await importMoves(page, ["9i9h", 500]);
    await exportBook(page);
    const question = page.getByRole("alertdialog");
    const stay = question.getByRole("button", { name: "とどまる" });

    await openAnotherBook(page);
    await stay.click();
    await expect(question).toHaveCount(0);
    await expect(page.getByText("足した手入り 付属の定跡.ybb ができました").last()).toBeVisible();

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

    await openAnotherBook(page);
    await question.getByRole("button", { name: "離れる" }).click();
    await expect(page.getByRole("button", { name: "定跡ファイルを開く" })).toBeVisible();
    await expect(question).toHaveCount(0);
});

/** 失うものがあるので、離れるかを尋ねる。 */
const leave = (page: Page) =>
    page.getByRole("alertdialog").getByRole("button", { name: "離れる" }).click();

test("保存していない新しい定跡があっても、離れると答えたら、切り出した定跡が開く", async ({
    page,
}) => {
    await withoutPickers(page);
    await openSample(page, [1280, 800]);
    await importMoves(page, ["9i9h", 500]);
    await exportBook(page);
    await openMenuItem(page, "ここから先を切り出す");
    await page.getByRole("button", { name: "切り出して開く" }).click();
    await leave(page);
    await expect(page).not.toHaveURL(/book=sample/);
    await expect(board(page)).toBeVisible();
    await expect(page.getByText("角換わり 12手目3二金から", { exact: true })).toBeVisible();
});

test("足した手を残せていなくても、離れると答えたら、書き出した定跡が開く", async ({ page }) => {
    await withoutPickers(page);
    await openSample(page, [1280, 800]);
    await refuseAdditions(page);
    await importMoves(page, ["9i9h", 500]);
    await exportBook(page);
    await page.getByRole("button", { name: "保存する", exact: true }).click();
    await page.getByRole("button", { name: "この定跡を開く" }).click();
    await leave(page);
    await expect(page).not.toHaveURL(/book=sample/);
    await expect(board(page)).toBeVisible();
    await expect(page.getByText("足した手入り 付属の定跡", { exact: true })).toBeVisible();
});

test("ブラウザに残した定跡を、一覧からファイルに取り出せる", async ({ page }) => {
    await withoutPickers(page);
    await openSample(page, [390, 664]);
    await importMoves(page, ["9i9h", 500]);
    await exportBook(page);
    const contentOf = async (button: Locator) => {
        const download = page.waitForEvent("download");
        await button.click();
        const chunks: Buffer[] = [];
        for await (const chunk of await (await download).createReadStream()) chunks.push(chunk);
        return Buffer.concat(chunks);
    };
    const buttonOf = (name: string) => page.getByRole("button", { name, exact: true });
    const exported = await contentOf(buttonOf("保存する"));
    // ダウンロードしたファイルは読めないので、ブラウザに残して開く。
    await buttonOf("この定跡を開く").click();
    await expect(page).not.toHaveURL(/book=sample/);

    await openAnotherBook(page);
    await page.getByRole("button", { name: /^足した手入り 付属の定跡 .*の操作$/ }).click();
    const kept = await contentOf(buttonOf("ファイルに保存"));
    expect(kept.equals(exported)).toBe(true);
});

test("数えている間に押して盤を進めても、押した局面から切り出して開き、評価値は元と同じ", async ({
    page,
}) => {
    await openSample(page, [390, 664], "&ply=12");
    // 最善の続きは、評価値より後から届く。
    const lastMove = /\d+\s*[☗☖]\S+$/;
    await expect(page.locator("[data-book-row]").first()).toContainText(lastMove);
    const best = (await candidates(page).first().textContent()) ?? "";
    /** 出ている手の、名前と評価値。 */
    const moves = async () =>
        (await candidates(page).allTextContents()).map((text) => /^.+?[+-]\d+/.exec(text)?.[0]);
    const before = await moves();
    // 最善との差が 10 を超え、見本では先が続く手。
    const far = page.locator('[data-book-row="3g3f"]');
    await far.scrollIntoViewIfNeeded();
    await expect(far).toContainText(lastMove);
    await openMenuItem(page, "ここから先を切り出す");
    await page
        .getByRole("group", { name: "先手", exact: true })
        .getByRole("button", { name: "10以内", exact: true })
        .click();
    await page.getByRole("button", { name: "切り出して開く" }).click();
    await page.keyboard.press("ArrowLeft");
    await expect(page).not.toHaveURL(/book=sample/);
    await at(page, 12);
    await expect(candidates(page).first()).toHaveText(best);
    expect(await moves()).toEqual(before);
    await far.scrollIntoViewIfNeeded();
    await expect(far).toContainText(/ここまで$/);
});

test("入口の札の手と評価値は、開いた定跡の 1 位と同じ", async ({ page }) => {
    await page.goto("/book");
    const cards = page.locator('main li [data-usage-action="book.open"]');
    await expect(cards).toHaveCount(8);
    const best = (await cards.allTextContents()).map(
        (text) => /^(.+)[☗☖](.+?)([+-]\d+)$/.exec(text)?.slice(1) ?? [text],
    );
    for (const [name, move, value] of best) {
        await page.goto("/book");
        // 一度開くと、同じ名前が「続きから」にも並ぶ。
        await cards.filter({ hasText: value }).filter({ hasText: name }).last().click();
        await expect(candidates(page).first(), name).toContainText(move, { timeout: 20_000 });
        await expect(candidates(page).first(), name).toContainText(value);
    }
});

for (const [width, height] of [
    [1280, 640],
    [768, 1024],
    [390, 664],
    [844, 390],
]) {
    test(`${width}×${height} でも、自分の棋譜やファイルの入口は送らずに押せ、前に開いた定跡があっても動かない`, async ({
        page,
    }) => {
        const names = ["棋譜を貼る", "画像から", "駒を並べる", "定跡ファイルを開く"];
        const boxes = async () => {
            await expect(
                page.locator('main li [data-usage-action="book.open"]').first(),
            ).toBeVisible();
            return Promise.all(names.map((name) => boxOf(page.getByRole("button", { name }))));
        };
        await page.setViewportSize({ width, height });
        await page.goto("/book");
        await expect(page.getByRole("heading", { name: "続きから" })).toBeHidden();
        const first = await boxes();
        for (const box of first) expect(box.y + box.height).toBeLessThan(height / 2);
        await page.getByRole("button", { name: /^矢倉/ }).click();
        await expect(candidates(page).first()).toBeVisible();
        await page.goto("/book");
        await expect(page.getByRole("heading", { name: "続きから" })).toBeVisible();
        expect(await boxes()).toEqual(first);
    });
}

test("定跡でないファイルは、理由と次の手を出し、選び直すと開く", async ({ page }) => {
    await withoutPickers(page);
    await page.goto("/book");
    const choose = async (name: string, file: ReturnType<typeof upload>) => {
        const chooser = page.waitForEvent("filechooser");
        await page.getByRole("button", { name }).click();
        await (await chooser).setFiles(file);
    };
    await choose("定跡ファイルを開く", upload("メモ.txt", "定跡ではない"));
    await expect(page.getByRole("alert")).toContainText(
        "定跡ファイル (.db・.ybb) として読めません",
    );
    await choose(
        "別のファイルを選ぶ",
        upload("自作.db", bookText([[`${START} 1`, ["7g7f none 30 10 1"]]])),
    );
    await expect(candidates(page).first()).toContainText("7六歩");
});

/** 端末に残った付属の定跡を消し、取り直せないようにする。 */
async function loseSample(page: Page) {
    await page.route(/sample\.ybb/, (route) => route.abort());
    await page.evaluate(async () => {
        const root = await navigator.storage.getDirectory();
        for await (const name of root.keys()) await root.removeEntry(name, { recursive: true });
    });
}

/** 先手の名前と初手。 */
const KIFUS = { 甲: "２六歩(27)", 丙: "７六歩(77)", 丁: "９六歩(97)" };

/** 棋譜を、付属の定跡に 1 つずつ貼って入口へ戻る。後のものほど前に並ぶ。 */
async function leaveKifus(page: Page) {
    await page.goto("/book");
    await expect(page.getByRole("button", { name: /^矢倉/ })).toBeVisible();
    for (const [name, move] of Object.entries(KIFUS)) {
        await paste(page, `先手：${name}\n後手：乙\n手数----指手---------消費時間--\n1 ${move}\n`);
        await expect(position(page, 1)).toBeAttached({ timeout: 20_000 });
        await page.goBack();
        await expect(page.getByRole("button", { name: new RegExp(`^${name} 対 乙`) })).toHaveCount(
            2,
        );
    }
}

for (const size of [
    [1280, 800],
    [820, 1180],
    [390, 664],
    [320, 568],
] as const) {
    test(`${size.join("×")} で、開けなかった理由は押したもののすぐ下に出て、ボタンの幅を変えない`, async ({
        page,
        context,
    }) => {
        await context.grantPermissions(["clipboard-read", "clipboard-write"]);
        await page.setViewportSize({ width: size[0], height: size[1] });
        await withoutPickers(page);
        await leaveKifus(page);
        const more = page.getByRole("button", { name: /^ほか/ });
        const reason = page.getByRole("alert");
        const isBelow = async (pressed: Locator) => {
            await expect(reason).toHaveCount(1);
            await expect(reason).toBeVisible();
            const from = await boxOf(pressed);
            // 枠は段の幅いっぱいに広がるので、中の字で測る。
            const to = await reason.evaluate((element) => {
                const inside = document.createRange();
                inside.selectNodeContents(element);
                const { x, y, width } = inside.getBoundingClientRect();
                return { x, y: y + window.scrollY, width };
            });
            const gap = to.y - (from.y + from.height);
            expect(gap).toBeGreaterThanOrEqual(0);
            expect(gap).toBeLessThan(from.height);
            const shared = Math.min(from.x + from.width, to.x + to.width) - Math.max(from.x, to.x);
            expect(shared).toBeGreaterThan(Math.min(from.width, to.width) / 2);
        };

        const names = ["棋譜を貼る", "画像から", "駒を並べる", "定跡ファイルを開く"];
        const button = (name: string) => page.getByRole("button", { name, exact: true });
        const widths = () =>
            Promise.all(names.map(async (name) => (await boxOf(button(name))).width));
        const before = await widths();
        const chooser = page.waitForEvent("filechooser");
        await button("定跡ファイルを開く").click();
        await (await chooser).setFiles(upload("メモ.txt", "定跡ではない"));
        await isBelow(button("定跡ファイルを開く"));
        expect(await widths()).toEqual(before);

        await loseSample(page);
        await button("駒を並べる").click();
        await expect(reason).toContainText("取得できませんでした");
        await isBelow(button("駒を並べる"));
        expect(await widths()).toEqual(before);

        if (await more.isVisible()) await more.click();
        for (const name of Object.keys(KIFUS)) {
            const card = page.getByRole("button", { name: new RegExp(`^${name} 対 乙.*手目`) });
            await card.click();
            await expect(page.getByRole("progressbar")).toHaveCount(0);
            await isBelow(card);
        }
    });
}

for (const size of [
    [1280, 800],
    [390, 664],
] as const) {
    test(`${size.join("×")} で「続きから」の札の右下を押しても、メニューでなく続きが開く`, async ({
        page,
    }) => {
        await openSample(page, size);
        await page.goto("/book");
        const card = page.getByRole("button", { name: /^角換わり 12手目/ });
        await expect(card).toBeVisible();
        // 時刻のある所。上の角には「…」がある。
        const { x, y, width, height } = await boxOf(card);
        await page.mouse.click(x + width - 24, y + height - 10);
        await expect(board(page)).toBeVisible({ timeout: 20_000 });
        await at(page, 12);
    });
}

test("390×664 で反則のある棋譜を盤に貼り、その知らせが出ている間も、盤の駒を選べる", async ({
    page,
    context,
}) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await openSample(page, [390, 664]);
    await openEntry(page, "駒を並べる");
    await page.evaluate(() =>
        navigator.clipboard.writeText("startpos moves 2g2f 8c8d 7g7f 8d8e P*8g 3c3d"),
    );
    await page.getByRole("button", { name: "局面を貼る" }).click();
    const told = page.getByText("5手目 ☗8七歩 は反則");
    await expect(told).toBeVisible();
    await board(page).locator('[data-square="8b"]').click();
    await expect(page.getByRole("button", { name: "消す", exact: true })).toBeVisible();
    await expect(told).toBeVisible();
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
    expect([...searchParams.keys()].sort()).toEqual(["book", "given"]);
    // 変化の続きも渡っている。
    await next(page).click();
    await expect(currentMove(page)).toContainText("6二銀");

    // 同じ所を続けて押しても次の手を選ばないので、別の行を押す。
    for (const [ply, row] of [
        [7, 1],
        [8, 2],
    ]) {
        await candidates(page).nth(row).click();
        await at(page, ply);
    }
    await page.getByRole("button", { name: "研究ノートへ" }).click();
    await expect(page).toHaveURL(study);
    await expect(branch).toHaveAttribute("aria-current", "true");
});
