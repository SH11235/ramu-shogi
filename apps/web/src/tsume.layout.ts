// トップの詰将棋と、これまでの詰将棋 (/tsume) の配置を確かめる。
import { expect, type Locator, type Page, test } from "@playwright/test";
import { createTranslator, LOCALES, type Locale, localizePath } from "@shogi/i18n";
import en from "../../../packages/i18n/src/generated/catalog.en.json" with { type: "json" };
import ja from "../../../packages/i18n/src/generated/catalog.ja.json" with { type: "json" };
import zhCN from "../../../packages/i18n/src/generated/catalog.zh-CN.json" with { type: "json" };
import zhTW from "../../../packages/i18n/src/generated/catalog.zh-TW.json" with { type: "json" };
import { dragByMouse, dragByTouch, expectNoSideScroll, heldPiece } from "./layout-drag";
import {
    expectNoPageScroll,
    expectReachable,
    expectStill,
    LANDSCAPE_SIZES,
    SIZES,
} from "./layout-fit";
import { installLayoutHooks, routeApi } from "./layout-setup";

installLayoutHooks();

const ALL_SIZES = {
    ...SIZES,
    wide: { width: 1920, height: 1080 },
    ...LANDSCAPE_SIZES,
    "landscape-640": { width: 640, height: 360 },
    "landscape-568": { width: 568, height: 320 },
};
/** 暦を日付のボタンから重ねて出す大きさ */
const POPOVER_SIZES = {
    sp: SIZES.sp,
    short: SIZES.short,
    se: SIZES.se,
    android: SIZES.android,
    small: SIZES.small,
    window: { width: 960, height: 650 },
    ...LANDSCAPE_SIZES,
    // ブラウザのバーが出た横向きと、文字を大きくしたスマートフォン
    "landscape-300": { width: 740, height: 300 },
    "low-small": { width: 320, height: 480 },
};
const PC_SIZES = { pc: SIZES.pc, hd: SIZES.hd, laptop: SIZES.laptop };

const translators = {
    ja: createTranslator("ja", ja),
    en: createTranslator("en", en),
    "zh-CN": createTranslator("zh-CN", zhCN),
    "zh-TW": createTranslator("zh-TW", zhTW),
};

/** 持ち駒が 4 種類ある 7 手詰 */
const FOUR_PIECES = "/tsume?date=2026-12-16&moves=7";

/** 問題のファイル。開発サーバーは、その場所を教えるモジュールも同じ名前で配るので、fetch だけを相手にする */
const PROBLEM_FILE = /\/\d+(-[^/]+)?\.json/;

const board = (page: Page) => page.locator("main section .grid:has(> div > [data-square])");
const square = (page: Page, id: string) => page.locator(`main [data-square="${id}"]`);
const answer = (page: Page) => page.locator('[data-usage-action="tsume.solution"]');
const lengths = (page: Page) => page.locator("main button[aria-pressed]:not(:has(img))");
const hand = (page: Page) => page.locator("main button[aria-pressed]:has(img)");
const steps = (page: Page) => page.locator("main ol button");

/** 見えている要素を番号つきで返す。 */
async function each(name: string, targets: Locator): Promise<Record<string, Locator>> {
    const visible = targets.filter({ visible: true });
    return Object.fromEntries(
        Array.from({ length: await visible.count() }, (_, i) => [
            `${name}${i + 1}`,
            visible.nth(i),
        ]),
    );
}

/** 盤の四隅。四隅が見えていれば、盤の全部のマスが見えている */
const corners = (page: Page) => ({
    "9一": square(page, "9a"),
    "1一": square(page, "1a"),
    "9九": square(page, "9i"),
    "1九": square(page, "1i"),
});

async function open(page: Page, path: string, locale: Locale): Promise<void> {
    await page.goto(localizePath(path, locale));
    await expect(square(page, "1a")).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
}

/** 盤のマスが、指で押し分けられる大きさを保っている */
async function expectCellSize(page: Page, min: number): Promise<void> {
    const box = await square(page, "5e").locator("..").boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(min);
}

