import { expect, type Locator, type Page, type Route, test } from "@playwright/test";
import { LOCALES, type Locale, localizePath } from "@shogi/i18n";
import { dragByMouse, dragByTouch } from "./layout-drag";
import {
    expectNoPageScroll,
    expectReachable,
    expectStill,
    LANDSCAPE_SIZES,
    SIZES,
} from "./layout-fit";
import { installLayoutHooks, routeApi } from "./layout-setup";

installLayoutHooks();

const clock = (byoyomiMs: number, enabled = true) => ({
    mainMs: 0,
    byoyomiMs,
    incrementMs: 0,
    enabled,
});
const NO_NNUE = { presetKey: null, nnueId: null };
const both = <T>(value: T) => ({ sente: value, gote: value });

/** 端末に残した、指しかけの対局 */
const UNFINISHED_GAME = {
    id: "layout-unfinished",
    startedAt: 1_765_000_000_000,
    startSfen: "startpos",
    moves: [{ usi: "7g7f" }, { usi: "3c3d" }],
    startPly: 0,
    sides: { sente: { role: "human" }, gote: { role: "engine", engineId: "wasm" } },
    players: { sente: "あなた", gote: "RAMU" },
    nnue: both(NO_NNUE),
    timeSettings: { sente: clock(10_000, false), gote: clock(3_000) },
    searchLimits: both({ kind: "clock" }),
    engineThreads: both(0),
    clocks: both({ mainMs: 0, byoyomiMs: 10_000 }),
    hintCount: 0,
    result: null,
};

const RAMU = "preset:ramu";
const COCO = "preset:coco";
const SIMPLE_AI = "material";

// 言語によらず同じ部品を指すため、文言でなく id と並びで選ぶ。
const setupParts = (page: Page) => {
    const section = page.locator("section[aria-labelledby='play-setup-heading']");
    const field = (id: string) => section.locator(`#play-setup-${id}`);
    const kinds = section.locator("fieldset").first().getByRole("button");
    return {
        section,
        advanced: section.locator("button[aria-haspopup='dialog']:not([aria-label])"),
        kinds: {
            vsAi: kinds.nth(0),
            humans: kinds.nth(1),
            aiVsAi: kinds.nth(2),
        },
        times: section.locator("fieldset").last().locator("button[aria-pressed]"),
        opponent: field("opponent"),
        aiTime: field("ai-time"),
        level: field("level"),
        startPosition: field("start-position"),
        senteAi: field("ai-sente"),
        goteAi: field("ai-gote"),
        start: section.locator("button[aria-busy]"),
        quickStart: section.locator("button.underline"),
        resume: page.locator("[data-usage-action='play.resume_saved']"),
    };
};

async function openSetup(
    page: Page,
    baseURL: string | undefined,
    { locale = "ja", unfinished }: { locale?: Locale; unfinished?: typeof UNFINISHED_GAME } = {},
) {
    const url = baseURL ?? "";
    await page.context().addCookies([{ name: "ramu_locale", value: locale, url }]);
    await routeApi(page, url);
    if (unfinished) {
        await page.addInitScript((record) => {
            window.localStorage.setItem(
                `ramu-local-game:${record.id}`,
                JSON.stringify({ v: 1, record, updatedAt: record.startedAt }),
            );
        }, unfinished);
    }
    // ダイアログの開く動きの途中の場所を比べない。
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(localizePath("/play", locale));
    const setup = setupParts(page);
    await expect(setup.start).toHaveAttribute("aria-busy", "false", { timeout: 40_000 });
    await expect(setup.opponent.locator(`option[value='${RAMU}']`)).toBeAttached();
    await page.evaluate(() => document.fonts.ready);
    return setup;
}

type Setup = ReturnType<typeof setupParts>;

async function chooseTime(page: Page, setup: Setup, minutes: string, seconds: string) {
    await setup.times.last().click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("textbox").nth(0).fill(minutes);
    await dialog.getByRole("textbox").nth(1).fill(seconds);
    await dialog.locator("button[type='submit']").click();
    await expect(dialog).toHaveCount(0);
    // 札に入らない長さは「指定」とだけ出て、値は読み上げの名前にある。
    await expect(setup.times.last()).toHaveAccessibleName(
        new RegExp(minutes === "0" ? seconds : minutes),
    );
}

const closeDialogs = (page: Page) =>
    expect(async () => {
        await page.keyboard.press("Escape");
        await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 500 });
    }).toPass();

/** パス権を使うにして、先手・後手の回数を初めの 2 回から増減する。 */
async function enablePassRights(page: Page, setup: Setup, change = { sente: 0, gote: 0 }) {
    await setup.advanced.click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("tab").nth(2).click();
    const steps = dialog.locator("[role='tabpanel']:not(.invisible) button[aria-label]");
    await dialog.getByRole("switch").click();
    for (const [first, by] of [
        [0, change.sente],
        [2, change.gote],
    ]) {
        for (let i = 0; i < Math.abs(by); i++) await steps.nth(by < 0 ? first : first + 1).click();
    }
    await closeDialogs(page);
}

/** 選択欄と選択肢の文字が、枠の中で切れていないことを確かめる。 */
async function expectNoClippedText(setup: Setup) {
    const clipped = await setup.section.evaluate((section) => {
        const context = document.createElement("canvas").getContext("2d");
        return [
            ...section.querySelectorAll<HTMLElement>(
                "select, button[aria-pressed], button.underline, label, label > span:first-child",
            ),
        ]
            .filter((element) => element.checkVisibility())
            .filter((element) => {
                // 項目名は、右の欄との余白（狭い画面で 4px）へは出てよい。
                if (element.matches("label, label > span")) {
                    return element.scrollWidth > element.clientWidth + 3;
                }
                // リンクは、押せる範囲を文字の上下へ広げている。
                if (element.classList.contains("underline")) {
                    return element.scrollWidth > element.clientWidth;
                }
                if (!(element instanceof HTMLSelectElement) || !context) {
                    return (
                        element.scrollWidth > element.clientWidth ||
                        element.scrollHeight > element.clientHeight
                    );
                }
                const style = getComputedStyle(element);
                context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
                const text = element.selectedOptions[0]?.text ?? "";
                const room =
                    element.clientWidth -
                    Number.parseFloat(style.paddingLeft) -
                    Number.parseFloat(style.paddingRight);
                return context.measureText(text).width > room + 1;
            })
            .map((element) =>
                element instanceof HTMLSelectElement
                    ? element.selectedOptions[0]?.text
                    : element.textContent,
            );
    });
    expect.soft(clipped, "切れている文字").toEqual([]);
}

