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

const EDITED_START_KEY = "ramu-play-edited-start";
const HANDOFF_KEY = "ramu_review_kifu";
const TWO_KINGS = "4k4/9/9/9/9/9/9/9/4K4 b - 1";
const NO_PIECES = "9/9/9/9/9/9/9/9/9 b - 1";
const SENTE_KING_MISSING = "4k4/9/4P4/9/9/9/9/9/9 b G 1";
/** 後手の玉に、先に指す先手の金の利きが当たっている */
const GOTE_IN_CHECK = "4k4/4G4/9/9/9/9/9/9/4K4 b - 1";

const TEXTS = {
    ja: {
        start: "対局開始",
        position: "開始局面",
        confirm: "この局面に決める",
        study: "研究ノートで調べる",
        cancel: "編集をやめる",
        cancelOrClear: /^(編集|駒の選択)をやめる$/,
        undo: "元に戻す",
        box: "駒箱",
        clear: "全部の駒を駒箱へ",
        tsume: "詰将棋",
        twoKings: "双玉",
        sentePawn: /^先手の歩、残り/,
        senteRook: /^先手の飛 /,
        increaseRook: "先手の飛を増やす",
        decreaseRook: "先手の飛を減らす",
    },
    en: {
        start: "Start game",
        position: "Position",
        confirm: "Confirm position",
        study: "Open in Study",
        cancel: "Cancel editing",
        cancelOrClear: /^(Cancel editing|Clear selection)$/,
        undo: "Undo",
        box: "Piece box",
        clear: "All pieces to box",
        tsume: "Tsume",
        twoKings: "Two kings",
        sentePawn: /^Sente 歩, /,
        senteRook: /^Sente's 飛: /,
        increaseRook: "Increase Sente's 飛",
        decreaseRook: "Decrease Sente's 飛",
    },
} as const;
type TextLocale = keyof typeof TEXTS;

const square = (page: Page, name: string) =>
    page.locator(`[data-square="${name}"]:visible`).first();

const button = (page: Page, name: string | RegExp) =>
    page
        .getByRole("button", typeof name === "string" ? { name, exact: true } : { name })
        .locator("visible=true")
        .first();

const parts = (page: Page, locale: TextLocale = "ja") => {
    const text = TEXTS[locale];
    return {
        盤の左上: square(page, "9a"),
        盤の右下: square(page, "1i"),
        後手の駒台: page.locator('[data-zone="hand-gote"]:visible'),
        先手の駒台: page.locator('[data-zone="hand-sente"]:visible'),
        駒箱: button(page, text.box),
        元に戻す: button(page, text.undo),
        研究ノート: button(page, text.study),
        決める: button(page, text.confirm),
        // スマホでは、駒を選んでいる間だけ選択をやめる操作に替わる。
        編集をやめる: button(page, text.cancelOrClear),
    };
};

interface OpenOptions {
    locale?: Locale;
    /** 開く前に、このタブの控えに置く値 */
    stored?: Readonly<Record<string, unknown>>;
}

async function openPlay(
    page: Page,
    baseURL: string | undefined,
    { locale = "ja", stored }: OpenOptions = {},
): Promise<void> {
    const url = baseURL ?? "";
    await page.context().addCookies([{ name: "ramu_locale", value: locale, url }]);
    await routeApi(page, url);
    if (stored) {
        // 読み直しでは置き直さない（控えが残ること・消えることを確かめるため）。
        await page.addInitScript((entries) => {
            if (window.sessionStorage.getItem("layout-stored")) return;
            window.sessionStorage.setItem("layout-stored", "1");
            for (const [key, value] of Object.entries(entries)) {
                window.sessionStorage.setItem(key, JSON.stringify(value));
            }
        }, stored);
    }
    await page.goto(localizePath("/play", locale));
}

const waitForSetup = (page: Page, locale: TextLocale = "ja") =>
    button(page, TEXTS[locale].start).waitFor({ timeout: 40_000 });

async function openEditor(
    page: Page,
    baseURL: string | undefined,
    locale: TextLocale = "ja",
): Promise<void> {
    await openPlay(page, baseURL, { locale });
    await waitForSetup(page, locale);
    await page.getByLabel(TEXTS[locale].position, { exact: true }).selectOption("edit");
    await button(page, TEXTS[locale].confirm).waitFor();
    await page.evaluate(() => document.fonts.ready);
}

