import { expect, type Page, test } from "@playwright/test";
import { createTranslator, LOCALES, type Locale, localizePath } from "@shogi/i18n";
import en from "../../../packages/i18n/src/generated/catalog.en.json" with { type: "json" };
import ja from "../../../packages/i18n/src/generated/catalog.ja.json" with { type: "json" };
import zhCN from "../../../packages/i18n/src/generated/catalog.zh-CN.json" with { type: "json" };
import zhTW from "../../../packages/i18n/src/generated/catalog.zh-TW.json" with { type: "json" };
import {
    expectNoPageScroll,
    expectReachable,
    expectStill,
    LANDSCAPE_SIZES,
    SIZES,
} from "./layout-fit";
import { installLayoutHooks, routeApi } from "./layout-setup";

installLayoutHooks();

const translators = {
    ja: createTranslator("ja", ja),
    en: createTranslator("en", en),
    "zh-CN": createTranslator("zh-CN", zhCN),
    "zh-TW": createTranslator("zh-TW", zhTW),
};
const PATH = "/studies/position";

const square = (page: Page, name: string) =>
    page.locator(`[data-square="${name}"]:visible`).first();
const button = (page: Page, name: string) =>
    page.getByRole("button", { name, exact: true }).locator("visible=true").first();

const parts = (page: Page, locale: Locale = "ja") => {
    const { t } = translators[locale];
    const turn = page.getByRole("group", { name: t("match.studyPosition.turnLabel") });
    return {
        盤の左上: square(page, "9a"),
        盤の右下: square(page, "1i"),
        後手の駒台: page.locator('[data-zone="hand-gote"]:visible'),
        先手の駒台: page.locator('[data-zone="hand-sente"]:visible'),
        駒箱: button(page, t("match.pieceBox.title")),
        元に戻す: button(page, t("match.pieceBox.undoButton")),
        先手番: turn.getByRole("button", { name: t("common.senteLabel"), exact: true }),
        後手番: turn.getByRole("button", { name: t("common.goteLabel"), exact: true }),
        作る: button(page, t("match.studyPosition.createButton")),
        やめる: button(page, t("match.positionEditor.cancelEditButton")),
    };
};

const waitForEditor = async (page: Page, locale: Locale = "ja") => {
    await expect(parts(page, locale).作る).toBeEnabled({ timeout: 40_000 });
    await page.evaluate(() => document.fonts.ready);
};

async function openAt(
    page: Page,
    baseURL: string | undefined,
    path: string,
    locale: Locale = "ja",
): Promise<void> {
    const url = baseURL ?? "";
    await page.context().addCookies([{ name: "ramu_locale", value: locale, url }]);
    await routeApi(page, url);
    await page.goto(localizePath(path, locale));
}

async function arrange(
    page: Page,
    option: "emptyOption" | "tsumeOption" | "twoKingsOption",
    locale: Locale = "ja",
): Promise<void> {
    await parts(page, locale).駒箱.click();
    const name = translators[locale].t(`match.pieceBox.${option}`);
    await page.getByRole("dialog").getByRole("button", { name, exact: true }).click();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
}

const expectTwoKings = async (page: Page) => {
    await expect(square(page, "5i")).toHaveAccessibleName(/先手.*玉/, { timeout: 40_000 });
    await expect(square(page, "7g")).toHaveAccessibleName(/空/);
};