for (const locale of LOCALES) {
    for (const [size, viewport] of Object.entries({ ...SIZES, ...LANDSCAPE_SIZES })) {
        test(`時間をどう選んでも、すぐに対局開始を押せて何も動かない ${locale} ${size}`, async ({
            page,
            baseURL,
        }) => {
            test.setTimeout(120_000);
            await page.setViewportSize(viewport);
            const setup = await openSetup(page, baseURL, { locale });
            // 「分・秒を決める」の札を、指定した時間の札にしておく。
            await chooseTime(page, setup, "7", "45");
            const targets = {
                対局開始: setup.start,
                詳細設定: setup.advanced,
                組み合わせ: setup.kinds.vsAi,
                時間の指定: setup.times.last(),
            };
            const expectStartable = async () => {
                await expect(setup.start).toBeEnabled();
                await expectReachable(targets);
                await expectNoClippedText(setup);
            };
            const chooseEveryTime = async () => {
                const presets = (await setup.times.count()) - 1;
                expect(presets).toBeGreaterThan(1);
                for (let i = 0; i < presets; i++) {
                    await setup.times.nth(i).click();
                    await expect(setup.times.nth(i)).toHaveAttribute("aria-pressed", "true");
                    await expect(setup.start).toBeEnabled();
                }
                const dialog = page.getByRole("dialog");
                for (const [rule, minutes, seconds] of [
                    [0, "0", "30"],
                    [0, "10", "0"],
                    [1, "10", "5"],
                    [1, "0", "5"],
                    // 札に書くと 3 行になるか、枠からはみ出す長さ。
                    [0, "15", "100"],
                    [0, "1440", "86400"],
                    [1, "0", "0"],
                ] as const) {
                    await setup.times.last().click();
                    await dialog.locator("button[aria-pressed]").nth(rule).click();
                    await dialog.getByRole("textbox").nth(0).fill(minutes);
                    await dialog.getByRole("textbox").nth(1).fill(seconds);
                    await dialog.locator("button[type='submit']").click();
                    await expect(dialog).toHaveCount(0);
                    await expectStartable();
                }
                // 全部 0 は、無制限を選んだのと同じに見える。
                await expect(setup.times.last()).toHaveAttribute("aria-pressed", "false");
            };

            await expectStill({ ...targets, 考慮時間: setup.aiTime }, async () => {
                await chooseEveryTime();
                // 自分の時間を決めておくと、「自分と同じ」も選べる。
                await setup.times.nth(1).click();
                // 時間や読む量を打つダイアログを開く項目は除く。
                const values = await setup.aiTime
                    .locator("option:not([value^='custom'])")
                    .evaluateAll((options) => options.map((o) => (o as HTMLOptionElement).value));
                expect(values.length).toBeGreaterThan(3);
                for (const value of values) {
                    await setup.aiTime.selectOption(value);
                    await expect(setup.start).toBeEnabled();
                }
            });
            await setup.kinds.humans.click();
            await expectStill(targets, chooseEveryTime);
        });
    }
}

/** 盤を隣に置けない幅の低い窓と、右下の部品が欄に重なりやすい幅の窓 */
const WINDOWS = {
    "window-960": { width: 960, height: 650 },
    "window-1000": { width: 1000, height: 650 },
    "window-1024": { width: 1024, height: 768 },
} as const;
const setupSizes = { ...SIZES, ...LANDSCAPE_SIZES, ...WINDOWS };

for (const locale of LOCALES) {
    for (const [size, viewport] of Object.entries(setupSizes)) {
        test(`対局の設定は、行が一番増えても送らずに全部届く ${locale} ${size}`, async ({
            page,
            baseURL,
        }) => {
            await page.setViewportSize(viewport);
            const setup = await openSetup(page, baseURL, { locale, unfinished: UNFINISHED_GAME });
            const common = {
                対局開始: setup.start,
                続きから指す: setup.resume,
                詳細設定: setup.advanced,
                組み合わせ: setup.kinds.vsAi,
                開始局面: setup.startPosition,
            };
            const settled = async (targets: Parameters<typeof expectReachable>[0]) => {
                await expectNoPageScroll(page);
                await expectReachable({ ...common, ...targets });
                await expectNoClippedText(setup);
            };
            const vsAi = {
                相手: setup.opponent,
                考慮時間: setup.aiTime,
                強さ: setup.level,
                時間の指定: setup.times.last(),
            };
            await setup.opponent.selectOption(RAMU);
            await setup.quickStart.waitFor();
            await settled({ ...vsAi, 簡易AIと指す: setup.quickStart });

            // 相手・時間・開始局面・パス権を替えても、ほかの行と開始ボタンは動かない。
            const rows = { ...common, ...vsAi };
            await expectStill(rows, async () => {
                await setup.opponent.selectOption(SIMPLE_AI);
                await expect(setup.quickStart).toHaveCount(0);
            });
            await expectStill(rows, () => setup.opponent.selectOption(RAMU));
            await expectStill(rows, () => chooseTime(page, setup, "15", "30"));
            await expectStill(rows, () => chooseTime(page, setup, "999", "60"));
            await expectStill(rows, () => setup.startPosition.selectOption({ index: 3 }));
            await expectStill(rows, () => enablePassRights(page, setup, { sente: 8, gote: 8 }));
            await settled({ ...vsAi, 簡易AIと指す: setup.quickStart });
            const summary = setup.section.locator("h1 + span:not(.ml-auto)");
            if (await summary.count()) {
                const overflow = await summary.evaluate((e) => e.scrollWidth - e.clientWidth);
                expect.soft(overflow, "隣のボタンへ重なるパス権の回数").toBeLessThanOrEqual(0);
            }

            await setup.kinds.humans.click();
            await settled({ 時間の指定: setup.times.last() });

            await setup.kinds.aiVsAi.click();
            const ais = { 先手のAI: setup.senteAi, 後手のAI: setup.goteAi };
            await setup.senteAi.selectOption(COCO);
            await setup.goteAi.selectOption(RAMU);
            await expect(setup.section).toContainText("COCO");
            await settled(ais);
            await expectStill({ ...common, ...ais }, async () => {
                await setup.senteAi.selectOption(SIMPLE_AI);
                await setup.goteAi.selectOption(SIMPLE_AI);
            });
        });
    }
}

for (const locale of LOCALES) {
    for (const size of ["pc", "se", "small", "landscape-667"] as const) {
        test(`時間の指定で決まりを替えても、入力欄と決定が動かない ${locale} ${size}`, async ({
            page,
            baseURL,
        }) => {
            await page.setViewportSize({ ...SIZES, ...LANDSCAPE_SIZES }[size]);
            const setup = await openSetup(page, baseURL, { locale });
            await setup.times.last().click();
            const dialog = page.getByRole("dialog");
            const rules = dialog.locator("button[aria-pressed]");
            const targets = {
                秒読み: rules.nth(0),
                加算: rules.nth(1),
                分: dialog.getByRole("textbox").nth(0),
                秒: dialog.getByRole("textbox").nth(1),
                決定: dialog.locator("button[type='submit']"),
            };
            await expectReachable(targets);
            for (const [minutes, seconds] of [
                ["10", "30"],
                ["0", "0"],
                ["1440", "86400"],
            ]) {
                await targets.分.fill(minutes);
                await targets.秒.fill(seconds);
                await expectStill(targets, async () => {
                    await rules.nth(1).click();
                    await expect(rules.nth(1)).toHaveAttribute("aria-pressed", "true");
                });
                await expectStill(targets, () => rules.nth(0).click());
            }
        });
    }
}