const closePopover = async (page: Page) => {
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
};

async function arrange(page: Page, name: string, locale: TextLocale = "ja"): Promise<void> {
    await button(page, TEXTS[locale].box).click();
    await page.getByRole("dialog").getByRole("button", { name, exact: true }).click();
    await closePopover(page);
}

const editorSizes = { ...SIZES, ...LANDSCAPE_SIZES, narrowWindow: { width: 960, height: 650 } };

for (const locale of ["ja", "en"] as const) {
    for (const [size, viewport] of Object.entries(editorSizes)) {
        test(`局面の編集で、何をしても盤と操作が動かず、送らずに届く ${locale} ${size}`, async ({
            page,
            baseURL,
        }) => {
            const text = TEXTS[locale];
            await page.setViewportSize(viewport);
            await openEditor(page, baseURL, locale);
            const targets = parts(page, locale);
            const settled = async () => {
                await expectNoPageScroll(page);
                await expectReachable(targets);
            };
            await settled();
            const [gote, board, sente] = await Promise.all([
                targets.後手の駒台.boundingBox(),
                targets.盤の左上.boundingBox(),
                targets.先手の駒台.boundingBox(),
            ]);
            expect(gote?.width).toBeGreaterThan(0);
            expect(sente?.width).toBeGreaterThan(0);
            expect(board?.width ?? 0).toBeGreaterThanOrEqual(viewport.width < 360 ? 24 : 25.5);

            await expectStill(targets, async () => {
                await button(page, text.senteRook).click();
                await button(page, text.increaseRook).waitFor();
                await closePopover(page);
            });
            await expectStill(targets, async () => {
                await arrange(page, text.tsume, locale);
                await expect(square(page, "9i")).toHaveAccessibleName(/空|Empty/i);
            });
            await settled();
            await expectStill(targets, async () => {
                await arrange(page, text.clear, locale);
                await expect(targets.研究ノート).toBeDisabled();
            });
            await expectStill(targets, async () => {
                await arrange(page, text.twoKings, locale);
                await expect(targets.決める).toBeEnabled();
            });
            await expectStill(targets, async () => {
                await button(page, text.box).click();
                await button(page, text.sentePawn).click();
                await square(page, "5e").click();
                await square(page, "5f").click();
                await page.keyboard.press("Escape");
                await expect(targets.決める).toBeDisabled();
                await expect(targets.研究ノート).toBeEnabled();
            });
            await settled();
            await expectStill(targets, async () => {
                await square(page, "5i").click();
                await square(page, "5a").click();
                await expect(square(page, "5a")).toHaveAccessibleName(/後手|Gote/);
            });
            await settled();
        });
    }
}

for (const size of ["sp", "se", "pc"] as const) {
    test(`編集をやめる確認を開いて閉じても盤が動かず、やめると元の局面に戻る ${size}`, async ({
        page,
        baseURL,
    }) => {
        await page.setViewportSize(SIZES[size]);
        await openEditor(page, baseURL);
        await arrange(page, TEXTS.ja.twoKings);
        const targets = parts(page);
        const dialog = page.getByRole("alertdialog");
        await expectStill(targets, async () => {
            await targets.編集をやめる.click();
            await dialog.waitFor();
            await page.keyboard.press("Escape");
            await expect(dialog).toHaveCount(0);
        });
        await targets.編集をやめる.click();
        await dialog.getByRole("button", { name: TEXTS.ja.cancel, exact: true }).click();
        await waitForSetup(page);
        await expect(page.getByLabel(TEXTS.ja.position, { exact: true })).toHaveValue("hirate");
    });
}

for (const [size, viewport] of Object.entries({
    se: SIZES.se,
    "landscape-812": LANDSCAPE_SIZES["landscape-812"],
})) {
    test(`駒を選んでいる間は、操作の × で選択だけをやめられ、並べた駒は消えない ${size}`, async ({
        page,
        baseURL,
    }) => {
        await page.setViewportSize(viewport);
        await openEditor(page, baseURL);
        const targets = parts(page);
        const clear = button(page, "駒の選択をやめる");
        await expectStill(targets, async () => {
            await square(page, "7g").click();
            await expectReachable({ 選択をやめる: clear });
            await clear.click();
            await expect(button(page, TEXTS.ja.cancel)).toBeVisible();
        });
        await expect(page.getByRole("alertdialog")).toHaveCount(0);
        // 選択が残っていれば、7 七の歩がここへ動く。
        await square(page, "7f").click();
        await expect(square(page, "7f")).toHaveAccessibleName(/空/);
        await expect(square(page, "7g")).toHaveAccessibleName(/先手の歩/);
    });
}

