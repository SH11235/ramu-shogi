// 画面ごとの試験に無い、幅の広い画面と横に倒したスマートフォンで、開いた直後に主な操作が送らずに見えることを確かめる。
import { type Locator, type Page, test } from "@playwright/test";
import { expectNoPageScroll, expectReachable, LANDSCAPE_SIZES } from "./layout-fit";
import { installLayoutHooks, routeApi } from "./layout-setup";

installLayoutHooks();
test.use({ locale: "ja-JP" });

const WIDE = { width: 1920, height: 1080 };

interface Screen {
    path: string;
    /** 主な操作の画面を出すまでの操作。 */
    open?: (page: Page) => Promise<void>;
    targets: (page: Page) => Record<string, Locator>;
}

const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name });
const firstRow = (page: Page) => page.locator("[data-list-scroll] li").first();
const footer = (page: Page) => page.locator("[data-list-footer]");
/** 条件の欄を一覧の左に出す幅では最後の条件、ほかの幅では条件の面を開くボタン。 */
const filters = (page: Page) =>
    page
        .getByRole("textbox", { name: "終局した日（この日まで）" })
        .or(button(page, "条件で絞り込む"))
        .locator("visible=true");
const editPosition = async (page: Page) => {
    await page.getByLabel("開始局面", { exact: true }).selectOption("edit");
};
const makeNote = async (page: Page) => {
    await page.locator("main form textarea").first().fill("1 ７六歩(77)\n2 ３四歩(33)");
    await page.locator("main form button[type=submit]").first().click();
    await page.waitForURL(/\/studies\/[^/]+$/);
};

const LISTS: Record<string, Screen> = {
    観戦の一覧: {
        path: "/rshogi-viewer",
        targets: (page) => ({
            終局済みの棋譜: button(page, "終局済みの棋譜"),
            進行中の対局: button(page, /^進行中の対局/),
            条件: filters(page),
            一覧の1行目: firstRow(page),
            足: footer(page),
        }),
    },
    レーティング: {
        path: "/rshogi-viewer/players",
        targets: (page) => ({ 一覧の1行目: firstRow(page), 足: footer(page) }),
    },
    棋士の詳細: {
        path: "/rshogi-viewer/players",
        open: (page) => firstRow(page).getByRole("link").click(),
        targets: (page) => ({
            見出し: page.locator("main h1"),
            一覧の1行目: firstRow(page),
            足: footer(page),
        }),
    },
    マイ棋譜: {
        path: "/games",
        targets: (page) => ({
            アカウントの棋譜: button(page, "アカウントの棋譜"),
            この端末の対局: button(page, "この端末の対局"),
        }),
    },
    公開棋譜: {
        path: "/public/games",
        targets: (page) => ({ 一覧の1行目: firstRow(page), 足: footer(page) }),
    },
};

const OTHERS: Record<string, Screen> = {
    研究ノートの一覧: {
        path: "/studies",
        targets: (page) => ({
            平手から作る: button(page, "平手から研究ノートを作る"),
            局面を並べて作る: button(page, "局面を並べて作る"),
            取り込み欄: page.locator("main form textarea").first(),
        }),
    },
    研究ノート: {
        path: "/studies",
        open: makeNote,
        targets: (page) => ({
            盤の右下: page.locator("[data-square='1i']:visible"),
            最後へ: button(page, /最後へ|最後の局面へ/),
            全体を解析: page.locator("[data-usage-action='study.full_analysis_open']").first(),
            ここから対局: page.locator("[data-usage-action='study.play_from_position']").first(),
            新しいノート: button(page, "新しいノート"),
        }),
    },
    棋譜を選ぶ画面: {
        path: "/studies/new",
        targets: (page) => ({
            条件: filters(page),
            一覧の1行目: firstRow(page),
        }),
    },
    対局の設定: {
        path: "/play",
        targets: (page) => ({
            対局開始: button(page, /^対局開始/),
            開始局面: page.getByLabel("開始局面", { exact: true }),
            詳細設定: button(page, /詳細設定/),
        }),
    },
    局面の編集: {
        path: "/play",
        open: editPosition,
        targets: (page) => ({
            決める: button(page, /^この局面(で|に)/),
            盤の右下: page.locator("[data-square='1i']:visible"),
        }),
    },
    AI: {
        path: "/nnue",
        targets: (page) => ({
            "RAMU の主ボタン": page
                .locator("[data-nnue-row='ramu'] [data-row-action='primary']")
                .first(),
            追加: button(page, "ファイルから追加"),
        }),
    },
    ログイン: {
        path: "/auth",
        targets: (page) => ({ ログイン: page.locator("main").getByRole("button") }),
    },
    犬の鳴き声: {
        path: "/dog-sounds",
        targets: (page) => ({ 最後の録音: page.getByRole("tab").last() }),
    },
};

const check = (name: string, size: string, viewport: typeof WIDE, screen: Screen): void => {
    test(`${name}は、開いてすぐ主な操作が送らずに見える ${size}`, async ({ page, baseURL }) => {
        if (!baseURL) throw new Error("baseURL がありません");
        await page.setViewportSize(viewport);
        await routeApi(page, baseURL);
        // 棋士の詳細は別のサービスにも問い合わせる。
        await page.route("**/api/public/csa-players/**", (route) =>
            route.fulfill({
                status: 404,
                headers: { "access-control-allow-origin": "*" },
                json: {},
            }),
        );
        await page.goto(screen.path);
        await screen.open?.(page);
        const targets = screen.targets(page);
        for (const target of Object.values(targets)) await target.waitFor({ timeout: 40_000 });
        await expectReachable(targets);
        if (viewport === WIDE) await expectNoPageScroll(page);
    });
};

for (const [name, screen] of Object.entries({ ...LISTS, ...OTHERS })) {
    check(name, "wide", WIDE, screen);
}
for (const [name, screen] of Object.entries(LISTS)) {
    for (const [size, viewport] of Object.entries(LANDSCAPE_SIZES)) {
        check(name, size, viewport, screen);
    }
}