for (const locale of LOCALES) {
    for (const size of [
        "pc",
        "pc-low",
        "hd",
        "laptop",
        "sp",
        "short",
        "se",
        "android",
        "small",
        "landscape-667",
        "landscape-740",
        "landscape-812",
    ] as const) {
        test(`詳細設定は、どのタブも送らずに届き、タブを替えても動かない ${locale} ${size}`, async ({
            page,
            baseURL,
        }) => {
            await page.setViewportSize(
                { ...SIZES, ...LANDSCAPE_SIZES, "pc-low": { width: 1280, height: 600 } }[size],
            );
            const setup = await openSetup(page, baseURL, { locale });
            await setup.advanced.click();
            const dialog = page.getByRole("dialog");
            const tabs = dialog.getByRole("tab");
            const still = {
                先手: tabs.nth(0),
                盤の表示: tabs.nth(3),
                閉じる: dialog.locator("button:text-matches('^(閉じる|Close|关闭|關閉)$')"),
                対局開始: dialog.locator("button[aria-busy]"),
            };
            await expect(still.対局開始).toBeEnabled();
            for (let index = 0; index < 4; index++) {
                await expectStill(still, () => tabs.nth(index).click());
                const panel = dialog.locator("[role='tabpanel']:not(.invisible)");
                const controls = await panel.locator("button, input, select").all();
                expect(controls.length).toBeGreaterThan(3);
                await expectReachable({
                    ...still,
                    ...Object.fromEntries(controls.map((control, i) => [`${index}-${i}`, control])),
                });
            }

            // パス権は同じタブの中で変えられ、使うにしても、どの行も動かない。
            await tabs.nth(2).click();
            const panel = dialog.locator("[role='tabpanel']:not(.invisible)");
            const toggle = panel.getByRole("switch");
            const steps = panel.locator("button[aria-label]");
            await expect(steps).toHaveCount(4);
            await expect(steps.first()).toBeDisabled();
            const rows = {
                ...still,
                パス権: toggle,
                ...Object.fromEntries((await steps.all()).map((step, i) => [`回数 ${i}`, step])),
                説明: panel.locator("p"),
                次の行: panel.locator("select"),
            };
            await expectStill(rows, async () => {
                await toggle.click();
                for (let i = 0; i < 8; i++) await steps.nth(3).click();
                await expect(steps.nth(3)).toBeDisabled();
            });
            await expectReachable(rows);
            await expectWholeText({ パス権の行: steps.first().locator("xpath=../../..") });
        });
    }
}

for (const size of ["laptop", "se", "landscape-812"] as const) {
    test(`詳細設定のどのタブからでも、そのまま対局を始められる ${size}`, async ({
        page,
        baseURL,
    }) => {
        test.setTimeout(180_000);
        await page.setViewportSize({ ...SIZES, ...LANDSCAPE_SIZES }[size]);
        for (let index = 0; index < 4; index++) {
            await test.step(`${index + 1} 番目のタブ`, async () => {
                const setup = await openSetup(page, baseURL);
                await setup.opponent.selectOption(SIMPLE_AI);
                await setup.advanced.click();
                const dialog = page.getByRole("dialog");
                await dialog.getByRole("tab").nth(index).click();
                await dialog.locator("button[aria-busy]").click();
                await expect(dialog).toHaveCount(0);
                const match = matchParts(page);
                await expect(match.pause).toBeEnabled({ timeout: 40_000 });
                await expect(setup.section).toHaveCount(0);
            });
        }
    });
}

for (const locale of LOCALES) {
    test(`高さ 600px の窓でも、対局の設定が 1 画面に収まる ${locale}`, async ({
        page,
        baseURL,
    }) => {
        await page.setViewportSize({ width: 1280, height: 600 });
        const setup = await openSetup(page, baseURL, { locale });
        await expect(setup.quickStart).toBeVisible();
        await expectNoPageScroll(page);
        await expectReachable({ 対局開始: setup.start, 簡易AI: setup.quickStart });
    });

    for (const size of ["pc", "se", "small"] as const) {
        test(`始められない局面なら、詳細設定でもその理由を読んで平手で始められる ${locale} ${size}`, async ({
            page,
            baseURL,
        }) => {
            await page.setViewportSize(SIZES[size]);
            const setup = await openSetup(page, baseURL, { locale });
            await page.evaluate(() =>
                window.sessionStorage.setItem(
                    "ramu_review_kifu",
                    JSON.stringify({ sfen: "4k4/9/4P4/9/9/9/9/9/9 b G 1", moves: [] }),
                ),
            );
            await page.reload();
            await expect(setup.start).toHaveAttribute("aria-describedby", /./, { timeout: 40_000 });
            await setup.opponent.selectOption(SIMPLE_AI);
            await setup.advanced.click();
            const dialog = page.getByRole("dialog");
            const start = dialog.locator("button[aria-busy]");
            const reason = dialog.locator(`[id="${await start.getAttribute("aria-describedby")}"]`);
            await expect(reason).toHaveText(/\S/);
            await expectReachable({ 理由: reason, 対局開始: start });
            await expectWholeText({ 対局開始: start });
            await start.click();
            await expect(matchParts(page).pause).toBeEnabled({ timeout: 40_000 });
        });
    }
}

for (const size of ["pc", "se", "landscape-667"] as const) {
    const stopManifest = (page: Page, answer: (route: Route) => unknown) =>
        page.route(/\/manifest\.json/, answer);

    test(`AI の一覧を取得できなければ、知らせから簡易 AI に替えて始められる ${size}`, async ({
        page,
        baseURL,
    }) => {
        await page.setViewportSize({ ...SIZES, ...LANDSCAPE_SIZES }[size]);
        const setup = await openSetup(page, baseURL);
        await stopManifest(page, (route) => route.abort());
        await setup.start.click();
        const simple = setup.section.locator("[role='alert'] + button");
        await expectReachable({ 簡易AIにして始める: simple });
        await simple.click();
        await expect(matchParts(page).pause).toBeEnabled({ timeout: 40_000 });
    });

    test(`AI の一覧の取得が応答しなければ、準備をやめて設定に戻れる ${size}`, async ({
        page,
        baseURL,
    }) => {
        await page.setViewportSize({ ...SIZES, ...LANDSCAPE_SIZES }[size]);
        const setup = await openSetup(page, baseURL);
        await stopManifest(page, () => {});
        // 2 回目は、やめた知らせが出ている所から始め直す。
        for (let attempt = 0; attempt < 2; attempt++) {
            await expectStill({ 対局開始: setup.start, 相手: setup.opponent }, async () => {
                await setup.start.click();
                await expect(setup.start).toHaveAttribute("aria-busy", "true");
                const cancel = setup.section.getByRole("button", { name: "準備をやめる" });
                await expectReachable({ 準備をやめる: cancel });
                await cancel.click();
                await expect(setup.start).toBeEnabled();
            });
        }
        await setup.section.locator("[role='status'] + button").click();
        await expect(matchParts(page).pause).toBeEnabled({ timeout: 40_000 });
    });
}

for (const locale of ["ja", "en"] as const) {
    for (const size of ["pc", "laptop", "se", "small", "landscape-812", "landscape-667"] as const) {
        for (const kind of ["vsAi", "aiVsAi"] as const) {
            test(`AI のダウンロードに失敗しても、その場で簡易 AI に替えて始められる ${kind} ${locale} ${size}`, async ({
                page,
                baseURL,
            }) => {
                test.setTimeout(120_000);
                await page.setViewportSize({ ...SIZES, ...LANDSCAPE_SIZES }[size]);
                const setup = await openSetup(page, baseURL, { locale });
                await page.route(/\/nnue\/files\/[^/]+\.bin/, (route) => route.abort());
                await setup.kinds[kind].click();
                if (kind === "aiVsAi") {
                    await setup.senteAi.selectOption(COCO);
                    await setup.goteAi.selectOption(RAMU);
                } else {
                    await setup.opponent.selectOption(RAMU);
                }
                await setup.start.click();
                const dialog = page.getByRole("dialog");
                const buttons = dialog.getByRole("button");
                const targets = {
                    閉じる: buttons.nth(0),
                    ダウンロード: buttons.nth(1),
                    簡易AIにして始める: buttons.nth(2),
                };
                await expectReachable(targets);
                await expectStill(targets, async () => {
                    await targets.ダウンロード.click();
                    await expect(dialog.getByRole("alert")).toBeVisible({ timeout: 40_000 });
                });
                await expectReachable(targets);
                await targets.簡易AIにして始める.click();
                await expect(dialog).toHaveCount(0);
                await expect(matchParts(page).pause).toBeEnabled({ timeout: 40_000 });
            });
        }
    }

    for (const size of ["pc", "se", "small", "landscape-667", "keyboard"] as const) {
        test(`時間と読む量の指定は、打ちかけでも中身だけを送り、決定がいつも見える ${locale} ${size}`, async ({
            page,
            baseURL,
        }) => {
            const viewport = {
                ...SIZES,
                ...LANDSCAPE_SIZES,
                keyboard: { width: 667, height: 210 },
            };
            await page.setViewportSize(viewport[size]);
            const setup = await openSetup(page, baseURL, { locale });
            const dialog = page.getByRole("dialog");
            for (const value of ["custom", "custom-nodes", "custom-depth"]) {
                await setup.aiTime.selectOption(value);
                const targets = {
                    題: dialog.getByRole("heading"),
                    決定: dialog.locator("button[type='submit']"),
                };
                await expectReachable(targets);
                await expectStill(targets, async () => {
                    await dialog.getByRole("textbox").last().fill("");
                    await expect(dialog.getByRole("alert")).toBeAttached();
                });
                if (size !== "keyboard") {
                    await expectReachable({ 理由: dialog.getByRole("alert") });
                }
                await targets.決定.click();
                await expect(dialog.getByRole("textbox").last()).toBeFocused();
                await expectReachable(targets);
                await closeDialogs(page);
            }
        });
    }
}