for (const close of ["決める", "編集をやめる"] as const) {
    test(`編集中に出た知らせは、「${close}」で閉じた後の設定に残らない`, async ({
        page,
        baseURL,
    }) => {
        await page.setViewportSize(SIZES.pc);
        await openEditor(page, baseURL);
        await square(page, "5i").click();
        await square(page, "5a").click();
        const notice = page.getByText(/玉は取れません/).locator("visible=true");
        await expect(notice).toBeVisible();
        await button(page, TEXTS.ja[close === "決める" ? "confirm" : "cancel"]).click();
        await waitForSetup(page);
        await expect(notice).toHaveCount(0);
    });
}

for (const width of [1024, 1100, 1280]) {
    test(`${width} 幅で、編集を開いても盤の場所と大きさが変わらない`, async ({ page, baseURL }) => {
        await page.setViewportSize({ width, height: 800 });
        await openPlay(page, baseURL);
        await waitForSetup(page);
        await expectStill(
            { 盤の左上: square(page, "9a"), 盤の右下: square(page, "1i") },
            async () => {
                await page.getByLabel(TEXTS.ja.position, { exact: true }).selectOption("edit");
                await button(page, TEXTS.ja.confirm).waitFor();
            },
        );
    });
}

test.describe("並べた局面の控え", () => {
    test.beforeEach(async ({ page }) => {
        await page.setViewportSize(SIZES.pc);
    });
    const expectTwoKings = async (page: Page) => {
        await expect(square(page, "5i")).toHaveAccessibleName(/先手.*玉/, { timeout: 40_000 });
        await expect(square(page, "7g")).toHaveAccessibleName(/空/);
    };

    test("編集の途中で読み直すと、並べた駒のまま編集を続けられる", async ({ page, baseURL }) => {
        await openEditor(page, baseURL);
        await arrange(page, TEXTS.ja.twoKings);
        await page.reload();
        await button(page, TEXTS.ja.confirm).waitFor({ timeout: 40_000 });
        await expectTwoKings(page);
    });

    test("決めてから読み直しても、研究ノートから戻っても、その局面で始められる", async ({
        page,
        baseURL,
    }) => {
        await openEditor(page, baseURL);
        await arrange(page, TEXTS.ja.twoKings);
        await button(page, TEXTS.ja.confirm).click();
        await waitForSetup(page);
        await page.reload();
        await waitForSetup(page);
        await expectTwoKings(page);
        await page.goto("/studies");
        await page.locator("main").first().waitFor();
        await page.goto("/play");
        await waitForSetup(page);
        await expectTwoKings(page);
    });

    test("研究ノートの一覧から局面の編集を開き、並べた局面をノートにできる", async ({
        page,
        baseURL,
    }) => {
        await routeApi(page, baseURL ?? "");
        await page.goto("/studies");
        await button(page, "局面を並べて作る").click();
        await button(page, TEXTS.ja.confirm).waitFor({ timeout: 40_000 });
        await arrange(page, TEXTS.ja.twoKings);
        await button(page, TEXTS.ja.study).click();
        await page.waitForURL(/\/studies\/./, { timeout: 40_000 });
        await expect(button(page, TEXTS.ja.study)).toHaveCount(0, { timeout: 40_000 });
        await expectTwoKings(page);

        // 前に並べた局面を消さず、その続きから編集する
        await page.goto("/studies");
        await button(page, "局面を並べて作る").click();
        await button(page, TEXTS.ja.confirm).waitFor({ timeout: 40_000 });
        await expectTwoKings(page);
    });

    test("指しかけの対局があっても、研究ノートの一覧から編集を開いて並べた後に続きから指せる", async ({
        page,
        baseURL,
    }) => {
        await routeApi(page, baseURL ?? "");
        await page.goto("/studies");
        await page.evaluate(() => {
            const both = (value: unknown) => ({ sente: value, gote: value });
            const id = "layout-unfinished";
            const startedAt = 1_765_000_000_000;
            const record = {
                id,
                startedAt,
                startSfen: "startpos",
                moves: [{ usi: "7g7f" }, { usi: "3c3d" }],
                startPly: 0,
                sides: { sente: { role: "human" }, gote: { role: "engine", engineId: "wasm" } },
                players: { sente: "あなた", gote: "RAMU" },
                nnue: both({ presetKey: null, nnueId: null }),
                timeSettings: both({ mainMs: 0, byoyomiMs: 5000, incrementMs: 0, enabled: true }),
                searchLimits: both({ kind: "clock" }),
                engineThreads: both(0),
                clocks: both({ mainMs: 0, byoyomiMs: 5000 }),
                hintCount: 0,
                result: null,
            };
            localStorage.setItem(
                `ramu-local-game:${id}`,
                JSON.stringify({ v: 1, record, updatedAt: startedAt }),
            );
        });
        await button(page, "局面を並べて作る").click();
        await button(page, TEXTS.ja.confirm).waitFor({ timeout: 40_000 });
        await arrange(page, TEXTS.ja.twoKings);
        await button(page, TEXTS.ja.cancelOrClear).click();
        await button(page, "編集をやめる").click();
        await waitForSetup(page);
        await page.locator("[data-usage-action='play.resume_saved']").click();
        await expect(square(page, "7f")).toHaveAccessibleName(/先手.*歩/, { timeout: 40_000 });
        await expect(square(page, "3d")).toHaveAccessibleName(/後手.*歩/);
    });

    test("平手を選んでから読み直すと、平手から始まる", async ({ page, baseURL }) => {
        await openPlay(page, baseURL, {
            stored: { [EDITED_START_KEY]: { startSfen: TWO_KINGS, moves: [], editing: false } },
        });
        await waitForSetup(page);
        await expectTwoKings(page);
        await page.getByLabel(TEXTS.ja.position, { exact: true }).selectOption("hirate");
        await expect(square(page, "7g")).toHaveAccessibleName(/先手.*歩/);
        await page.reload();
        await waitForSetup(page);
        await expect(square(page, "7g")).toHaveAccessibleName(/先手.*歩/);
    });

    /** 別の画面から、2 手進んだ棋譜を引き継いで開く。URL を直接開くと引き継ぎは使われないので、読み直して開く */
    const openHandedOver = async (page: Page, baseURL: string | undefined, edited?: string) => {
        await openPlay(page, baseURL);
        await waitForSetup(page);
        await page.evaluate(
            ([handoffKey, editedKey, startSfen]) => {
                const handoff = { sfen: "startpos", moves: ["7g7f", "3c3d"] };
                window.sessionStorage.setItem(handoffKey, JSON.stringify(handoff));
                if (startSfen) {
                    const start = { startSfen, moves: [], editing: false };
                    window.sessionStorage.setItem(editedKey, JSON.stringify(start));
                }
            },
            [HANDOFF_KEY, EDITED_START_KEY, edited] as const,
        );
        await page.reload();
        await waitForSetup(page);
        await expect(square(page, "7f")).toHaveAccessibleName(/先手の歩/, { timeout: 40_000 });
    };

    test("別の画面の局面を開いただけでは、前に編集した局面を失わない", async ({
        page,
        baseURL,
    }) => {
        await openHandedOver(page, baseURL, TWO_KINGS);
        await expect(button(page, TEXTS.ja.start)).toBeEnabled();
        await page.goto("/studies");
        await page.locator("main").first().waitFor();
        await page.goto("/play");
        await waitForSetup(page);
        await expectTwoKings(page);
    });

    for (const leave of ["reload", "cancel"] as const) {
        test(`別の画面の局面で編集を開いても、何も変えなければ、前に編集した局面を失わない ${leave}`, async ({
            page,
            baseURL,
        }) => {
            await openHandedOver(page, baseURL, TWO_KINGS);
            await page.getByLabel(TEXTS.ja.position, { exact: true }).selectOption("edit");
            await button(page, TEXTS.ja.confirm).waitFor();
            await expect(button(page, TEXTS.ja.study)).toBeEnabled();
            if (leave === "cancel") {
                await button(page, TEXTS.ja.cancel).click();
                await expect(button(page, TEXTS.ja.start)).toBeEnabled();
            }
            await page.reload();
            await waitForSetup(page);
            await expectTwoKings(page);
        });
    }

    test("引き継いだ局面を編集で変えずに決めると、読み直してもその局面で始められる", async ({
        page,
        baseURL,
    }) => {
        await openPlay(page, baseURL);
        await waitForSetup(page);
        await page.evaluate(
            ([key, sfen]) =>
                window.sessionStorage.setItem(key, JSON.stringify({ sfen, moves: [] })),
            [HANDOFF_KEY, TWO_KINGS] as const,
        );
        await page.reload();
        await waitForSetup(page);
        await expectTwoKings(page);
        await page.getByLabel(TEXTS.ja.position, { exact: true }).selectOption("edit");
        await button(page, TEXTS.ja.confirm).click();
        await expect(button(page, TEXTS.ja.start)).toBeEnabled();
        await page.reload();
        await waitForSetup(page);
        await expectTwoKings(page);
    });

    /** 引き継いだ 2 手の続きから対局が始まる */
    const expectHandedOverGame = async (page: Page) => {
        await waitForSetup(page);
        await expect(square(page, "7f")).toHaveAccessibleName(/先手の歩/, { timeout: 40_000 });
        await page.getByRole("button", { name: "人 対 人", exact: true }).click();
        await button(page, TEXTS.ja.start).click();
        await expect(page.locator("ol > li").filter({ hasText: "3四歩" }).first()).toBeVisible({
            timeout: 40_000,
        });
    };

    test("手順のある棋譜を引き継ぎ、編集で変えずに決めて読み直すと、手順ごと始められる", async ({
        page,
        baseURL,
    }) => {
        await openHandedOver(page, baseURL);
        await page.getByLabel(TEXTS.ja.position, { exact: true }).selectOption("edit");
        await button(page, TEXTS.ja.confirm).click();
        await expect(button(page, TEXTS.ja.start)).toBeEnabled();
        await page.reload();
        await expectHandedOverGame(page);
    });

    test("引き継いだ棋譜を編集から研究ノートで開き、そこで読み直してから戻っても、手順ごと始められる", async ({
        page,
        baseURL,
    }) => {
        await openHandedOver(page, baseURL);
        await page.getByLabel(TEXTS.ja.position, { exact: true }).selectOption("edit");
        await button(page, TEXTS.ja.confirm).waitFor();
        await button(page, TEXTS.ja.study).click();
        await page.waitForURL(/\/studies\/./, { timeout: 40_000 });
        await expect(button(page, TEXTS.ja.study)).toHaveCount(0, { timeout: 40_000 });
        await expect(square(page, "7f")).toHaveAccessibleName(/先手の歩/, { timeout: 40_000 });
        await page.reload();
        await expect(square(page, "7f")).toHaveAccessibleName(/先手の歩/, { timeout: 40_000 });
        await page.goBack();
        await expectHandedOverGame(page);
    });

    for (const undone of [false, true]) {
        test(`引き継いだ棋譜を編集で変えずに研究ノートで開いて戻ると、そこまでの手順ごと始められる（変えて戻した ${undone}）`, async ({
            page,
            baseURL,
        }) => {
            await openHandedOver(page, baseURL);
            await page.getByLabel(TEXTS.ja.position, { exact: true }).selectOption("edit");
            await button(page, TEXTS.ja.confirm).waitFor();
            if (undone) {
                await arrange(page, TEXTS.ja.twoKings);
                await expectTwoKings(page);
                await button(page, TEXTS.ja.undo).click();
            }
            await expect(square(page, "7f")).toHaveAccessibleName(/先手の歩/);
            await button(page, TEXTS.ja.study).click();
            await page.waitForURL(/\/studies\/./, { timeout: 40_000 });
            // URL が変わっても、研究ノートを読み込み終えるまでは対局画面が残っている
            await expect(button(page, TEXTS.ja.study)).toHaveCount(0, { timeout: 40_000 });
            await expect(square(page, "7f")).toHaveAccessibleName(/先手の歩/, { timeout: 40_000 });
            await page.goBack();
            await expectHandedOverGame(page);
        });
    }

    test("研究ノートを読み込む間に戻って並べた局面は、読み直しても残る", async ({
        page,
        baseURL,
    }) => {
        await openHandedOver(page, baseURL);
        await page.getByLabel(TEXTS.ja.position, { exact: true }).selectOption("edit");
        await button(page, TEXTS.ja.confirm).waitFor();
        let release: () => void = () => {};
        const held = new Promise<void>((resolve) => {
            release = resolve;
        });
        await page.route(/\/StudyPage-[^/]*\.js$/, async (route) => {
            await held;
            await route.fallback();
        });
        await button(page, TEXTS.ja.study).click();
        await page.waitForURL(/\/studies\/./, { timeout: 40_000 });
        await page.goBack();
        await page.waitForURL(/\/play$/);
        release();
        await expect(button(page, TEXTS.ja.confirm)).toBeVisible();
        await arrange(page, TEXTS.ja.twoKings);
        await expectTwoKings(page);
        await page.reload();
        await button(page, TEXTS.ja.confirm).waitFor({ timeout: 40_000 });
        await expectTwoKings(page);
    });

    for (const close of ["cancel", "confirm", "arrangeAndCancel"] as const) {
        test(`引き継いだ局面を変えずに編集を終えると、そこまでの手順ごと始められる ${close}`, async ({
            page,
            baseURL,
        }) => {
            await openHandedOver(page, baseURL);
            await page.getByLabel(TEXTS.ja.position, { exact: true }).selectOption("edit");
            await button(page, TEXTS.ja.confirm).waitFor();
            if (close === "arrangeAndCancel") await arrange(page, TEXTS.ja.twoKings);
            await button(page, close === "confirm" ? TEXTS.ja.confirm : TEXTS.ja.cancel).click();
            if (close === "arrangeAndCancel") {
                await page
                    .getByRole("alertdialog")
                    .getByRole("button", { name: TEXTS.ja.cancel, exact: true })
                    .click();
            }
            await expectHandedOverGame(page);
        });
    }

    test("駒が 1 枚も無い局面でも、編集に戻れる", async ({ page, baseURL }) => {
        await openPlay(page, baseURL, {
            stored: { [EDITED_START_KEY]: { startSfen: NO_PIECES, moves: [], editing: true } },
        });
        await button(page, TEXTS.ja.confirm).waitFor({ timeout: 40_000 });
        await expect(square(page, "5i")).toHaveAccessibleName(/空/);
        await expect(button(page, TEXTS.ja.confirm)).toBeDisabled();
    });
});

