// どの画面にも共通の部分 (上の帯・左のメニュー・見つからない画面・エラー画面) と、/auth・/dog-sounds の配置を確かめる。
import { expect, type Locator, type Page, test } from "@playwright/test";
import { LOCALES, localizePath } from "@shogi/i18n";
import {
    expectNoPageScroll,
    expectReachable,
    expectStill,
    LANDSCAPE_SIZES,
    SIZES,
} from "./layout-fit";
import { installLayoutHooks, routeApi, setOffline } from "./layout-setup";

installLayoutHooks();

const ALL_SIZES = { ...SIZES, ...LANDSCAPE_SIZES };
const PHONE_SIZES = {
    sp: SIZES.sp,
    short: SIZES.short,
    se: SIZES.se,
    android: SIZES.android,
    small: SIZES.small,
};
const PC_SIZES = { pc: SIZES.pc, hd: SIZES.hd, laptop: SIZES.laptop };

const NO_PAGE = "/no-such-page";
const ROOM = "/online/zzzzzz";

test.beforeEach(async ({ page, baseURL }) => {
    await routeApi(page, baseURL ?? "");
});

/** 見えている操作を、名前つきで全部返す。 */
async function visibleControls(root: Locator): Promise<Record<string, Locator>> {
    const targets: Record<string, Locator> = {};
    for (const control of await root.locator("a[href], button").all()) {
        if (!(await control.isVisible())) continue;
        const name =
            (await control.getAttribute("aria-label")) ??
            ((await control.textContent()) ?? "").replace(/\s+/g, " ").trim();
        targets[name] = control;
    }
    return targets;
}