for (const locale of LOCALES) {
    for (const [size, viewport] of Object.entries({ ...SIZES, ...LANDSCAPE_SIZES })) {
        test(`研究ノートの局面を並べる操作が送らずに届き、何をしても動かない ${locale} ${size}`, async ({
            page,
            baseURL,
        }) => {
            const { t } = translators[locale];
            await page.setViewportSize(viewport);
            await openAt(page, baseURL, PATH, locale);
            await waitForEditor(page, locale);
            const targets = parts(page, locale);
            const settled = async () => {
                await expectNoPageScroll(page);
                await expectReachable(targets);
            };
            await settled();
            await expect(
                page.getByRole("heading", { level: 1, name: t("match.studyPosition.heading") }),
            ).toHaveCount(1);
            // 文字がボタンの幅に収まっている。
            for (const name of ["作る", "やめる", "後手番"] as const) {
                const overflow = await targets[name].evaluate((e) => e.scrollWidth - e.clientWidth);
                expect(overflow, name).toBeLessThanOrEqual(0);
            }

            await expectStill(targets, async () => {
                await arrange(page, "tsumeOption", locale);
                await expect(targets.作る).toBeEnabled();
            });
            await expectStill(targets, async () => {
                await arrange(page, "emptyOption", locale);
                await expect(targets.作る).toBeDisabled();
            });
            await expect(
                page
                    .getByText(t("match.studyPosition.noKingsError"), { exact: true })
                    .locator("visible=true"),
            ).toBeInViewport({ ratio: 1 });
            await settled();
            await expectStill(targets, async () => {
                await arrange(page, "twoKingsOption", locale);
                await targets.後手番.click();
                await expect(targets.後手番).toHaveAttribute("aria-pressed", "true");
            });
            await settled();
        });
    }

    test(`手番でない側に王手がかかっている理由が 1 行に収まる ${locale} 320`, async ({
        page,
        baseURL,
    }) => {
        await page.setViewportSize({ width: 320, height: 640 });
        await page.addInitScript(() => {
            const sfen = "4k4/4G4/9/9/9/9/9/9/4K4 b - 1";
            window.sessionStorage.setItem("ramu-study-position", JSON.stringify({ sfen }));
        });
        await openAt(page, baseURL, PATH, locale);
        const reason = page.locator("section [role=status] p:visible");
        await reason.waitFor({ timeout: 40_000 });
        await page.evaluate(() => document.fonts.ready);
        const lines = await reason.evaluate((element) => {
            const range = document.createRange();
            range.selectNodeContents(element);
            return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
        });
        expect(lines).toBe(1);
    });
}

for (const [size, viewport] of Object.entries({
    wide: { width: 1920, height: 1080 },
    pc: SIZES.pc,
    hd: SIZES.hd,
    laptop: SIZES.laptop,
    narrowWindow: { width: 1000, height: 650 },
})) {
    test(`PC では、開いた駒箱が盤を隠さない ${size}`, async ({ page, baseURL }) => {
        await page.setViewportSize(viewport);
        await openAt(page, baseURL, PATH);
        await waitForEditor(page);
        await parts(page).駒箱.click();
        const [box, board] = await Promise.all([
            page.getByRole("dialog").boundingBox(),
            square(page, "1a").boundingBox(),
        ]);
        if (!box || !board) throw new Error("駒箱か盤が見えていない");
        expect(box.x).toBeGreaterThanOrEqual(board.x + board.width);
    });
}

test("一覧から並べて、読み直しても続きから、ノートにした後に戻っても直せる", async ({
    page,
    baseURL,
}) => {
    await openAt(page, baseURL, "/studies");
    await button(page, "局面を並べて作る").click();
    await waitForEditor(page);
    await expect(page.getByRole("navigation").getByText("局面を並べる")).toBeVisible();
    await arrange(page, "twoKingsOption");
    await page.reload();
    await waitForEditor(page);
    await expectTwoKings(page);
    await parts(page).作る.click();
    await page.waitForURL(/\/studies\/[0-9a-f-]{36}/, { timeout: 40_000 });
    await expect(parts(page).作る).toHaveCount(0);
    await expectTwoKings(page);

    await page.goBack();
    await waitForEditor(page);
    await expectTwoKings(page);
    await page.goBack();
    // ノートにした局面は、次に新しく並べるときには残さない。
    await button(page, "局面を並べて作る").click();
    await waitForEditor(page);
    await expect(square(page, "7g")).toHaveAccessibleName(/先手の歩/);
});

