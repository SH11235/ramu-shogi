import { expect, type Page, test } from "@playwright/test";
import { LOCALES, type Locale, localizePath } from "@shogi/i18n";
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
    { locale = "ja", unfinished = false }: { locale?: Locale; unfinished?: boolean } = {},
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
        }, UNFINISHED_GAME);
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
    await expect(setup.times.last()).toContainText(minutes);
}

const closeDialogs = (page: Page) =>
    expect(async () => {
        await page.keyboard.press("Escape");
        await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 500 });
    }).toPass();

async function enablePassRights(page: Page, setup: Setup) {
    await setup.advanced.click();
    await page.getByRole("dialog").getByRole("tab").nth(2).click();
    await page.locator("[data-usage-action='play.pass_rights']").click();
    await page.getByRole("dialog").last().getByRole("switch").click();
    await closeDialogs(page);
}

/** 選択欄と選択肢の文字が、枠の中で切れていないことを確かめる。 */
async function expectNoClippedText(setup: Setup) {
    const clipped = await setup.section.evaluate((section) => {
        const context = document.createElement("canvas").getContext("2d");
        return [
            ...section.querySelectorAll<HTMLElement>(
                "select, button[aria-pressed], button.underline",
            ),
        ]
            .filter((element) => element.checkVisibility())
            .filter((element) => {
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
            const setup = await openSetup(page, baseURL, { locale, unfinished: true });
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
            await enablePassRights(page, setup);
            await settled({ ...vsAi, 簡易AIと指す: setup.quickStart });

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
    for (const size of ["pc", "laptop", "se", "small", "landscape-667", "landscape-740"] as const) {
        test(`詳細設定は、どのタブも送らずに届き、タブを替えても動かない ${locale} ${size}`, async ({
            page,
            baseURL,
        }) => {
            await page.setViewportSize({ ...SIZES, ...LANDSCAPE_SIZES }[size]);
            const setup = await openSetup(page, baseURL, { locale });
            await setup.advanced.click();
            const dialog = page.getByRole("dialog");
            const tabs = dialog.getByRole("tab");
            const still = {
                先手: tabs.nth(0),
                盤の表示: tabs.nth(3),
                閉じる: dialog.locator("button").last(),
            };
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