for (const locale of LOCALES) {
    for (const [size, width] of [
        ["320", 320],
        ["375", 375],
    ] as const) {
        test(`王手で始められない理由が 1 行に収まる ${locale} ${size}`, async ({
            page,
            baseURL,
        }) => {
            await page.setViewportSize({ width, height: 640 });
            await openPlay(page, baseURL, {
                locale,
                stored: {
                    [EDITED_START_KEY]: { startSfen: GOTE_IN_CHECK, moves: [], editing: true },
                },
            });
            const reason = page.locator("section [role=status] p:visible");
            await reason.waitFor({ timeout: 40_000 });
            await page.evaluate(() => document.fonts.ready);
            const lines = await reason.evaluate((element) => {
                const range = document.createRange();
                range.selectNodeContents(element);
                return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top)))
                    .size;
            });
            expect(lines).toBe(1);
        });
    }
}

for (const [size, viewport] of Object.entries(SIZES)) {
    test(`対局できない局面でも、開始ボタンの大きさと場所が変わらず、直す操作がある ${size}`, async ({
        page,
        baseURL,
    }) => {
        await page.setViewportSize(viewport);
        await openPlay(page, baseURL);
        await waitForSetup(page);
        const start = button(page, TEXTS.ja.start);
        await expectStill({ 開始ボタン: start }, async () => {
            await page.evaluate(
                ([key, sfen]) =>
                    window.sessionStorage.setItem(key, JSON.stringify({ sfen, moves: [] })),
                [HANDOFF_KEY, SENTE_KING_MISSING] as const,
            );
            await page.reload();
            await expect(start).toBeDisabled({ timeout: 40_000 });
        });
        expect((await start.boundingBox())?.height).toBe(48);
        await expect(start).toHaveAccessibleDescription(/先手の玉がない/);
        await button(page, "局面を直す").click();
        await expect(button(page, TEXTS.ja.confirm)).toBeVisible();
    });
}
