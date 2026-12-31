// トップの詰将棋と、これまでの詰将棋 (/tsume) の配置を確かめる。
import { expect, type Locator, type Page, test } from "@playwright/test";
import { createTranslator, LOCALES, type Locale, localizePath } from "@shogi/i18n";
import en from "../../../packages/i18n/src/generated/catalog.en.json" with { type: "json" };
import ja from "../../../packages/i18n/src/generated/catalog.ja.json" with { type: "json" };
import {
    expectNoPageScroll,
    expectReachable,
    expectStill,
    LANDSCAPE_SIZES,
    SIZES,
} from "./layout-fit";
import { installLayoutHooks, routeApi } from "./layout-setup";

installLayoutHooks();

const ALL_SIZES = { ...SIZES, wide: { width: 1920, height: 1080 }, ...LANDSCAPE_SIZES };
/** 暦を日付のボタンから重ねて出す大きさ */
const POPOVER_SIZES = {
    sp: SIZES.sp,
    short: SIZES.short,
    se: SIZES.se,
    android: SIZES.android,
    small: SIZES.small,
    window: { width: 960, height: 650 },
    ...LANDSCAPE_SIZES,
};
const PC_SIZES = { pc: SIZES.pc, hd: SIZES.hd, laptop: SIZES.laptop };

const translators = { ja: createTranslator("ja", ja), en: createTranslator("en", en) };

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
async function expectCellSize(page: Page): Promise<void> {
    const box = await square(page, "5e").locator("..").boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(26);
}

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
                await expectCellSize(page);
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
                    await expect(takeBack).toBeVisible();
                });
                const reason = page.locator("main p", { hasText: t("tsume.noMateResult") });
                await expectReachable({ 答え: answer(page), "1手戻す": takeBack, 理由: reason });
                await expectNoPageScroll(page);
                expect(await clipped(page)).toEqual([]);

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
                await expectCellSize(page);
                expect(await clipped(page)).toEqual([]);
                await expectNoPageScroll(page);

                const takeBack = page.getByRole("button", { name: t("tsume.takeBack") });
                const still = {
                    盤: board(page),
                    答え: answer(page),
                    金: hand(page).nth(1),
                    桂: hand(page).nth(2),
                    歩: hand(page).nth(3),
                };
                await expectStill(still, async () => {
                    await hand(page).first().click();
                    await square(page, "9i").click();
                    await expect(takeBack).toBeVisible();
                });
                await expectReachable({
                    ...always,
                    "1手戻す": takeBack,
                    答え: answer(page),
                    理由: page.locator("main p", { hasText: t("tsume.notCheckResult") }),
                });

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
                for (const [path, next] of [
                    [
                        "/",
                        page
                            .locator("main")
                            .getByRole("link", { name: t("tsume.archive") })
                            .last(),
                    ],
                    ["/tsume", page.getByRole("button", { name: t("tsume.previousDay") })],
                ] as const) {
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

        test(`週の数が違う月へ送っても、暦の月送りと集計が動かない ${size}`, async ({ page }) => {
            await page.clock.setFixedTime(new Date("2027-05-20T03:00:00Z"));
            await open(page, "/tsume", "ja");
            await openCalendar(page);
            await sendMonths(calendar(page));
            await expectNoPageScroll(page);
        });
    });
}

/** 6 週ある 5 月から 5 か月さかのぼる間、月送りのボタンと集計が動かない */
async function sendMonths(root: Locator): Promise<void> {
    const previous = root.getByRole("button", { name: "前の月" });
    const totals = root.locator("p");
    await expect(root.getByRole("heading", { level: 2 })).toHaveText("2027年5月");
    await expectReachable({
        前の月: previous,
        集計: totals,
        ...(await each("日", root.locator(".grid > button"))),
    });
    await expectStill(
        { 前の月: previous, 集計: totals },
        async () => {
            for (let i = 0; i < 5; i++) await previous.click();
            await expect(root.getByRole("heading", { level: 2 })).toHaveText("2026年12月");
        },
        { sizeMayChange: ["集計"] },
    );
}

for (const [size, viewport] of Object.entries(PC_SIZES)) {
    test.describe(size, () => {
        test.use({ viewport });

        test(`暦が盤の横に送らずに見え、週の数が違う月へ送っても動かない ${size}`, async ({
            page,
        }) => {
            await page.clock.setFixedTime(new Date("2027-05-20T03:00:00Z"));
            await open(page, "/tsume", "ja");
            const root = page.locator("main section", {
                has: page.getByRole("button", { name: "前の月" }),
            });
            await sendMonths(root);
            await expectNoPageScroll(page);
        });
    });
}