/** 自分や親の枠からはみ出している文字を返す。切れずに隣へ重なる文字も含む。 */
const clippedText = (texts: Locator): Promise<(string | null)[]> =>
    texts.evaluateAll((elements) => {
        const sticksOut = (element: Element): boolean => {
            const range = document.createRange();
            const rects = [...element.childNodes]
                .filter((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim())
                .flatMap((node) => {
                    range.selectNodeContents(node);
                    return [...range.getClientRects()];
                });
            if (rects.length === 0) return false;
            for (let box: Element | null = element; box; box = box.parentElement) {
                const { display, overflowX, overflowY } = getComputedStyle(box);
                // 欄の中を送れば読める文字は、その欄より外の枠と比べない
                if (/auto|scroll/.test(overflowX + overflowY)) return false;
                if (display === "inline" || display === "contents") continue;
                const { left, right, top, bottom } = box.getBoundingClientRect();
                if (
                    rects.some(
                        (rect) =>
                            rect.left < left - 1 ||
                            rect.right > right + 1 ||
                            rect.top < top - 1 ||
                            rect.bottom > bottom + 1,
                    )
                )
                    return true;
            }
            return false;
        };
        return elements
            .filter(
                (element) =>
                    element.checkVisibility() &&
                    ((getComputedStyle(element).overflowX !== "visible" &&
                        element.scrollWidth > element.clientWidth + 1) ||
                        sticksOut(element)),
            )
            .map((element) => element.textContent);
    });

test("文字のはみ出しは、切り取られずに親の枠の外へ出たものも見つける", async ({ page }) => {
    const box = (text: string, style = "") =>
        `<div style="width:80px;${style}"><b><span class="text">${text}</span></b></div>`;
    await page.setContent(`<body style="font:16px/24px monospace;white-space:nowrap">
        ${box("収まる")}
        ${box("右へ出る長い文字")}
        ${box("左へ出る長い文字", "direction:rtl")}
        ${box("下へ出る<br>文字", "height:24px")}
        ${box("切れる長い文字", "overflow:hidden")}
        ${box("送れば読める長い文字", "overflow:auto")}
    </body>`);
    expect(await clippedText(page.locator(".text"))).toEqual([
        "右へ出る長い文字",
        "左へ出る長い文字",
        "下へ出る文字",
        "切れる長い文字",
    ]);
});

const menuButton = (page: Page) => page.locator("header button").first();

async function openMenu(page: Page): Promise<Locator> {
    await menuButton(page).click();
    const menu = page.getByRole("dialog").first();
    await menu.waitFor();
    // 開く動きの途中では、項目がまだ画面の外にある
    await expect.poll(() => menu.evaluate((element) => element.getAnimations().length)).toBe(0);
    return menu;
}

async function signIn(page: Page, settingsStatus: number): Promise<void> {
    await page.route("**/api/auth/session", (route) =>
        route.fulfill({
            json: { authenticated: true, user: { id: "u1", displayName: "layout-user" } },
        }),
    );
    await page.route("**/api/user/settings**", (route) =>
        route.fulfill({ status: settingsStatus, json: { documents: [] } }),
    );
}

for (const [size, viewport] of Object.entries(ALL_SIZES)) {
    test.describe(size, () => {
        test.use({ viewport });

        for (const locale of ["ja", "en"] as const) {
            test(`メニューの項目が送らずに全部見え、言語を開いても動かない ${locale} ${size}`, async ({
                page,
            }) => {
                await page.goto(localizePath(NO_PAGE, locale));
                const menu = await openMenu(page);
                const controls = await visibleControls(menu);
                // 行き先 7 つと、閉じる・ログイン・言語・プライバシーポリシー
                expect(Object.keys(controls).length).toBeGreaterThanOrEqual(11);
                await expectReachable(controls);

                const language = menu.getByRole("button", { name: /Language/ });
                const url = page.url();
                await expectStill(controls, async () => {
                    await language.click();
                    await expect(language).toHaveAttribute("aria-expanded", "true");
                });
                await expectReachable(
                    await visibleControls(page.locator("[data-radix-popper-content-wrapper]")),
                );
                const box = await language.boundingBox();
                if (!box) throw new Error("言語のボタンが無い");
                await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
                await expect(language).toHaveAttribute("aria-expanded", "false");
                expect(page.url()).toBe(url);
            });
        }

        test(`見つからない画面とエラー画面が 1 画面に収まり、行き先が見える ${size}`, async ({
            page,
        }) => {
            await page.goto(NO_PAGE);
            await page.getByRole("heading", { name: "ページが見つかりません" }).waitFor();
            await expectReachable(await visibleControls(page.locator("body")));
            await expectNoPageScroll(page);

            await page.goto(ROOM);
            await page.getByRole("heading", { name: "ルームが見つかりません" }).waitFor();
            await expectReachable(await visibleControls(page.locator("body")));
            await expectNoPageScroll(page);

            await page.route("**/api/rooms/**", (route) =>
                route.fulfill({ status: 500, json: { error: "internal" } }),
            );
            await page.goto(ROOM);
            await page.getByRole("heading", { name: "読み込みエラー" }).waitFor();
            await expectReachable({
                ...(await visibleControls(page.locator("body"))),
                再読み込み: page.getByRole("button", { name: "再読み込み" }),
                オンライン対局: page.locator("main").getByRole("link", { name: "オンライン対局" }),
                言語: page.locator("header").getByRole("button", { name: /Language/ }),
            });
            await expectNoPageScroll(page);
        });

        test(`ログインの画面とアカウント設定が 1 画面に収まり、保存しても動かない ${size}`, async ({
            page,
        }) => {
            await page.goto("/auth?login_error=failed");
            await page.getByRole("alert").waitFor();
            await expectReachable({
                ログイン: page.locator("main").getByRole("button"),
            });
            await expectNoPageScroll(page);

            await signIn(page, 200);
            await page.route("**/api/auth/profile", (route) => route.fulfill({ json: {} }));
            await page.goto("/auth");
            const save = page.getByRole("button", { name: "ユーザー名を保存" });
            await save.waitFor();
            const controls = await visibleControls(page.locator("main"));
            await expectReachable(controls);
            await expectNoPageScroll(page);
            const [saveBox, logoutBox, inputBox] = await Promise.all(
                [
                    save,
                    page.getByRole("button", { name: "ログアウト" }),
                    page.getByRole("textbox", { name: "ユーザー名" }),
                ].map((control) => control.boundingBox()),
            );
            expect([saveBox?.height, logoutBox?.height]).toEqual([
                inputBox?.height,
                inputBox?.height,
            ]);
            const saved = page.getByRole("status").filter({ hasText: "ユーザー名を更新しました" });
            await expectStill(controls, async () => {
                await save.click();
                await saved.waitFor();
            });
            await expect(save).toBeFocused();
            await expectReachable({ 保存の結果: saved });
            await expectNoPageScroll(page);

            // ログインを確かめ直している間も、書きかけの名前と部品の位置を変えない
            const input = page.getByRole("textbox", { name: "ユーザー名" });
            const reload = page.getByRole("button", { name: "再読み込み" });
            await input.fill("編集中");
            let respond = () => {};
            const waiting = new Promise<void>((resolve) => {
                respond = resolve;
            });
            await page.route("**/api/auth/session", async (route) => {
                await waiting;
                await route.fallback();
            });
            await expectStill(controls, async () => {
                await reload.click();
                await expect(reload).toHaveAttribute("aria-disabled", "true");
            });
            await expect(input).toHaveValue("編集中");
            respond();
            await expect(reload).toHaveAttribute("aria-disabled", "false");
            await expect(reload).toBeFocused();
            await expect(input).toHaveValue("編集中");
        });

        test(`設定の同期が止まっても、画面が縦に伸びず、理由と再確認が見える ${size}`, async ({
            page,
        }) => {
            await signIn(page, 401);
            await page.goto(NO_PAGE);
            const notice = page.locator("header").getByRole("button", { name: "同期エラー" });
            await notice.waitFor();
            await expectNoPageScroll(page);
            const controls = await visibleControls(page.locator("body"));
            await expectReachable(controls);
            const retry = page.getByRole("button", { name: "再確認" });
            await expectStill(controls, async () => {
                await notice.click();
                await retry.waitFor();
            });
            await expectReachable({ 再確認: retry });
            await expectNoPageScroll(page);

            let respond = () => {};
            const waiting = new Promise<void>((resolve) => {
                respond = resolve;
            });
            await page.route("**/api/user/settings**", async (route) => {
                await waiting;
                await route.fulfill({ status: 500, json: { error: "INTERNAL_ERROR" } });
            });
            await retry.click();
            await expect(page.getByRole("button", { name: "確認中..." })).toBeFocused();
            await expect(notice).toBeVisible();
            respond();
            await expect(retry).toBeFocused();
            await expect(page.getByRole("dialog")).toContainText("設定を同期できませんでした");
        });

        test(`犬の鳴き声は一覧の中だけを送り、録音を替えても切り替えが動かない ${size}`, async ({
            page,
        }) => {
            await page.goto("/dog-sounds");
            await expect(page.getByRole("alert")).toHaveCount(0);
            const tabs = page.getByRole("tab");
            await expect(tabs).toHaveCount(4);
            const targets = Object.fromEntries(
                (await tabs.all()).map((tab, index) => [`録音 ${index + 1}`, tab]),
            );
            await expectReachable(targets);
            await expectNoPageScroll(page);
            await expectStill(targets, async () => {
                await tabs.last().click();
                await expect(page.locator("[data-sound]")).toHaveCount(31);
            });
            await expectNoPageScroll(page);
            const list = page.getByRole("tabpanel");
            if (size in PC_SIZES) {
                await expectReachable(await visibleControls(list));
            } else {
                const last = list.getByRole("button").last();
                await last.scrollIntoViewIfNeeded();
                await expectReachable({ ...targets, 最後の声: last });
            }
        });
    });
}

for (const [size, viewport] of Object.entries(PHONE_SIZES)) {
    test(`帯の部品は、中心から 19px 離れた所を押しても効く ${size}`, async ({ page }) => {
        await page.setViewportSize(viewport);
        await page.goto(NO_PAGE);
        const header = page.locator("header");
        for (const target of [
            menuButton(page),
            header.getByRole("button", { name: /Language/ }),
            header.getByRole("link", { name: "ログイン" }),
        ]) {
            const missed = await target.evaluate((element) => {
                const { left, top, width, height } = element.getBoundingClientRect();
                const [x, y] = [left + width / 2, top + height / 2];
                return [
                    [-19, 0],
                    [19, 0],
                    [0, -19],
                    [0, 19],
                ].filter(([dx, dy]) => {
                    const hit = document.elementFromPoint(x + dx, y + dy);
                    return !hit || !element.contains(hit);
                });
            });
            expect
                .soft(missed, `${await target.getAttribute("aria-label")} に当たらない所`)
                .toEqual([]);
        }
    });
}

for (const [size, viewport] of Object.entries({
    "390": SIZES.short,
    "landscape-812": LANDSCAPE_SIZES["landscape-812"],
})) {
    for (const locale of LOCALES) {
        test(`見つからないルームで、帯のパンくずが切れない ${locale} ${size}`, async ({ page }) => {
            await page.setViewportSize(viewport);
            await page.goto(localizePath(ROOM, locale));
            await page.locator("main h1").waitFor();
            const crumbs = page.locator("header nav").first();
            await expect(crumbs.locator('a[href$="/online"]')).toBeVisible();
            expect(await clippedText(crumbs.locator("a, span"))).toEqual([]);
        });
    }
}

for (const [size, viewport] of Object.entries({
    "360": SIZES.android,
    "375": SIZES.sp,
    "390": SIZES.short,
    tablet: { width: 768, height: 1024 },
    "landscape-812": LANDSCAPE_SIZES["landscape-812"],
})) {
    for (const locale of LOCALES) {
        test(`ログインの前も後も、設定の同期が止まっても、帯の現在地が切れない ${locale} ${size}`, async ({
            page,
        }) => {
            await page.setViewportSize(viewport);
            const header = page.locator("header");
            const crumbs = header.locator("nav").first();
            const expectWhole = async (path: string) => {
                await expect(crumbs.locator("[title]").last()).toBeVisible();
                expect.soft(await clippedText(crumbs.locator("a, span")), path).toEqual([]);
            };
            const paths = ["/online", "/studies", "/online/create", "/studies/new"];
            for (const path of paths) {
                await page.goto(localizePath(path, locale));
                await header.locator("a[href*='/auth']").waitFor();
                await expectWhole(path);
            }
            await signIn(page, 200);
            for (const path of paths) {
                await page.goto(localizePath(path, locale));
                await header.getByRole("link", { name: "layout-user" }).waitFor();
                await expectWhole(path);
            }
            await signIn(page, 401);
            for (const path of ["/online", "/studies"]) {
                await page.goto(localizePath(path, locale));
                await header
                    .getByRole("button", { name: /同期エラー|Sync error|同步错误|同步錯誤/ })
                    .waitFor();
                await expectWhole(path);
            }
        });
    }
}

for (const [size, viewport] of Object.entries({
    "360": SIZES.android,
    laptop: SIZES.laptop,
    "landscape-812": LANDSCAPE_SIZES["landscape-812"],
})) {
    for (const locale of LOCALES) {
        test(`犬の鳴き声の録音の番号と声の名前が切れない ${locale} ${size}`, async ({ page }) => {
            await page.setViewportSize(viewport);
            await page.goto(localizePath("/dog-sounds", locale));
            const tabs = page.getByRole("tab");
            await expect(tabs).toHaveText(["1", "2", "3", "4"]);
            expect(await clippedText(tabs)).toEqual([]);
            expect(await clippedText(page.locator("#dog-sounds-tablist-label"))).toEqual([]);
            expect(await clippedText(page.locator("header nav a, header nav span"))).toEqual([]);
            for (const tab of await tabs.all()) {
                await tab.click();
                expect(await clippedText(page.locator("[data-sound] *"))).toEqual([]);
                if (size === "laptop") {
                    await expectReachable(await visibleControls(page.getByRole("tabpanel")));
                }
            }
        });
    }
}

for (const [size, viewport] of Object.entries({ laptop: SIZES.laptop, sp: SIZES.sp })) {
    test(`圏外で開けなかった画面は、通信が戻ると動かずに再読み込みを押せるようになる ${size}`, async ({
        page,
    }) => {
        await page.setViewportSize(viewport);
        await page.goto(NO_PAGE);
        await page.getByRole("heading", { name: "ページが見つかりません" }).waitFor();
        await page.route(/\/StudiesPage[^/]*$/, (route) => route.abort());
        await setOffline(page, true);
        const menu = await openMenu(page);
        await menu.getByRole("link", { name: "研究ノート" }).click();
        const heading = page.getByRole("heading", { name: "読み込みエラー" });
        await heading.waitFor();
        await expect(page.getByText("オフラインです")).toBeVisible();
        const reload = page.getByRole("button", { name: "再読み込み" });
        await expect(reload).toBeDisabled();
        await expect(page.getByRole("dialog")).toHaveCount(0);
        await expectStill({ 見出し: heading, 再読み込み: reload }, async () => {
            await setOffline(page, false);
            await expect(reload).toBeEnabled();
        });
        await page.unroute(/\/StudiesPage[^/]*$/);
        await reload.click();
        await page.getByRole("heading", { name: "研究ノート", exact: true }).waitFor();
    });
}

test("つながっているのに圏外と答え続けるブラウザでも、エラー画面の再読み込みを押せる", async ({
    page,
}) => {
    await page.addInitScript(() =>
        Object.defineProperty(navigator, "onLine", { get: () => false }),
    );
    await page.goto(NO_PAGE);
    await page.getByRole("heading", { name: "ページが見つかりません" }).waitFor();
    await page.route(/\/StudiesPage[^/]*$/, (route) => route.abort());
    const menu = await openMenu(page);
    await menu.getByRole("link", { name: "研究ノート" }).click();
    await page.getByRole("heading", { name: "読み込みエラー" }).waitFor();
    await expect(page.getByText("オフラインです")).toBeHidden();
    await page.unroute(/\/StudiesPage[^/]*$/);
    await page.getByRole("button", { name: "再読み込み" }).click();
    await page.getByRole("heading", { name: "研究ノート", exact: true }).waitFor();
});