test("ノートを作っている間は並べ替えられず、押したときの局面がノートになる", async ({
    page,
    baseURL,
}) => {
    // 保存先は、一覧を開いたときに作られる。
    await openAt(page, baseURL, "/studies");
    await button(page, "局面を並べて作る").click();
    await waitForEditor(page);
    await arrange(page, "twoKingsOption");
    // 保存先の全部の表を書き込みの途中にしておき、ノートの保存を待たせる。
    const release = await page.evaluateHandle(async () => {
        const held = { until: false };
        for (const { name } of await indexedDB.databases()) {
            const db = await new Promise<IDBDatabase>((resolve, reject) => {
                const request = indexedDB.open(name as string);
                request.onsuccess = () => resolve(request.result);
                request.onerror = () => reject(request.error);
            });
            const names = [...db.objectStoreNames];
            if (names.length === 0) continue;
            const store = db.transaction(names, "readwrite").objectStore(names[0]);
            const keepAlive = () => {
                if (held.until) db.close();
                else store.count().onsuccess = keepAlive;
            };
            keepAlive();
        }
        return held;
    });
    const targets = parts(page);
    await square(page, "5i").click();
    const returnPiece = button(page, translators.ja.t("match.pieceBox.returnButton"));
    await expect(returnPiece).toBeVisible();
    const creating = page.getByRole("button", { name: /作成中/ }).locator("visible=true");
    const { 作る, ...others } = targets;
    await expectStill(others, async () => {
        await 作る.click();
        await expect(creating).toBeDisabled();
    });
    await expect(returnPiece).toHaveCount(0);
    for (const name of ["駒箱", "元に戻す", "先手番", "後手番"] as const)
        await expect(targets[name], name).toBeDisabled();
    await page.keyboard.press("Control+z");
    // 止めた盤は押せないので、座標で押す。
    for (const name of ["5i", "5h"]) {
        const box = await square(page, name).boundingBox();
        if (!box) throw new Error(`${name} が見えていない`);
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    }
    await expectTwoKings(page);
    await release.evaluate((held) => {
        held.until = true;
    });
    await page.waitForURL(/\/studies\/[0-9a-f-]{36}/, { timeout: 40_000 });
    await expect(creating).toHaveCount(0);
    await expectTwoKings(page);
});

test("元のノートから開いた編集をやめると、並べた駒を捨てると確かめてから、そのノートへ戻る", async ({
    page,
    baseURL,
}) => {
    await openAt(page, baseURL, "/studies");
    await button(page, "平手から研究ノートを作る").click();
    await page.waitForURL(/\/studies\/[0-9a-f-]{36}/, { timeout: 40_000 });
    const note = new URL(page.url()).pathname;
    await button(page, "新しいノート").click();
    await page.getByText("棋譜・局面を読む", { exact: true }).click();
    await button(page, "局面を並べて作る").click();
    await waitForEditor(page);
    await arrange(page, "twoKingsOption");
    await parts(page).やめる.click();
    await page
        .getByRole("alertdialog")
        .getByRole("button", { name: "編集をやめる", exact: true })
        .click();
    await page.waitForURL((url) => url.pathname === note);
});

test("研究ノートの局面を並べても、対局の設定と控えと指しかけの対局は変わらない", async ({
    page,
    baseURL,
}) => {
    await openAt(page, baseURL, "/play");
    await button(page, "対局開始").waitFor({ timeout: 40_000 });
    const playState = () =>
        page.evaluate(() => {
            const entries = [
                ...Object.entries({ ...localStorage }),
                ...Object.entries({ ...sessionStorage }),
            ];
            return JSON.stringify(
                entries.filter(([key]) => /^(shogi-|ramu-(local-game|play))/.test(key)).sort(),
            );
        });
    await page.evaluate(() => {
        const start = { startSfen: "4k4/9/9/9/9/9/9/4R4/4K4 b - 1", moves: [], editing: false };
        sessionStorage.setItem("ramu-play-edited-start", JSON.stringify(start));
        const both = { mainMs: 600000, byoyomiMs: 30000, incrementMs: 0, enabled: true };
        const time = JSON.stringify({ sente: both, gote: both });
        localStorage.setItem("shogi-match-time-settings", time);
        const record = { id: "unfinished", startedAt: 1, moves: [{ usi: "7g7f" }] };
        localStorage.setItem("ramu-local-game:unfinished", JSON.stringify({ v: 1, record }));
    });
    const before = await playState();
    await page.goto(PATH);
    await waitForEditor(page);
    await arrange(page, "twoKingsOption");
    await parts(page).後手番.click();
    await expect(parts(page).後手番).toHaveAttribute("aria-pressed", "true");
    expect(await playState()).toBe(before);
    await page.goto("/play");
    await button(page, "対局開始").waitFor({ timeout: 40_000 });
    await expect(square(page, "5h")).toHaveAccessibleName(/先手の飛/);
});