test("英語のスマホで、始めた直後の札の「Start position」が切れない small", async ({
    page,
    baseURL,
}) => {
    await page.setViewportSize(SIZES.small);
    const setup = await openSetup(page, baseURL, { locale: "en" });
    await setup.opponent.selectOption(SIMPLE_AI);
    await setup.start.click();
    const label = page.getByText("Start position", { exact: true }).locator("visible=true").first();
    await label.waitFor({ timeout: 40_000 });
    await expectReachable({ 開始局面の札: label });
    expect(await label.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
        true,
    );
});

// 言語によらず同じ部品を指すため、文言でなく印と並びで選ぶ。
const matchParts = (page: Page) => {
    const action = (name: string) =>
        page.locator(`[data-usage-action='play.${name}']`).locator("visible=true").first();
    const pause = action("pause");
    const resume = action("resume");
    return {
        square: (name: string) =>
            page.locator(`[data-square='${name}']`).locator("visible=true").first(),
        undo: action("undo"),
        hint: page
            .getByRole("button", { name: /^(ヒント(を見る)?|(Show h|H)int|(查看)?提示)$/ })
            .locator("visible=true"),
        stopHint: page
            .getByRole("button", { name: /^(読みを止める|Stop search|停止搜[索尋])$/ })
            .locator("visible=true"),
        continueHint: page
            .getByRole("button", { name: /^(続けて読む|Search deeper|继续搜索|繼續搜尋)$/ })
            .locator("visible=true"),
        // スマホは盤の下の 1 行、PC は候補の一覧の先頭。
        hintLine: page
            .getByRole("button", { name: /^(ヒントの候補と|View hint moves|查看提示候)/ })
            .locator("visible=true"),
        pause,
        resume,
        // 対局中は「投了」、一時停止中は「対局をやめる」。どちらも操作の行の右端にある。
        last: pause.or(resume).locator("xpath=..").getByRole("button").last(),
        turn: page.locator("output").locator("visible=true").first(),
        flip: action("flip_board"),
        reading: page.getByRole("button", { name: /(深さ|[Dd]epth|深度) ?\d+/ }),
        record: page
            .locator("section")
            .filter({ has: page.locator("ol [aria-current='true']") })
            .locator("visible=true")
            .last(),
        currentMove: page.locator("ol [aria-current='true']").locator("visible=true").last(),
        rematch: action("rematch"),
        openStudy: action("open_study"),
        reopenResult: action("reopen_result"),
        changeSettings: action("change_settings"),
    };
};
type Match = ReturnType<typeof matchParts>;

const minutes = (count: number) => ({
    mainMs: count * 60_000,
    byoyomiMs: 30_000,
    incrementMs: 0,
    enabled: true,
});
/** 指した手の読み。AI の手に付ける */
const searched = (usi: string, scoreCp: number) => ({
    usi,
    elapsedMs: 3_200,
    search: { depth: 14, seldepth: 20, nodes: 1_520_000, nps: 1_310_000, scoreCp, threads: 4 },
});
/** あなた (先手・10 分) 対 簡易 AI の、評価の分かれ目がある 8 手目までの対局 */
const VS_AI_GAME = {
    ...UNFINISHED_GAME,
    moves: [
        { usi: "7g7f" },
        searched("3c3d", 40),
        { usi: "2g2f" },
        searched("8c8d", 70),
        { usi: "2f2e" },
        searched("8d8e", 1650),
        { usi: "8h7g" },
        searched("3d3e", 1900),
    ],
    players: { sente: "あなた", gote: "簡易AI" },
    timeSettings: { sente: minutes(10), gote: clock(1_000) },
    clocks: {
        sente: { mainMs: 580_000, byoyomiMs: 30_000 },
        gote: { mainMs: 0, byoyomiMs: 1_000 },
    },
    hintCount: 2,
};
/** 簡易 AI 同士の、評価の分かれ目があり、次の 1 手で詰んで終わる対局 */
const AI_VS_AI_GAME = {
    ...VS_AI_GAME,
    startSfen: "r7k/9/7G1/9/9/9/9/9/4K4 b 2G 1",
    moves: [
        searched("5i5h", 60),
        searched("9a8a", 40),
        searched("5h5i", 90),
        searched("8a7a", 1650),
        searched("5i4i", 1700),
        searched("7a6a", 1900),
    ],
    sides: both({ role: "engine", engineId: "wasm" }),
    players: both("簡易AI"),
    timeSettings: both(clock(1_000)),
    clocks: both({ mainMs: 0, byoyomiMs: 1_000 }),
    hintCount: 0,
};
/** 人 対 人の、先手が王手を受けている局面。時計は先手だけ動く */
const CHECKED_GAME = {
    ...UNFINISHED_GAME,
    moves: ["7g7f", "3c3d", "9g9f", "2b7g+"].map((usi) => ({ usi })),
    sides: both({ role: "human" }),
    players: { sente: "先手", gote: "後手" },
    timeSettings: both(minutes(10)),
    clocks: both({ mainMs: 580_000, byoyomiMs: 30_000 }),
};

async function resumeMatch(
    page: Page,
    baseURL: string | undefined,
    game: object,
    locale: Locale = "ja",
) {
    const unfinished = { ...UNFINISHED_GAME, ...game };
    const setup = await openSetup(page, baseURL, { locale, unfinished });
    await setup.resume.click();
    const match = matchParts(page);
    await expect(match.pause).toBeEnabled({ timeout: 40_000 });
    return match;
}

/** 1 行に収める手番の行・見出し・操作に、枠で切れた文字が無いことを確かめる。 */
async function expectWholeText(targets: Readonly<Record<string, Locator>>) {
    for (const [name, target] of Object.entries(targets)) {
        const cut = await target.evaluate((root) =>
            [root, ...root.querySelectorAll("*")]
                .filter((element) => element.checkVisibility() && !element.closest(".sr-only"))
                .filter((element) => {
                    const { overflowX } = getComputedStyle(element);
                    const clips = overflowX === "hidden" || element.tagName === "BUTTON";
                    return clips && element.scrollWidth > element.clientWidth + 1;
                })
                .map((element) => element.textContent),
        );
        expect.soft(cut, `${name} の切れている文字`).toEqual([]);
    }
}