/** 盤の外の筋と段の数字が、全部見えている */
async function expectBoardLabels(page: Page): Promise<void> {
    const labels = page.locator("main section div.visible > span > span:last-child");
    await expect(labels).toHaveText([
        ...[..."９８７６５４３２１"].map((digit, i) => new RegExp(`^(${digit}|${9 - i})$`)),
        ...[..."一二三四五六七八九"].map((kanji, i) => new RegExp(`^(${kanji}|${i + 1})$`)),
    ]);
    await expectReachable(await each("筋と段の数字", labels));
}

/** 手数の文字と、ボタンの枠の内側との間がいちばん狭い所 (px) */
const lengthPadding = (page: Page): Promise<number> =>
    lengths(page).evaluateAll((buttons) =>
        Math.min(
            ...buttons.flatMap((button) => {
                const text = document.createRange();
                text.selectNodeContents(button.firstChild ?? button);
                const inner = text.getBoundingClientRect();
                const outer = button.getBoundingClientRect();
                return [
                    inner.left - outer.left - button.clientLeft,
                    outer.right - inner.right - button.clientLeft,
                ];
            }),
        ),
    );

/** 文字が欄からはみ出した操作を返す。 */
const clipped = (page: Page): Promise<(string | null)[]> =>
    page
        .locator("main button:not([data-square]), main a")
        .evaluateAll((elements) =>
            elements
                .filter((e) => e.checkVisibility() && e.scrollWidth > e.clientWidth + 1)
                .map((e) => e.textContent),
        );

/** 答えを押し、最後の手が盤に出るまで待つ。 */
async function playAnswer(page: Page): Promise<void> {
    await expect(async () => {
        await answer(page).click();
        await expect(steps(page).first()).toBeAttached({ timeout: 200 });
    }).toPass();
    await expect(steps(page).last()).toHaveAttribute("aria-current", "step", { timeout: 20_000 });
    await expect(answer(page)).toHaveCount(0);
}

test.beforeEach(async ({ page, baseURL }) => {
    await page.clock.setFixedTime(new Date("2026-12-31T03:00:00Z"));
    await routeApi(page, baseURL ?? "");
});

