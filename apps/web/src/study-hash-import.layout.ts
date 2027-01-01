import { deflateRawSync } from "node:zlib";
import { type Page, test } from "@playwright/test";
import type { Locale } from "@shogi/i18n";
import { expectNoPageScroll, expectReachable, expectStill, SIZES } from "./layout-fit";
import { installLayoutHooks, routeApi } from "./layout-setup";

installLayoutHooks();

const BRANCHES = [
    "手合割：平手",
    "1 ７六歩(77)",
    "2 ３四歩(33)",
    "3 ２六歩(27)",
    "",
    "変化：3手",
    "3 ６六歩(67)",
].join("\n");
const FULL_HANDS = [
    "後手の持駒：飛　角　金　銀　桂　香　歩五",
    "  ９ ８ ７ ６ ５ ４ ３ ２ １",
    "+---------------------------+",
    "| ・ ・ ・ ・v玉 ・ ・ ・ ・|一",
    ...["二", "三", "四", "五", "六", "七", "八"].map(
        (rank) => `| ・ ・ ・ ・ ・ ・ ・ ・ ・|${rank}`,
    ),
    "| ・ ・ ・ ・ 玉 ・ ・ ・ ・|九",
    "+---------------------------+",
    "先手の持駒：飛　角　金二　銀二　桂二　香二　歩十",
    "先手番",
].join("\n");

async function openLink(
    page: Page,
    baseURL: string | undefined,
    { kif, locale = "ja" }: { kif: string; locale?: Locale },
): Promise<void> {
    const url = baseURL ?? "";
    await page.context().addCookies([{ name: "ramu_locale", value: locale, url }]);
    await routeApi(page, url);
    const encoded = deflateRawSync(Buffer.from(kif)).toString("base64url");
    await page.goto(`/studies/import#v=1&name=${encodeURIComponent("研究の棋譜")}&kif=${encoded}`);
    await page.locator("#import-study-title").waitFor();
    await page.evaluate(() => document.fonts.ready);
}

for (const [name, size] of Object.entries({
    ...SIZES,
    wide: { width: 1920, height: 1080 },
})) {
    for (const locale of ["ja", "en"] as const) {
        test(`取り込みの盤と保存のボタンが、名前を変えても送らずに見える ${locale} ${name}`, async ({
            page,
            baseURL,
        }) => {
            await page.setViewportSize(size);
            await openLink(page, baseURL, { kif: BRANCHES, locale });
            const save = page.locator("main form button[type=submit]");
            const discard = page.locator("main form a");
            const title = page.locator("#import-study-title");
            const board = {
                "9 一": page.locator("[data-square='9a']"),
                "9 九": page.locator("[data-square='9i']"),
            };
            const parts = { ...board, 名前: title, 保存: save, 取り込まない: discard };
            await expectReachable(parts);
            const error = page.locator("#import-study-title-error");
            await expectStill(parts, async () => {
                await title.fill("あ".repeat(400));
                await error.waitFor();
            });
            await expectStill(parts, async () => {
                await title.fill("");
                await error.waitFor();
            });
            await expectReachable({ ...parts, 理由: error });
            await expectNoPageScroll(page);
        });
    }

    test(`持ち駒の多い局面でも、先手の持ち駒まで見える ${name}`, async ({ page, baseURL }) => {
        await page.setViewportSize(size);
        await openLink(page, baseURL, { kif: FULL_HANDS });
        await expectReachable({
            先手の歩: page.locator("main button[aria-label^='先手の歩']"),
            後手の歩: page.locator("main button[aria-label^='後手の歩']"),
            保存: page.locator("main form button[type=submit]"),
        });
        await expectNoPageScroll(page);
    });
}