/** 棋譜の一覧で、いまの手の行が見えている。一覧を送った量は整数の px に丸まるので、1px 未満の欠けは許す。 */
const expectCurrentMoveShown = (match: Match) =>
    expect(match.currentMove).toBeInViewport({ ratio: 0.95 });

/** 自分の番になるまで待つ（色で見分ける。言語によらない）。 */
const waitForMyTurn = (match: Match) =>
    expect(match.turn).toHaveClass(/text-wafuu-shu/, { timeout: 40_000 });

const resign = async (page: Page, match: Match) => {
    await match.last.click();
    await page.getByRole("alertdialog").getByRole("button").last().click();
    const dialog = page.getByRole("dialog");
    await dialog.waitFor();
    // スマートフォンでは下から滑り込むので、止まるまで待たないと、動いている途中の場所を測る。
    await dialog.evaluate((element) =>
        Promise.all(element.getAnimations().map((animation) => animation.finished)),
    );
    return dialog;
};

const matchSizes = {
    ...SIZES,
    ...LANDSCAPE_SIZES,
    wide: { width: 1920, height: 1080 },
    "window-820": { width: 820, height: 1180 },
    "window-960": WINDOWS["window-960"],
    "window-1000": WINDOWS["window-1000"],
};

/** 棋譜の一覧で、送らずに見えている手の数 */
const shownMoves = (match: Match) =>
    match.record.locator("ol > li").evaluateAll(async (rows) => {
        const ratios = await new Promise<number[]>((resolve) => {
            const observer = new IntersectionObserver((entries) => {
                observer.disconnect();
                resolve(entries.map((entry) => entry.intersectionRatio));
            });
            for (const row of rows) observer.observe(row);
        });
        return ratios.filter((ratio) => ratio > 0.95).length;
    });

for (const locale of LOCALES) {
    for (const [size, viewport] of Object.entries(matchSizes)) {
        test(`対局中から終局後まで、送らずに全部届き、盤と操作が動かない ${locale} ${size}`, async ({
            page,
            baseURL,
        }) => {
            await page.setViewportSize(viewport);
            const match = await resumeMatch(page, baseURL, VS_AI_GAME, locale);
            await waitForMyTurn(match);
            const board = { 盤の左上: match.square("9a"), 盤の右下: match.square("1i") };
            const operations = {
                待った: match.undo,
                一時停止: match.pause,
                投了: match.last,
                盤の向き: match.flip,
            };
            const landscape = size.startsWith("landscape");
            const phone = landscape || viewport.width < 768;
            const beside = !phone && viewport.width > viewport.height;
            const record: Record<string, Locator> = beside ? { 棋譜: match.record } : {};
            const settled = async (targets: Parameters<typeof expectReachable>[0]) => {
                await expectNoPageScroll(page);
                await expectReachable({ ...board, ...targets });
            };
            await settled({ ...operations, ...record, ヒント: match.hint, 読み: match.reading });
            await expectWholeText({ 手番: match.turn });

            const still = { ...board, ...operations, ...record };
            await expectStill(still, async () => {
                await match.hint.click();
                await match.stopHint.waitFor();
                await expectWholeText({ 読みを止める: match.stopHint });
                await match.stopHint.click();
                await expect(match.stopHint).toHaveCount(0);
            });
            await expectStill(still, async () => {
                await match.square("5i").click();
                await match.square("5h").click();
                await expect(match.turn).toHaveClass(/text-wafuu-sumi-light/);
                await expectWholeText({ 相手の手番: match.turn });
                await expect(match.undo).toBeEnabled();
                await waitForMyTurn(match);
            });
            if (beside || landscape) {
                await expectCurrentMoveShown(match);
            }
            await expectStill({ ...board, ...record, 盤の向き: match.flip }, async () => {
                await match.pause.click();
                await match.resume.waitFor();
                await settled({ ...record, 再開: match.resume, やめる: match.last });
                await match.resume.click();
                await match.pause.waitFor();
            });

            const dialog = await resign(page, match);
            const actions = {
                もう一局: dialog.locator("[data-usage-action='play.rematch']"),
                研究ノート: dialog.locator("[data-usage-action='play.open_study']"),
                設定を変える: dialog.locator("[data-usage-action='play.change_settings']"),
                KIF: dialog.getByRole("button", { name: /KIF/ }),
                USI: dialog.getByRole("button", { name: /USI/ }),
                盤を見る: dialog.getByRole("button").first(),
            };
            await expectReachable(actions);
            await expectStill(actions, async () => {
                await actions.USI.click();
                await expect(dialog.locator("[aria-live='polite']").last()).not.toBeEmpty();
            });

            await expectStill({ ...board, 盤の向き: match.flip }, async () => {
                await actions.盤を見る.click();
                await expect(dialog).toHaveCount(0);
            });
            // 終局後の盤は押せない（inert）ので、覆われていないかは見ない。
            await expectNoPageScroll(page);
            await expectReachable({
                ...record,
                もう一局: match.rematch,
                研究ノート: match.openStudy,
                ...(phone ? { 結果: match.reopenResult } : { 設定: match.changeSettings }),
            });
            if (beside || landscape) {
                await expectCurrentMoveShown(match);
            }
        });
    }

    for (const size of ["se", "android", "small", "landscape-667"] as const) {
        const viewport = { ...SIZES, ...LANDSCAPE_SIZES }[size];
        test(`人 対 人の王手でも、手番の行と操作の文字が切れない ${locale} ${size}`, async ({
            page,
            baseURL,
        }) => {
            await page.setViewportSize(viewport);
            const match = await resumeMatch(page, baseURL, CHECKED_GAME, locale);
            const check = match.turn.locator(".bg-wafuu-shu");
            await expectReachable({ 王手の札: check });
            await expectWholeText({
                王手の札: check,
                投了: match.last,
                ヒント: match.hint,
                // 幅 320px では時計と札を残し、手番の文を省く。
                ...(size === "small" ? {} : { 手番: match.turn }),
            });
            await expectNoPageScroll(page);

            // 王手を放置する手は、理由の知らせも切らずに出し、盤を動かさない。
            const still = { 盤の左上: match.square("9a"), 待った: match.undo, 投了: match.last };
            await expectStill(still, async () => {
                await match.square("1g").click();
                await match.square("1f").click();
                await expect(page.getByRole("alert")).toBeVisible();
            });
            await expectReachable({ 知らせ: page.getByRole("alert") });
            await expectWholeText({ 知らせ: page.getByRole("alert") });
        });

        test(`振り駒の結果とパス権があっても、手番の行と操作の文字が切れない ${locale} ${size}`, async ({
            page,
            baseURL,
        }) => {
            await page.setViewportSize(viewport);
            const setup = await openSetup(page, baseURL, { locale });
            await setup.opponent.selectOption(SIMPLE_AI);
            await setup.aiTime.selectOption({ index: 0 });
            await setup.section.locator("fieldset").nth(1).getByRole("button").nth(2).click();
            await enablePassRights(page, setup);
            // 振り駒で先手になるようにする（後手だと、相手の初手で結果の知らせが消える）。
            await page.evaluate(() => {
                Math.random = () => 0.1;
            });
            await setup.start.click();
            const match = matchParts(page);
            await waitForMyTurn(match);
            await expect(match.turn).toContainText(/[・·]/);
            await expectWholeText({ 手番: match.turn, 一時停止: match.pause, 投了: match.last });
            const tops = await match.pause
                .locator("xpath=..")
                .getByRole("button")
                .evaluateAll((buttons) => buttons.map((b) => b.getBoundingClientRect().top));
            expect(tops).toHaveLength(5);
            expect(Math.max(...tops) - Math.min(...tops)).toBeLessThan(2);
            await expectNoPageScroll(page);
        });
    }
}