for (const [size, viewport] of Object.entries(ALL_SIZES)) {
    test.describe(size, () => {
        test.use({ viewport });

        for (const locale of LOCALES) {
            test(`トップの詰将棋と行き先 6 つが送らずに全部届く ${locale} ${size}`, async ({
                page,
            }) => {
                await open(page, "/", locale);
                const entries = await each("行き先", page.locator("main nav a"));
                expect(Object.keys(entries)).toHaveLength(6);
                await expectReachable({
                    ...corners(page),
                    ...(await each("持ち駒", hand(page))),
                    ...(await each("手数", lengths(page))),
                    答え: answer(page),
                    これまでの詰将棋: page.locator('[data-usage-action="home.tsume"]'),
                    ...entries,
                });
                await expectBoardLabels(page);
                await expectCellSize(page, 26);
                expect(await lengthPadding(page)).toBeGreaterThanOrEqual(4);
                expect(await clipped(page)).toEqual([]);
                await expectNoPageScroll(page);
            });
        }

        for (const locale of ["ja", "en"] as const) {
            const { t } = translators[locale];

            test(`トップで外れの手を指しても解き終えても、盤も操作も動かない ${locale} ${size}`, async ({
                page,
            }) => {
                await open(page, "/", locale);
                const entries = await each("行き先", page.locator("main nav a"));
                const still = {
                    盤: board(page),
                    ...(await each("手数", lengths(page))),
                    銀: hand(page).nth(1),
                    ...entries,
                };
                const takeBack = page.getByRole("button", { name: t("tsume.takeBack") });
                // 飛を打って王手を続け、玉が逃げるまで待つ
                await expectStill({ ...still, 答え: answer(page) }, async () => {
                    await hand(page).first().click();
                    await square(page, "1i").click();
                    await expect(square(page, "1a").locator("img")).toHaveCount(0);
                    await expect(takeBack).toBeVisible();
                });
                await expectReachable({ 答え: answer(page), "1手戻す": takeBack });
                await expectNoPageScroll(page);
                expect(await clipped(page)).toEqual([]);

                // 王手でないマスを押しても、手を戻さずに王手を続けても、操作の場所が変わらない
                const notCheck = page.locator("main p", { hasText: t("tsume.notCheckResult") });
                await expectStill(
                    { 盤: board(page), 答え: answer(page), "1手戻す": takeBack, ...entries },
                    async () => {
                        await hand(page).last().click();
                        await square(page, "5e").click();
                        await expect(notCheck).toBeVisible();
                        await expectReachable({ 理由: notCheck });
                        await expect(square(page, "5e").locator("img")).toHaveCount(0);
                        await square(page, "3b").click();
                        await expect(notCheck).toHaveCount(0);
                        await expect(square(page, "3b").locator("img")).toBeVisible();
                    },
                );
                expect(await clipped(page)).toEqual([]);
                await expectNoPageScroll(page);
                await takeBack.click();
                await expect(hand(page)).toHaveCount(2);

                await expectStill({ ...still, 答え: answer(page) }, async () => {
                    await takeBack.click();
                    await expect(takeBack).toHaveCount(0);
                });

                await expectStill({ 盤: board(page), ...entries }, async () => {
                    await hand(page).last().click();
                    await square(page, "1b").click();
                    await expect(square(page, "2b").locator("img")).toBeVisible();
                    await hand(page).first().click();
                    await square(page, "2c").click();
                    await expect(steps(page)).toHaveCount(3);
                });
                await expectReachable({
                    ...(await each("手順", steps(page))),
                    もう一度: page.getByRole("button", { name: t("tsume.retry") }),
                    次の問題: page.locator('[data-usage-action="tsume.next"]'),
                    ...entries,
                });
                expect(await clipped(page)).toEqual([]);
                await expectNoPageScroll(page);
            });

            test(`持ち駒の多い 7 手詰でも、外れの手と答えの後に全部届く ${locale} ${size}`, async ({
                page,
            }) => {
                await open(page, FOUR_PIECES, locale);
                await expect(hand(page)).toHaveCount(4);
                const always = {
                    ...corners(page),
                    日付: page.getByRole("heading", { level: 1 }),
                    ...(await each("手数", lengths(page))),
                };
                await expectReachable({
                    ...always,
                    ...(await each("持ち駒", hand(page))),
                    答え: answer(page),
                });
                await expectBoardLabels(page);
                // 幅 320px と横向きは、画面の幅や高さがこの大きさに足りない
                await expectCellSize(page, /^(small|landscape)/.test(size) ? 26 : 30);
                expect(await lengthPadding(page)).toBeGreaterThanOrEqual(4);
                expect(await clipped(page)).toEqual([]);
                const pageName = page.locator("header nav > span").last().locator("span.truncate");
                await expect(pageName).toHaveText(t("seo.tsume.label"));
                expect(
                    await pageName.evaluate((name) => name.scrollWidth - name.clientWidth),
                    "上の帯の画面の名前が切れない",
                ).toBeLessThanOrEqual(0);
                await expectNoPageScroll(page);

                const takeBack = page.getByRole("button", { name: t("tsume.takeBack") });
                const still = {
                    盤: board(page),
                    答え: answer(page),
                    金: hand(page).nth(1),
                    桂: hand(page).nth(2),
                    歩: hand(page).nth(3),
                };
                const notCheck = page.locator("main p", { hasText: t("tsume.notCheckResult") });
                await expectStill(still, async () => {
                    await hand(page).first().click();
                    await square(page, "9i").click();
                    await expect(notCheck).toBeVisible();
                    await expectReachable({ ...always, 答え: answer(page), 理由: notCheck });
                    await square(page, "2b").click();
                    // 玉が角を取り、攻め方の番に戻るまで待つ
                    await expect(square(page, "1a").locator("img")).toHaveCount(0);
                    await expect(takeBack).toBeVisible();
                });
                await expectReachable({ ...always, "1手戻す": takeBack, 答え: answer(page) });

                // 手を戻さなくても、そのまま答えを見られる
                await expectStill({ 盤: board(page) }, () => playAnswer(page));
                expect(await steps(page).count()).toBe(7);
                await expectReachable({
                    ...always,
                    ...(await each("手順", steps(page))),
                    もう一度: page.getByRole("button", { name: t("tsume.retry") }),
                    次の問題: page.locator('[data-usage-action="tsume.next"]'),
                });
                expect(await clipped(page)).toEqual([]);
                await expectNoPageScroll(page);
            });

            test(`3 問とも解いた日の答えの後も、次へ進む操作が全部届く ${locale} ${size}`, async ({
                page,
            }) => {
                await page.addInitScript(() =>
                    localStorage.setItem("shogi-tsume-solved", JSON.stringify({ 30: [3, 5, 7] })),
                );
                for (const [path, role] of [
                    ["/tsume", "button"],
                    ["/", "link"],
                ] as const) {
                    const next = page.getByRole(role, { name: t("tsume.previousDay") });
                    await open(page, path, locale);
                    await playAnswer(page);
                    await expectReachable({
                        もう一度: page.getByRole("button", { name: t("tsume.retry") }),
                        次へ進む操作: next,
                        ...(await each("手順", steps(page))),
                    });
                    expect(await clipped(page)).toEqual([]);
                    await expectNoPageScroll(page);
                }
                // トップからは、見出しの下の入口と違う行き先へ進む
                await expect(
                    page.locator("main").getByRole("link", { name: t("tsume.archive") }),
                ).toHaveCount(1);
                await page.getByRole("link", { name: t("tsume.previousDay") }).click();
                await expect(page).toHaveURL(/\/tsume\?date=2026-12-30/);
            });

            test(`問題を読み込めなくても、読み直しと手数と日付が届く ${locale} ${size}`, async ({
                page,
            }) => {
                await page.route(PROBLEM_FILE, (route) =>
                    route.request().resourceType() === "fetch" ? route.abort() : route.fallback(),
                );
                await page.goto(localizePath("/tsume", locale));
                await expectReachable({
                    読み込めなかった知らせ: page.getByRole("alert"),
                    読み直し: page.getByRole("button", { name: t("common.retryButton") }),
                    日付: page.getByRole("heading", { level: 1 }),
                    ...(await each("手数", lengths(page))),
                });
                await expectNoPageScroll(page);
            });
        }

        test(`問題を読み込む前と後で盤も行き先も動かない ${size}`, async ({ page }) => {
            let release = () => {};
            const wait = new Promise<void>((resolve) => {
                release = resolve;
            });
            await page.route(PROBLEM_FILE, async (route) => {
                if (route.request().resourceType() === "fetch") await wait;
                await route.fallback();
            });
            await page.goto("/");
            const cell = page.locator("main [data-square]");
            await expect(cell).toHaveCount(81);
            await expect(square(page, "1a")).toHaveCount(0);
            await page.evaluate(() => document.fonts.ready);
            await expectStill(
                {
                    左上のマス: cell.first(),
                    右下のマス: cell.last(),
                    手数: lengths(page).first(),
                    ...(await each("行き先", page.locator("main nav a"))),
                },
                async () => {
                    release();
                    await expect(square(page, "1a")).toBeVisible();
                },
            );
        });
    });
}