for (const size of ["pc", "se", "landscape-812"] as const) {
    test(`残り時間が少なくても、パスは押したらすぐ指し、待ったで残りの回数ごと戻る ${size}`, async ({
        page,
        baseURL,
    }) => {
        await page.setViewportSize({ ...SIZES, ...LANDSCAPE_SIZES }[size]);
        const setup = await openSetup(page, baseURL);
        await setup.kinds.humans.click();
        await chooseTime(page, setup, "0", "9");
        await enablePassRights(page, setup);
        await setup.start.click();
        const match = matchParts(page);
        await expect(match.pause).toBeEnabled({ timeout: 40_000 });
        const pass = page.getByRole("button", { name: /^パス\d*$/ });
        const still = {
            盤の左上: match.square("9a"),
            待った: match.undo,
            パス: pass,
            投了: match.last,
        };
        // PC は対局者の帯、スマホは手番の側の残りをボタンに出す。
        const spent = page.getByText("パス残り1").filter({ visible: true });
        await expectReachable(still);
        await expectStill(still, async () => {
            await pass.click();
            await expect(match.turn).toContainText("後手の番");
        });
        await expect(page.getByRole("alertdialog")).toHaveCount(0);
        if (size === "pc") await expect(spent.first()).toBeVisible();
        await expectStill(still, async () => {
            await match.undo.click();
            await expect(match.turn).toContainText("先手の番");
        });
        await expect(spent).toHaveCount(0);
        if (size !== "pc") await expect(pass).toHaveText("パス2");
    });
}

for (const [size, viewport] of Object.entries({
    small: SIZES.small,
    se: SIZES.se,
    ...LANDSCAPE_SIZES,
})) {
    test(`パス権があっても、AI の読みが出た後まで相手の名前が切れない ${size}`, async ({
        page,
        baseURL,
        hasTouch,
    }) => {
        test.skip(!hasTouch, "幅がちょうどなので、スクロールバーが幅を取らないスマホで確かめる");
        await page.setViewportSize(viewport);
        const setup = await openSetup(page, baseURL);
        await setup.opponent.selectOption(SIMPLE_AI);
        await setup.aiTime.selectOption({ index: 0 });
        await enablePassRights(page, setup);
        await setup.start.click();
        const match = matchParts(page);
        await waitForMyTurn(match);
        const name = page.getByText("簡易AI", { exact: true }).locator("visible=true");
        await expectWholeText({ 名前: name });
        await page.getByRole("button", { name: /^パス\d*$/ }).click();
        await waitForMyTurn(match);
        await expect(page.getByRole("button", { name: /^パス\d*$/ })).toHaveText(/^パス1?$/);
        await expectWholeText({ 名前: name });
    });
}

for (const size of ["pc", "se"] as const) {
    test(`使うにしてから変えたパス権の回数で対局が始まり、押せないときは理由を知らせる ${size}`, async ({
        page,
        baseURL,
    }) => {
        await page.setViewportSize(SIZES[size]);
        const setup = await openSetup(page, baseURL);
        await setup.kinds.humans.click();
        await enablePassRights(page, setup, { sente: -2, gote: 1 });
        const match = matchParts(page);
        const pass = page.getByRole("button", { name: /^パス\d*$/ });
        const noRights = page.getByRole("button", { name: "パス権がありません" });
        const reason = page.getByRole("alert").filter({ hasText: "パス権がありません" });
        const bars = page.locator("span[aria-hidden]:visible", { hasText: /^パス残り\d/ });
        const expectLeft = async (sente: number, gote: number) => {
            if (size === "pc") {
                await expect(bars).toHaveText([
                    new RegExp(`パス残り${gote}`),
                    new RegExp(`パス残り${sente}`),
                ]);
            }
        };
        await expectLeft(0, 3);

        await setup.start.click();
        await expect(match.pause).toBeEnabled({ timeout: 40_000 });
        await expectLeft(0, 3);
        if (size === "se") await expect(noRights).toHaveText("パス0");
        // 押せない見た目のボタンは、指で押しても動かず、理由だけを出す。
        await expectStill({ パス: noRights, 盤: match.square("9a") }, async () => {
            await noRights.click({ force: true });
            await expect(reason).toBeVisible();
        });
        await expect(reason).toHaveCount(0);
        await expect(match.turn).toContainText("先手の番");

        await match.square("7g").click();
        await match.square("7f").click();
        await expect(match.turn).toContainText("後手の番");
        if (size === "se") await expect(pass).toHaveText("パス3");
        // 後手がパスしても先手の残りは 0 のまま。待ったで、変えた回数へ戻る。
        await pass.dblclick();
        await expect(match.turn).toContainText("先手の番");
        await expectLeft(0, 2);
        await match.undo.click();
        await expect(match.turn).toContainText("後手の番");
        await expectLeft(0, 3);
        if (size === "se") await expect(pass).toHaveText("パス3");
    });
}

for (const locale of LOCALES) {
    for (const size of ["pc", "laptop", "window-1024"] as const) {
        test(`棋譜の途中から振り駒で後手になっても、相手の手番と結果の文が切れない ${locale} ${size}`, async ({
            page,
            baseURL,
        }) => {
            await page.setViewportSize({ ...SIZES, ...WINDOWS }[size]);
            await openSetup(page, baseURL, { locale });
            await page.evaluate(() =>
                window.sessionStorage.setItem(
                    "ramu_review_kifu",
                    JSON.stringify({ sfen: "startpos", moves: ["7g7f", "3c3d"] }),
                ),
            );
            await page.reload();
            const setup = setupParts(page);
            const match = matchParts(page);
            await expect(setup.start).toHaveAttribute("aria-busy", "false", { timeout: 40_000 });
            await expect(match.square("7g")).toHaveAccessibleName(/空|[Ee]mpty/);
            await setup.opponent.selectOption(SIMPLE_AI);
            await setup.section.locator("fieldset").nth(1).getByRole("button").nth(2).click();
            await page.evaluate(() => {
                Math.random = () => 0.9;
            });
            await setup.start.click();
            await expect(match.turn).toHaveClass(/text-wafuu-sumi-light/, { timeout: 40_000 });
            await expect(match.turn).toContainText(/振り駒|[Tt]oss|振驹|振駒/);
            await expectWholeText({ 手番: match.turn });
        });
    }
}

for (const locale of LOCALES) {
    for (const size of ["short", "se", "android", "small"] as const) {
        test(`ヒントの手と評価値、読み足すボタンの文字が、盤の向きによらず切れない ${locale} ${size}`, async ({
            page,
            baseURL,
        }) => {
            await page.setViewportSize(SIZES[size]);
            const match = await resumeMatch(page, baseURL, VS_AI_GAME, locale);
            await waitForMyTurn(match);
            await match.hint.click();
            await match.hintLine.waitFor();
            await match.stopHint.click();
            const expectHintWhole = async () => {
                const cut = await match.hintLine.evaluate((line) => {
                    const items = line.children[1];
                    const { right, bottom } = items.getBoundingClientRect();
                    return [...items.children]
                        .slice(0, 2)
                        .filter((item) => {
                            const box = item.getBoundingClientRect();
                            return box.right > right + 1 || box.bottom > bottom + 1;
                        })
                        .map((item) => item.textContent);
                });
                expect.soft(cut, "ヒントの行で見えない手と評価値").toEqual([]);
                await expectWholeText({ 続けて読む: match.continueHint });
            };
            await expectHintWhole();
            await match.flip.click();
            await expectHintWhole();
            await expectNoPageScroll(page);
        });

        test(`AI 同士の対局で、手番の文が切れない ${locale} ${size}`, async ({ page, baseURL }) => {
            await page.setViewportSize(SIZES[size]);
            const thinking = { mainMs: 0, byoyomiMs: 600_000 };
            const match = await resumeMatch(
                page,
                baseURL,
                {
                    ...VS_AI_GAME,
                    sides: both({ role: "engine", engineId: "wasm" }),
                    players: { sente: "簡易AI", gote: "簡易AI" },
                    timeSettings: both({ ...thinking, incrementMs: 0, enabled: true }),
                    clocks: both(thinking),
                },
                locale,
            );
            // 読みが 2 桁の深さになると、隣の手番の文に残る幅が減る。
            await expect(match.reading.last()).toHaveText(/\d{2}/, { timeout: 40_000 });
            await expectWholeText({ 手番: match.turn, 投了: match.last });
            await expectNoPageScroll(page);
        });
    }
}