for (const locale of LOCALES) {
    for (const size of ["pc", "small", "landscape-568"] as const) {
        test.describe(size, () => {
            test.use({ viewport: ALL_SIZES[size] });

            test(`王手が尽きた知らせも、王手でない知らせも、決まった行に収まる ${locale} ${size}`, async ({
                page,
            }) => {
                await page.route(PROBLEM_FILE, (route) =>
                    route.fulfill({
                        json: Array.from({ length: 30 }, () =>
                            Array.from(
                                { length: 3 },
                                () => "8k/9/9/9/9/9/9/9/9 b Rr2b4g4s4n4l18p 1|R*1c 1a2a|R*1b:1a1b",
                            ),
                        ),
                    }),
                );
                await open(page, "/tsume", locale);
                const parts = { 盤: board(page), 答え: answer(page) };
                const { t } = translators[locale];
                const expectFits = async (text: string) => {
                    const note = page.locator("main p", { hasText: text });
                    await expectReachable({ 知らせ: note });
                    expect(
                        await note.evaluate((p) => [
                            p.scrollWidth - p.clientWidth,
                            p.scrollHeight - p.clientHeight,
                        ]),
                    ).toEqual([0, 0]);
                };
                await expectStill(parts, async () => {
                    await hand(page).first().click();
                    await square(page, "9i").click();
                    await expectFits(t("tsume.notCheckResult"));
                });
                await expectStill(parts, async () => {
                    await square(page, "1b").click();
                    await expect(square(page, "1a").locator("img")).toHaveCount(0);
                    await expectFits(t("tsume.noMoreChecksResult"));
                });
                await expect(hand(page)).toHaveCount(0);
            });
        });
    }
}

for (const locale of ["ja", "en"] as const) {
    test(`2 枚ある持ち駒を 1 枚使っても、隣の駒が動かない ${locale}`, async ({ page }) => {
        await page.setViewportSize(SIZES.sp);
        await open(page, "/tsume?date=2026-12-03&moves=5", locale);
        await expect(hand(page)).toHaveCount(2);
        await expectStill({ 金: hand(page).nth(0), 桂: hand(page).nth(1) }, async () => {
            await hand(page).first().click();
            await square(page, "1b").click();
            await expect(square(page, "1b").locator("img")).toBeVisible();
        });
    });
}

for (const [size, viewport] of Object.entries({ pc: SIZES.pc, sp: SIZES.sp })) {
    test(`駒を掴んで動かしても解けて、受け方が応じる間は掴めない ${size}`, async ({
        page,
        hasTouch,
    }) => {
        await page.setViewportSize(viewport);
        await open(page, "/tsume?date=2026-12-03&moves=5", "ja");
        const drag = hasTouch ? dragByTouch : dragByMouse;
        await drag(page, {
            from: hand(page).first(),
            to: square(page, "1b"),
            whileHolding: async () => {
                await page.keyboard.press("Escape");
                await expect(heldPiece(page)).toHaveCount(0);
                await expect(page.locator("[data-move-target]")).toHaveCount(0);
            },
        });
        await expect(square(page, "1b").locator("img[alt*='金']")).toHaveCount(0);
        await expectStill({ 左上のマス: square(page, "9a"), 答え: answer(page) }, async () => {
            await drag(page, {
                from: hand(page).first(),
                to: square(page, "1b"),
                whileHolding: async () => {
                    await expect(heldPiece(page)).toHaveAttribute("alt", "先手の金");
                    await expect(page.locator("[data-move-target]")).not.toHaveCount(0);
                    await expectNoSideScroll(page);
                },
            });
            await expect(square(page, "1b")).toHaveAccessibleName(/先手の金/);
        });
        await dragByMouse(page, {
            from: square(page, "1b"),
            to: square(page, "5e"),
            whileHolding: () => expect(heldPiece(page)).toHaveCount(0),
        });
        await expect(square(page, "5e").locator("img")).toHaveCount(0);
    });
}

test("指を滑らせると画面が送られ、長押しで駒を掴むと送られない small", async ({
    page,
    hasTouch,
}) => {
    test.skip(!hasTouch, "指の操作");
    await page.setViewportSize({ width: 320, height: 400 });
    await open(page, "/tsume?date=2026-12-03&moves=5", "ja");
    const scrolled = () => page.evaluate(() => window.scrollY);
    const drag = { from: hand(page).first(), to: square(page, "5c") };
    await dragByTouch(page, {
        ...drag,
        whileHolding: async () => {
            await expect(heldPiece(page)).toBeVisible();
            expect(await scrolled()).toBe(0);
        },
    });
    await expect(
        page.locator("main p", { hasText: translators.ja.t("tsume.notCheckResult") }),
    ).toBeVisible();
    await expect(square(page, "5c").locator("img")).toHaveCount(0);
    await page.reload();
    await expect(square(page, "1a")).toBeVisible();
    await dragByTouch(page, { ...drag, hold: false });
    await expect.poll(scrolled).toBeGreaterThan(0);
    await expect(square(page, "5c").locator("img")).toHaveCount(0);
});

const calendar = (page: Page) => page.getByRole("dialog");
const openCalendar = async (page: Page) => {
    await page.locator("h1 button").click();
    await expect(calendar(page)).toBeVisible();
    // 開く動きの途中では、位置がまだ決まらない
    await expect
        .poll(() => calendar(page).evaluate((element) => element.getAnimations().length))
        .toBe(0);
};