for (const locale of ["ja", "en"] as const) {
    for (const size of ["se", "small", "landscape-740", "landscape-667", "laptop"] as const) {
        const viewport = { ...SIZES, ...LANDSCAPE_SIZES }[size];
        const expectTurningPointShown = async (page: Page) => {
            const dialog = page.getByRole("dialog");
            const turningPoint = dialog.locator("[data-usage-action='play.turning_point']");
            await turningPoint.waitFor({ timeout: 40_000 });
            await expectReachable({
                分かれ目: turningPoint,
                対局の条件の1行目: dialog.locator("dl dd").first(),
                もう一局: dialog.locator("[data-usage-action='play.rematch']"),
                KIF: dialog.getByRole("button", { name: /KIF/ }),
            });
            await turningPoint.click();
            await expect(dialog).toHaveCount(0);
        };

        test(`投了した対局の結果で、分かれ目へ移るボタンが送らずに見える ${locale} ${size}`, async ({
            page,
            baseURL,
        }) => {
            await page.setViewportSize(viewport);
            await resign(page, await resumeMatch(page, baseURL, VS_AI_GAME, locale));
            await expectTurningPointShown(page);
        });

        test(`条件の行が多い AI 同士の結果でも、分かれ目へ移るボタンが送らずに見える ${locale} ${size}`, async ({
            page,
            baseURL,
        }) => {
            await page.setViewportSize(viewport);
            const unfinished = { ...UNFINISHED_GAME, ...AI_VS_AI_GAME };
            const setup = await openSetup(page, baseURL, { locale, unfinished });
            // すぐ終わるので、対局中の操作は待たない。
            await setup.resume.click();
            await expectTurningPointShown(page);
        });
    }
}

for (const size of ["pc", "laptop", "window-820"] as const) {
    test(`ヒントの候補手を 5 にしても、全部が送らずに見えて、下の棋譜は動かない ${size}`, async ({
        page,
        baseURL,
    }) => {
        await page.setViewportSize(matchSizes[size]);
        await page.addInitScript(() => window.localStorage.setItem("shogi-play-hint-multipv", "5"));
        const match = await resumeMatch(page, baseURL, VS_AI_GAME);
        await waitForMyTurn(match);
        const candidates = page.locator("ol[aria-live] > li");
        await expectStill({ 棋譜: match.record, 盤の右下: match.square("1i") }, async () => {
            await match.hint.click();
            await expect(candidates).toHaveCount(5, { timeout: 40_000 });
        });
        // 読んでいる間は候補が並べ替わり、測っている途中で要素が入れ替わる。
        await match.stopHint.click();
        await expect(match.stopHint).toHaveCount(0);
        await expect(candidates).toHaveCount(5);
        await expectReachable({ 一番目: candidates.first(), 五番目: candidates.last() });
        await expectNoPageScroll(page);
    });
}

for (const locale of LOCALES) {
    for (const size of [
        "landscape-812",
        "landscape-740",
        "landscape-667",
        "se",
        "small",
    ] as const) {
        test(`スマホでヒントの候補手を 5 にしても、全部と閉じる操作が送らずに見える ${locale} ${size}`, async ({
            page,
            baseURL,
        }) => {
            await page.setViewportSize({ ...SIZES, ...LANDSCAPE_SIZES }[size]);
            await page.addInitScript(() =>
                window.localStorage.setItem("shogi-play-hint-multipv", "5"),
            );
            const match = await resumeMatch(page, baseURL, VS_AI_GAME, locale);
            await waitForMyTurn(match);
            await match.hint.click();
            await match.hintLine.click();
            const sheet = page.getByRole("dialog");
            const candidates = sheet.locator("ol > li");
            await expect(candidates).toHaveCount(5, { timeout: 40_000 });
            // 読んでいる間は候補が並べ替わり、測っている途中で要素が入れ替わる。
            await match.stopHint.click();
            const rows = [0, 1, 2, 3, 4].map((i) => [`${i + 1} 番目`, candidates.nth(i)]);
            await expectReachable({
                続けて読む: match.continueHint,
                ...Object.fromEntries(rows),
                案内: sheet.locator("p"),
                閉じる: sheet.getByRole("button").last(),
            });
            const moves = candidates.locator("button > span:first-child");
            const heights = await moves.evaluateAll((all) => all.map((e) => e.clientHeight));
            expect(Math.max(...heights), "手と評価値が 1 行に入る（px）").toBeLessThanOrEqual(24);
        });
    }
}

for (const viewport of [
    { width: 1280, height: 800 },
    { width: 1680, height: 1050 },
    { width: 1920, height: 1080 },
]) {
    test(`設定から対局、終局後まで、盤の場所と大きさが変わらない ${viewport.width}`, async ({
        page,
        baseURL,
    }) => {
        await page.setViewportSize(viewport);
        const setup = await openSetup(page, baseURL, { unfinished: UNFINISHED_GAME });
        const match = matchParts(page);
        const board = { 盤の左上: match.square("9a"), 盤の右下: match.square("1i") };
        await expectStill(board, async () => {
            await setup.resume.click();
            await expect(match.pause).toBeEnabled({ timeout: 40_000 });
        });
        await expectStill(board, async () => {
            const dialog = await resign(page, match);
            await dialog.getByRole("button").first().click();
            await expect(dialog).toHaveCount(0);
        });
    });
}

for (const size of ["laptop", "window-960"] as const) {
    test(`高さの低い窓でも、棋譜の手が送らずに 5 手以上見える ${size}`, async ({
        page,
        baseURL,
    }) => {
        await page.setViewportSize({ ...SIZES, ...WINDOWS }[size]);
        const match = await resumeMatch(page, baseURL, VS_AI_GAME);
        await waitForMyTurn(match);
        expect(await shownMoves(match)).toBeGreaterThanOrEqual(5);
        const dialog = await resign(page, match);
        await dialog.getByRole("button").first().click();
        await expect(dialog).toHaveCount(0);
        expect(await shownMoves(match)).toBeGreaterThanOrEqual(5);
    });
}

test("相手の読みは、対局者の帯の文字の外でも縦 40px の範囲で押せる se", async ({
    page,
    baseURL,
}) => {
    await page.setViewportSize(SIZES.se);
    const match = await resumeMatch(page, baseURL, VS_AI_GAME);
    await waitForMyTurn(match);
    const hit = await match.reading.evaluate((button) => {
        const { left, top, width, height } = button.getBoundingClientRect();
        return [-19, 19].every((dy) =>
            button.contains(document.elementFromPoint(left + width / 2, top + height / 2 + dy)),
        );
    });
    expect(hit).toBe(true);
    await match.reading.click();
    await expect(page.getByRole("dialog")).toBeVisible();
});