for (const [size, viewport] of Object.entries(POPOVER_SIZES)) {
    test.describe(size, () => {
        test.use({ viewport });

        for (const locale of ["ja", "en"] as const) {
            const { t } = translators[locale];
            test(`日付を押すと暦が画面の中に出て、日を選んでも盤が動かない ${locale} ${size}`, async ({
                page,
            }) => {
                // 解いた数と挑戦中の数が 2 桁あると、集計の行がいちばん長くなる
                await page.addInitScript(() => {
                    const days = Object.fromEntries(
                        Array.from({ length: 25 }, (_, day) => [day, [3, 5]]),
                    );
                    localStorage.setItem("shogi-tsume-solved", JSON.stringify(days));
                    localStorage.setItem("shogi-tsume-tried", JSON.stringify({ 29: [3], 30: [3] }));
                });
                await open(page, "/tsume", locale);
                const date = page.locator("h1 button");
                const still = {
                    盤: board(page),
                    日付: date,
                    ...(await each("手数", lengths(page))),
                };
                await expectStill(still, async () => {
                    await openCalendar(page);
                    const days = calendar(page).locator(".grid > button");
                    await expect(days).toHaveCount(31);
                    await expectReachable({
                        前の月: page.getByRole("button", { name: t("tsume.previousMonth") }),
                        次の月: page.getByRole("button", { name: t("tsume.nextMonth") }),
                        ...(await each("日", days)),
                        ...(await each("集計", calendar(page).locator("p > span"))),
                    });
                    await days.nth(0).click();
                    await expect(calendar(page)).toHaveCount(0);
                    await expect(date).toContainText(locale === "ja" ? "12月1日" : "Dec 1");
                    await expect(square(page, "1a")).toBeVisible();
                });
                await expect(date).toBeFocused();
                expect(await page.evaluate(() => window.scrollY)).toBe(0);
                await expectNoPageScroll(page);
            });
        }

        for (const locale of ["ja", "en"] as const) {
            test(`週の数や名前の長さが違う月へ送っても、暦の月送りと集計が動かない ${locale} ${size}`, async ({
                page,
            }) => {
                await page.clock.setFixedTime(new Date("2027-10-31T03:00:00Z"));
                await open(page, "/tsume", locale);
                await openCalendar(page);
                await sendMonths(calendar(page), locale);
                await expectNoPageScroll(page);
            });
        }
    });
}

/** 6 週ある 2027 年 10 月から 10 か月さかのぼる間、月送りのボタンと集計が動かない */
async function sendMonths(root: Locator, locale: "ja" | "en" = "ja"): Promise<void> {
    const previous = root.getByRole("button", {
        name: translators[locale].t("tsume.previousMonth"),
    });
    const totals = root.locator("p");
    await expect(root.getByRole("heading", { level: 2 })).toHaveText(/^(2027年10月|Oct.* 2027)$/);
    await expectReachable({
        前の月: previous,
        集計: totals,
        ...(await each("日", root.locator(".grid > button"))),
    });
    await expectStill(
        { 前の月: previous, 集計: totals },
        async () => {
            for (let i = 0; i < 10; i++) await previous.click();
            await expect(root.getByRole("heading", { level: 2 })).toHaveText(
                /^(2026年12月|Dec.* 2026)$/,
            );
        },
        { sizeMayChange: ["集計"] },
    );
}

test("暦を開いたまま窓を広げると暦が閉じ、答えの手順を左右のキーで動かせる", async ({ page }) => {
    await page.setViewportSize({ width: 960, height: 650 });
    await open(page, "/tsume", "ja");
    await playAnswer(page);
    await openCalendar(page);
    await page.setViewportSize(SIZES.pc);
    await expect(calendar(page)).toHaveCount(0);
    await page.keyboard.press("ArrowLeft");
    await expect(steps(page).nth(1)).toHaveAttribute("aria-current", "step");
});

for (const [size, viewport] of Object.entries(PC_SIZES)) {
    test.describe(size, () => {
        test.use({ viewport });

        test(`暦が盤の横に送らずに見え、週の数が違う月へ送っても動かない ${size}`, async ({
            page,
        }) => {
            await page.clock.setFixedTime(new Date("2027-10-31T03:00:00Z"));
            await open(page, "/tsume", "ja");
            const root = page.locator("main section", {
                has: page.getByRole("button", { name: "前の月" }),
            });
            await sendMonths(root);
            await expectNoPageScroll(page);
        });
    });
}