for (const locale of LOCALES) {
    for (const size of ["android", "short", "landscape-667"] as const) {
        test(`二歩になる所へ打とうとしたら、理由が切れずに出て盤は動かない ${locale} ${size}`, async ({
            page,
            baseURL,
        }) => {
            await page.setViewportSize({ ...SIZES, ...LANDSCAPE_SIZES }[size]);
            const moves = ["2g2f", "8c8d", "2f2e", "8d8e", "2e2d", "2c2d", "2h2d", "8b8d"];
            const match = await resumeMatch(
                page,
                baseURL,
                { ...VS_AI_GAME, moves: moves.map((usi) => ({ usi })) },
                locale,
            );
            await waitForMyTurn(match);
            const alert = page.getByRole("alert");
            const still = { 盤の左上: match.square("9a"), 待った: match.undo, 投了: match.last };
            await expectStill(still, async () => {
                await page.locator("[data-zone='hand-sente']:visible button").first().click();
                await match.square("5e").click();
                await expect(alert).toBeVisible();
            });
            await expectReachable({ 知らせ: alert });
            await expectWholeText({ 知らせ: alert });
            await expectNoPageScroll(page);
        });
    }
}

for (const size of ["se", "android", "small"] as const) {
    test(`盤を反転しても、盤の下の AI の名前と手番の文が両方読める ${size}`, async ({
        page,
        baseURL,
        hasTouch,
    }) => {
        test.skip(!hasTouch, "幅がちょうどなので、スクロールバーが幅を取らないスマホで確かめる");
        await page.setViewportSize(SIZES[size]);
        const match = await resumeMatch(page, baseURL, VS_AI_GAME);
        await waitForMyTurn(match);
        const board = { 待った: match.undo, 一時停止: match.pause, 盤の向き: match.flip };
        await expectStill(board, () => match.flip.click());
        const name = page.getByText("簡易AI", { exact: true }).locator("visible=true");
        await expectReachable({ 名前: name });
        await expectWholeText({ 名前: name, 手番: match.turn });
        await match.square("5i").click();
        await match.square("5h").click();
        await expect(match.turn).toHaveClass(/text-wafuu-sumi-light/);
        await expectWholeText({ 名前: name, 相手の手番: match.turn });
    });
}

test.describe("駒のドラッグ", () => {
    const center = async (square: Locator) => {
        const box = await square.boundingBox();
        if (!box) throw new Error("マスが画面にありません");
        return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    };
    const empty = /空|[Ee]mpty/;

    test("自分の番は駒を引いて指せて、AI が考えている間は動かない pc", async ({
        page,
        baseURL,
    }) => {
        await page.setViewportSize(SIZES.pc);
        // AI は考え続けるので、AI の番のまま確かめられる。
        const match = await resumeMatch(page, baseURL, {
            moves: UNFINISHED_GAME.moves,
            timeSettings: { sente: clock(10_000, false), gote: clock(600_000) },
        });
        await waitForMyTurn(match);
        const drag = (from: string, to: string) =>
            dragByMouse(page, { from: match.square(from), to: match.square(to) });
        await drag("2g", "2d");
        await expect(page.getByRole("alert")).toBeVisible();
        await expect(match.square("2g")).not.toHaveAccessibleName(empty);
        await drag("2g", "2f");
        await expect(match.square("2g")).toHaveAccessibleName(empty);
        await expect(match.square("2f")).not.toHaveAccessibleName(empty);
        await expect(match.turn).toHaveClass(/text-wafuu-sumi-light/);
        await drag("9g", "9f");
        await expect(match.square("9g")).not.toHaveAccessibleName(empty);
        await expect(match.square("9f")).toHaveAccessibleName(empty);
    });

    test("成れる所へ引くと、成るかどうかを選ぶ札が残り、選んで指せる pc", async ({
        page,
        baseURL,
    }) => {
        await page.setViewportSize(SIZES.pc);
        const match = await resumeMatch(page, baseURL, {
            moves: UNFINISHED_GAME.moves,
            timeSettings: { sente: clock(10_000, false), gote: clock(600_000) },
        });
        await waitForMyTurn(match);
        await dragByMouse(page, { from: match.square("8h"), to: match.square("2b") });
        const promote = page.getByRole("button", { name: "成る", exact: true });
        await expectReachable({
            成る: promote,
            成らない: page.getByRole("button", { name: "成らない", exact: true }),
        });
        await promote.click();
        await expect(match.square("2b")).toHaveAccessibleName(/先手の角成/);
        await expect(match.square("8h")).toHaveAccessibleName(empty);
    });

    test("描画を待たない速さで引いても、離したマスへ指す pc", async ({ page, baseURL }) => {
        await page.setViewportSize(SIZES.pc);
        const match = await resumeMatch(page, baseURL, {
            moves: UNFINISHED_GAME.moves,
            timeSettings: { sente: clock(10_000, false), gote: clock(600_000) },
        });
        await waitForMyTurn(match);
        const path = await Promise.all(
            ["2h", "3h", "4h"].map((name) => center(match.square(name))),
        );
        await page.evaluate(([from, via, to]) => {
            const send = (type: string, { x, y }: { x: number; y: number }) =>
                document.elementFromPoint(x, y)?.dispatchEvent(
                    new PointerEvent(type, {
                        bubbles: true,
                        cancelable: true,
                        pointerId: 1,
                        pointerType: "mouse",
                        isPrimary: true,
                        clientX: x,
                        clientY: y,
                    }),
                );
            send("pointerdown", from);
            send("pointermove", via);
            send("pointermove", to);
            send("pointerup", to);
        }, path);
        await expect(match.square("4h")).toHaveAccessibleName(/先手の飛/);
        await expect(match.square("3h")).toHaveAccessibleName(empty);
    });

    for (const size of ["pc", "se"] as const) {
        test(`成るかどうかを選ぶ間に「待った」を押すと、選択をやめて盤だけが戻る ${size}`, async ({
            page,
            baseURL,
        }) => {
            await page.setViewportSize(SIZES[size]);
            const match = await resumeMatch(page, baseURL, {
                moves: UNFINISHED_GAME.moves,
                timeSettings: { sente: clock(10_000, false), gote: clock(1_000) },
            });
            await waitForMyTurn(match);
            await match.square("8h").click();
            await match.square("2b").click();
            const promote = page.getByRole("button", { name: "成る", exact: true });
            await promote.waitFor();
            await match.undo.click();
            await expect(promote).toHaveCount(0);
            await expect(match.square("7g")).toHaveAccessibleName(/先手の歩/);
            await expect(match.square("8h")).toHaveAccessibleName(/先手の角/);
            await expect(match.square("2b")).toHaveAccessibleName(/後手の角/);
        });
    }

    for (const size of ["short", "landscape-812"] as const) {
        test(`指で長押ししてから引くと指せて、画面は送られない ${size}`, async ({
            page,
            baseURL,
            hasTouch,
        }) => {
            test.skip(!hasTouch, "指の操作はタッチの端末だけ");
            await page.setViewportSize({ ...SIZES, ...LANDSCAPE_SIZES }[size]);
            const match = await resumeMatch(page, baseURL, VS_AI_GAME);
            await waitForMyTurn(match);
            await dragByTouch(page, { from: match.square("9g"), to: match.square("9f") });
            await expect(match.square("9g")).toHaveAccessibleName(empty);
            await expect(match.square("9f")).not.toHaveAccessibleName(empty);
            expect(await page.evaluate(() => window.scrollY)).toBe(0);
        });
    }
});
