import { expect, type Locator, type Page, test } from "@playwright/test";
import type { GameRecordDetail, GameRecordSummary } from "@shogi/api-contract";
import {
    expectNoPageScroll,
    expectReachable,
    expectStill,
    LANDSCAPE_SIZES,
    SIZES,
} from "./layout-fit";
import { installLayoutHooks, routeApi } from "./layout-setup";

installLayoutHooks();
test.use({ locale: "ja-JP" });

type SizeName = Exclude<keyof typeof SIZES, "small">;
const sizeNames = (Object.keys(SIZES) as (keyof typeof SIZES)[]).filter(
    (name): name is SizeName => name !== "small",
);
/** 一覧の欄の中だけを送る大きさ。ほかの大きさではページを送る。 */
const isFill = (name: SizeName): boolean => SIZES[name].width >= 768 && SIZES[name].height >= 600;

const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name });
const footerButtons = (page: Page) => page.locator("[data-list-footer] button");
const firstRow = (page: Page) => page.locator("[data-list-scroll] li").first();

async function prepare(page: Page, name: SizeName, baseURL: string | undefined): Promise<void> {
    if (!baseURL) throw new Error("baseURL がありません");
    await page.setViewportSize(SIZES[name]);
    await routeApi(page, baseURL);
}

/** 行を複製して長い一覧にする。見本の棋譜は数局しか無く、そのままでは欄に収まる。 */
async function lengthenList(page: Page): Promise<void> {
    await firstRow(page).waitFor();
    await page.locator("[data-list-scroll] :is(ul, ol)").evaluate((list) => {
        const rows = [...list.children];
        while (list.children.length < 50) for (const row of rows) list.append(row.cloneNode(true));
    });
}

/** 一覧を途中まで送る。欄の中だけを送る大きさでなければ、ページを送る。 */
async function scrollList(page: Page, name: SizeName): Promise<void> {
    await page.evaluate((fill) => {
        const target = fill
            ? document.querySelector("[data-list-scroll]")
            : document.scrollingElement;
        target?.scrollTo({ top: 600, behavior: "instant" });
    }, isFill(name));
}

const summary = (index: number): GameRecordSummary => ({
    id: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
    roomId: null,
    publicId: `layout-${index}`,
    source: "online_room",
    visibility: "public",
    status: "finished",
    result: { winner: "b", reason: "resign" },
    participants: [
        { seat: "b", userId: null, displayNameSnapshot: "RAMU" },
        { seat: "w", userId: null, displayNameSnapshot: "Long Opponent Name For Layout" },
    ],
    createdAt: "2026-12-01T09:00:00.000Z",
    finishedAt: "2026-12-01T10:30:00.000Z",
});

/** 端末に 30 局残した状態にする。 */
async function seedLocalGames(page: Page): Promise<void> {
    await page.addInitScript(() => {
        const both = (value: unknown) => ({ sente: value, gote: value });
        for (let index = 0; index < 30; index++) {
            const id = `11111111-1111-4111-8111-${String(index).padStart(12, "0")}`;
            const startedAt = 1_766_400_000_000 - index * 3_600_000;
            const record = {
                id,
                startedAt,
                startSfen: "startpos",
                moves: [{ usi: "2g2f" }, { usi: "8c8d" }],
                startPly: 0,
                sides: { sente: { role: "human" }, gote: { role: "engine", engineId: "e" } },
                players: { sente: "あなた", gote: "RAMU" },
                nnue: both({ presetKey: "ramu", nnueId: null }),
                timeSettings: both({ mainMs: 0, byoyomiMs: 5000, incrementMs: 0, enabled: true }),
                searchLimits: both({ kind: "clock" }),
                engineThreads: both(1),
                clocks: both({ mainMs: 0, byoyomiMs: 5000 }),
                hintCount: 0,
                result: {
                    winner: "sente",
                    reason: { kind: "resignation", loser: "gote" },
                    totalMoves: 2,
                },
            };
            localStorage.setItem(
                `ramu-local-game:${id}`,
                JSON.stringify({ v: 1, updatedAt: startedAt, record }),
            );
        }
    });
}

for (const name of sizeNames) {
    test(`観戦の一覧は、長くても条件と足が画面の中にあり、操作で動かない ${name}`, async ({
        page,
        baseURL,
    }) => {
        await prepare(page, name, baseURL);
        await page.goto("/rshogi-viewer");
        await lengthenList(page);
        const controls = {
            終局済みの棋譜: button(page, "終局済みの棋譜"),
            進行中の対局: button(page, /^進行中の対局/),
            検索: button(page, "検索"),
            詳細条件: button(page, /^詳細条件/),
            クリア: button(page, "クリア"),
            もっと読み込む: footerButtons(page).last(),
        };
        await expectReachable(controls);
        if (isFill(name)) await expectNoPageScroll(page);
        // 選択欄の文字は箱の中で切られてもページの幅に出ないので、文字の幅を別に測る。
        const venueSpace = await page
            .getByRole("combobox")
            .first()
            .evaluate((select) => {
                const style = getComputedStyle(select);
                const context = document.createElement("canvas").getContext("2d");
                if (!(select instanceof HTMLSelectElement) || !context)
                    throw new Error("選択欄がありません");
                context.font = style.font;
                const inner =
                    select.clientWidth -
                    parseFloat(style.paddingLeft) -
                    parseFloat(style.paddingRight);
                return inner - context.measureText(select.selectedOptions[0]?.text ?? "").width;
            });
        expect(venueSpace, "対局場所の文字の右の余り（px）").toBeGreaterThanOrEqual(0);

        // 一覧に重ねて開くので、下の行も動かない。
        await expectStill({ ...controls, 一覧の1行目: firstRow(page) }, async () => {
            await controls.詳細条件.click();
            await page.locator("#rshogi-search-event").waitFor();
        });
        await expectReachable({
            イベント: page.locator("#rshogi-search-event"),
            終わり方: page.locator("#rshogi-search-result"),
            この日から: page.locator("#rshogi-search-from"),
            この日まで: page.locator("#rshogi-search-to"),
            検索: controls.検索,
            閉じる: controls.詳細条件,
        });
        await page.keyboard.press("Escape");

        await scrollList(page, name);
        await expectReachable(
            isFill(name) ? controls : { もっと読み込む: controls.もっと読み込む },
        );
    });

    test(`検索しても条件と一覧の場所が動かず、条件が多くてもページ送りが見える ${name}`, async ({
        page,
        baseURL,
    }) => {
        await prepare(page, name, baseURL);
        await page.goto("/rshogi-viewer");
        await firstRow(page).waitFor();
        const player = page.getByPlaceholder("対局者名");
        await player.fill("RAMU");
        await expectStill(
            {
                検索: button(page, "検索"),
                詳細条件: button(page, /^詳細条件/),
                クリア: button(page, "クリア"),
                一覧: page.locator("[data-list-scroll]"),
                足: page.locator("[data-list-footer]"),
            },
            async () => {
                await player.press("Enter");
                await button(page, "対局者名: RAMU を外す").waitFor();
                await page
                    .getByRole("navigation", { name: "検索結果のページネーション" })
                    .waitFor();
            },
            // スマートフォンでは、一覧の高さは行の数で変わる。
            { sizeMayChange: ["一覧"] },
        );

        const conditions = new URLSearchParams({
            name: "RAMU",
            event: "サンプル大会",
            result: "resignation",
            from: "2026-01-01",
            to: "2026-12-31",
        });
        await page.goto(`/rshogi-viewer?${conditions}`);
        const pagination = page.getByRole("navigation", { name: "検索結果のページネーション" });
        await expectReachable({
            名前の条件: button(page, "対局者名: RAMU を外す"),
            クリア: button(page, "クリア"),
            前へ: pagination.getByRole("button", { name: "前へ" }),
            次へ: pagination.getByRole("button", { name: "次へ" }),
        });
        if (isFill(name)) await expectNoPageScroll(page);
        await expect(page.locator("#rshogi-search-detail")).toBeHidden();
    });

    test(`進行中の対局へ切り替えても、切り替えと足が動かない ${name}`, async ({
        page,
        baseURL,
    }) => {
        await prepare(page, name, baseURL);
        await page.goto("/rshogi-viewer");
        await firstRow(page).waitFor();
        const live = button(page, /^進行中の対局/);
        await expectStill(
            {
                終局済みの棋譜: button(page, "終局済みの棋譜"),
                進行中の対局: live,
                足: page.locator("[data-list-footer]"),
            },
            async () => {
                await live.click();
                await page.getByRole("list", { name: "進行中の対局一覧" }).waitFor();
            },
        );
        await lengthenList(page);
        await expectReachable({
            更新: button(page, "更新"),
            もっと読み込む: footerButtons(page).last(),
        });
        if (isFill(name)) await expectNoPageScroll(page);
    });

    test(`棋譜を選ぶ画面でも、詳細条件とページ送りが画面の中にあり、開閉で動かない ${name}`, async ({
        page,
        baseURL,
    }) => {
        await prepare(page, name, baseURL);
        await page.goto("/studies/new");
        await lengthenList(page);
        const search = button(page, "検索");
        const details = button(page, /^詳細条件/);
        const more = footerButtons(page).last();
        await expectReachable({ 検索: search, 詳細条件: details, もっと読み込む: more });
        if (isFill(name)) await expectNoPageScroll(page);
        await expectStill(
            { 検索: search, 詳細条件: details, もっと読み込む: more, 一覧の1行目: firstRow(page) },
            async () => {
                await details.click();
                await page.locator("#rshogi-search-event").waitFor();
            },
        );
        await expectReachable({
            イベント: page.locator("#rshogi-search-event"),
            終わり方: page.locator("#rshogi-search-result"),
            この日から: page.locator("#rshogi-search-from"),
            この日まで: page.locator("#rshogi-search-to"),
        });
        await page.getByPlaceholder("対局者名").fill("RAMU");
        await page.getByPlaceholder("対局者名").press("Enter");
        await button(page, "対局者名: RAMU を外す").waitFor();
        await expectReachable({
            前へ: footerButtons(page).first(),
            次へ: footerButtons(page).last(),
        });
    });

    test(`レーティングと棋士の詳細は、長くてもページ送りが見える ${name}`, async ({
        page,
        baseURL,
    }) => {
        await prepare(page, name, baseURL);
        await page.goto("/rshogi-viewer/players");
        await firstRow(page).waitFor();
        const player = await firstRow(page).getByRole("link").getAttribute("href");
        await lengthenList(page);
        await expectReachable({
            上位: footerButtons(page).first(),
            下位: footerButtons(page).last(),
        });
        if (isFill(name)) await expectNoPageScroll(page);

        await page.goto(player ?? "");
        await lengthenList(page);
        await expectReachable({
            見出し: page.locator("main h1"),
            新しい対局: footerButtons(page).first(),
            古い対局: footerButtons(page).last(),
        });
        if (isFill(name)) await expectNoPageScroll(page);
    });

    test(`端末の対局が多くても、ログインと切り替えが一覧の前にあり、戻ると同じ行に戻る ${name}`, async ({
        page,
        baseURL,
    }) => {
        await prepare(page, name, baseURL);
        await page.route("**/api/games", (route) => route.fulfill({ status: 401, json: {} }));
        await seedLocalGames(page);
        await page.goto("/games");
        await firstRow(page).waitFor();
        const account = button(page, "アカウントの棋譜");
        const local = button(page, "この端末の対局");
        const login = page.locator("main").getByText("Googleでログイン");
        const controls = { アカウントの棋譜: account, この端末の対局: local, ログイン: login };
        await expectReachable({ ...controls, 足: page.locator("[data-list-footer]") });
        if (isFill(name)) await expectNoPageScroll(page);
        await expectStill({ ...controls, 足: page.locator("[data-list-footer]") }, async () => {
            await account.click();
            await expect(page).toHaveURL(/from=account/);
            await expect(page.locator("[data-list-scroll] li")).toHaveCount(0);
        });
        await local.click();

        const row = page.locator("[data-list-scroll] li").nth(19).getByRole("link");
        await row.scrollIntoViewIfNeeded();
        const top = (await row.boundingBox())?.y ?? Number.NaN;
        await row.click();
        await expect(page).toHaveURL(/\/games\/local\//);
        await page.goBack();
        await expect(row).toBeFocused();
        expect(Math.abs(((await row.boundingBox())?.y ?? Number.NaN) - top)).toBeLessThanOrEqual(1);
    });

    test(`公開棋譜の続きの取得に失敗しても、押したボタンも行も動かない ${name}`, async ({
        page,
        baseURL,
    }) => {
        await prepare(page, name, baseURL);
        await page.route(/\/api\/public\/games(\?|$)/, (route) =>
            route.request().url().includes("cursor=")
                ? route.fulfill({ status: 500, json: {} })
                : route.fulfill({
                      json: {
                          games: Array.from({ length: 20 }, (_, index) => summary(index)),
                          nextCursor: "next",
                      },
                  }),
        );
        await page.goto("/public/games");
        await firstRow(page).waitFor();
        const more = footerButtons(page);
        await expectReachable({ もっと見る: more });
        if (isFill(name)) await expectNoPageScroll(page);
        await expectStill({ もっと見る: more, 一覧の1行目: firstRow(page) }, async () => {
            await more.click();
            await page.getByRole("alert").waitFor();
        });
        await expect(more).toHaveText("再試行");
        await expectReachable({ 再試行: more, 理由: page.getByRole("alert") });
    });

    test(`英語でも、選んだ切り替えの太字で隣が動かず、条件とページ送りが切れない ${name}`, async ({
        page,
        baseURL,
    }) => {
        await prepare(page, name, baseURL);
        await page.goto(
            "/en/rshogi-viewer?name=RAMU&result=resignation&from=2026-01-01&to=2026-12-31",
        );
        const live = button(page, /^Live games/);
        await button(page, "Clear").waitFor();
        for (const chip of await page
            .getByRole("list", { name: "Active filters" })
            .locator("button > span:first-child")
            .all())
            expect(
                await chip.evaluate((element) => element.scrollWidth - element.clientWidth),
            ).toBe(0);
        await expectReachable({ 前へ: button(page, "Previous"), 次へ: button(page, "Next") });
        await expectStill(
            { 終局済みの棋譜: button(page, "Finished games"), 進行中の対局: live },
            async () => {
                await live.click();
                await expect(live).toHaveAttribute("aria-pressed", "true");
            },
        );
        expect(
            await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
        ).toBeLessThanOrEqual(0);
    });

    test(`棋譜の詳細は、送らずに全部の操作が使え、公開範囲を変えても動かない ${name}`, async ({
        page,
        baseURL,
    }) => {
        await prepare(page, name, baseURL);
        const detail: GameRecordDetail = {
            ...summary(1),
            visibility: "private",
            source: "import",
            initialSfen: null as unknown as string,
            moves: [],
            kifuText: Array.from({ length: 200 }, (_, index) => `${index + 1} ７六歩(77)`).join(
                "\n",
            ),
            metadata: null,
            startedAt: "2026-12-01T09:00:00.000Z",
        };
        await page.route(/\/api\/games\/[^/]+$/, (route) =>
            route.fulfill({ json: { game: detail } }),
        );
        await page.route(/\/api\/games\/[^/]+\/visibility$/, (route) =>
            route.fulfill({
                json: { game: { id: detail.id, visibility: "unlisted", publicId: "layout-1" } },
            }),
        );
        await page.goto(`/games/${detail.id}`);
        const main = page.locator("main");
        const controls = {
            非公開: main.getByRole("button", { name: "非公開" }),
            限定公開: main.getByRole("button", { name: "限定公開" }),
            公開: main.getByRole("button", { name: "公開", exact: true }),
            棋譜をコピー: main.getByRole("button", { name: "KIF形式でコピー" }),
        };
        await controls.非公開.waitFor();
        await expectReachable(controls);
        await expectNoPageScroll(page);
        await expectStill(controls, async () => {
            await controls.限定公開.click();
            await page.getByText("公開設定を更新しました").waitFor();
        });
        await expectReachable({
            ...controls,
            共有リンクをコピー: main.getByRole("button", { name: "共有リンクをコピー" }),
            開く: main.getByRole("link", { name: "開く" }),
        });
        await expectNoPageScroll(page);

        const kif = page.locator("#game-kif-text");
        if (!isFill(name)) {
            const toggle = main.getByRole("button", { name: "棋譜を表示" });
            await expectStill({ 棋譜をコピー: controls.棋譜をコピー }, async () => {
                await toggle.click();
                await kif.waitFor();
            });
            await expectReachable({ 閉じる: main.getByRole("button", { name: "閉じる" }) });
        }
        await expect(kif).toBeVisible();
        await expectNoPageScroll(page);
        const canScroll = await kif.evaluate((text) => text.scrollHeight > text.clientHeight);
        expect(canScroll, "棋譜は欄の中で送れる").toBe(true);
    });
}

test("イベントで絞り込むボタンは、文字の上下にはみ出して押しても効く pc", async ({
    page,
    baseURL,
}) => {
    await prepare(page, "pc", baseURL);
    await page.goto("/rshogi-viewer");
    const event = page.locator("[data-list-scroll] li button").first();
    await event.waitFor();
    const hits = await event.evaluate((element) => {
        const { left, top, width, height } = element.getBoundingClientRect();
        return [-10, 10].map((offset) => {
            const y = offset < 0 ? top + offset : top + height + offset;
            return element === document.elementFromPoint(left + width / 2, y);
        });
    });
    expect(hits).toEqual([true, true]);
});

for (const name of ["sp", "se", "android"] as const) {
    test(`相手の名前が長くても、短い名前は省略されず 1 行に収まる ${name}`, async ({
        page,
        baseURL,
    }) => {
        await prepare(page, name, baseURL);
        await page.goto("/rshogi-viewer");
        await firstRow(page).waitFor();
        const names = firstRow(page).locator("span[title]");
        const height = (await firstRow(page).boundingBox())?.height;
        for (const [short, long] of [
            [0, 1],
            [1, 0],
        ] as const) {
            await names.nth(short).evaluate((element) => {
                element.textContent = "RAMU";
            });
            await names.nth(long).evaluate((element) => {
                element.textContent = "SuperLongEngineName_2026_Tournament_Edit";
            });
            const cut = await names.nth(short).evaluate((e) => e.scrollWidth > e.clientWidth);
            expect(cut, "短い名前が省略される").toBe(false);
            expect((await firstRow(page).boundingBox())?.height).toBe(height);
        }
    });
}

/** ログイン中の応答と、クラウドの研究ノート 80 件。`failing` に入れた取得だけを失敗させる。 */
async function routeStudies(page: Page, failing: Set<"list" | "more">): Promise<void> {
    const pageSize = 40;
    await page.route("**/api/auth/session", (route) =>
        route.fulfill({
            json: {
                authenticated: true,
                user: { id: "layout-user", displayName: "RAMU", avatarUrl: null },
            },
        }),
    );
    await page.route(
        (url) => url.pathname === "/api/studies",
        (route) => {
            const cursor = new URL(route.request().url()).searchParams.get("cursor");
            if (failing.has(cursor ? "more" : "list"))
                return route.fulfill({ status: 500, json: { error: "x" } });
            const start = cursor ? pageSize : 0;
            return route.fulfill({
                json: {
                    studies: Array.from({ length: pageSize }, (_, index) => ({
                        id: `55555555-5555-4555-8555-${String(start + index).padStart(12, "0")}`,
                        title: `角換わり腰掛け銀の研究 その${start + index + 1}`,
                        origin: { kind: "rshogi_csa", ref: "layout" },
                        meta: { blackName: "RAMU", whiteName: "Long Opponent Name For Layout" },
                        visibility: "private",
                        revision: 1,
                        nodeCount: 120,
                        layerCount: 1,
                        resultCount: 40,
                        updatedAt: new Date(1_766_400_000_000 - (start + index) * 1000),
                    })),
                    nextCursor: cursor ? null : "next",
                },
            });
        },
    );
}

const kifuText = (page: Page) => page.getByRole("textbox", { name: "棋譜のテキスト" });
const createStudyButton = (page: Page) =>
    page.locator("button[type=submit]", { hasText: "研究ノートを作る" });

/** 棋譜を貼って研究ノートを作り、作業画面で「新しいノート」のダイアログを開く。 */
async function openNewNoteDialog(page: Page): Promise<Locator> {
    await page.goto("/studies");
    await kifuText(page).fill("position startpos moves 7g7f 3c3d 2g2f 8c8d");
    await createStudyButton(page).click();
    await page.waitForURL(/\/studies\/[0-9a-f-]{36}$/);
    const menu = button(page, "研究ノートの操作");
    const opener = page.locator("[data-usage-action='study.new_note']");
    await menu.or(opener).filter({ visible: true }).first().waitFor();
    if (await opener.isVisible()) await opener.click();
    else {
        await menu.click();
        await page.getByRole("dialog").getByText("新しいノート").click();
    }
    const dialog = page.getByRole("dialog", { name: "新しい研究ノート" });
    await dialog.waitFor();
    return dialog;
}

const studySizes: [string, { width: number; height: number }][] = [
    ...sizeNames.map((name): [string, (typeof SIZES)[SizeName]] => [name, SIZES[name]]),
    ...Object.entries(LANDSCAPE_SIZES),
];

for (const [name, size] of studySizes) {
    const fill = size.width >= 768 && size.height >= 600;
    const prepareStudies = async (page: Page, baseURL: string | undefined): Promise<void> => {
        if (!baseURL) throw new Error("baseURL がありません");
        await page.setViewportSize(size);
        await routeApi(page, baseURL);
    };

    test(`研究ノートの一覧は、作る操作と続きの読み込みがいつも届き、取り込みと失敗で動かない ${name}`, async ({
        page,
        baseURL,
    }) => {
        await prepareStudies(page, baseURL);
        const failing = new Set<"list" | "more">(["more"]);
        await routeStudies(page, failing);
        await page.goto("/studies");
        await firstRow(page).waitFor();
        const more = footerButtons(page);
        const controls = {
            平手から作る: button(page, "平手から研究ノートを作る"),
            棋譜を取り込む: button(page, "棋譜を取り込む"),
            もっと見る: more,
        };
        const stable = { ...controls, 一覧の1行目: firstRow(page) };
        await expectReachable(stable);
        if (fill) await expectNoPageScroll(page);

        await expectStill(stable, async () => {
            await more.click();
            await page.getByText("続きを読み込めませんでした").waitFor();
        });
        await expect(more).toHaveText("再試行");
        failing.clear();
        await expectStill(stable, async () => {
            await more.click();
            await expect(page.locator("[data-list-scroll] li")).toHaveCount(80);
        });

        // 開いている間、下の画面は役割の名前では探せない。
        const behind = {
            棋譜を取り込む: page.locator("[data-usage-action='studies.import_toggle']"),
            足: page.locator("[data-list-footer]"),
            一覧の1行目: firstRow(page),
        };
        await expectStill(behind, async () => {
            await controls.棋譜を取り込む.click();
            await kifuText(page).waitFor();
        });
        const dialog = page.getByRole("dialog");
        const entries = {
            研究ノートを作る: createStudyButton(page),
            ファイルを選ぶ: dialog.getByRole("button", { name: "ファイルを選ぶ" }),
            観戦の棋譜から選ぶ: dialog.getByRole("link", { name: "観戦の棋譜から選ぶ" }),
            マイ棋譜から選ぶ: dialog.getByRole("link", { name: "マイ棋譜から選ぶ" }),
            棋譜の入力欄: kifuText(page),
        };
        await kifuText(page).fill("こんにちは");
        await expectReachable(entries);
        await expectStill(entries, async () => {
            await entries.研究ノートを作る.click();
            await dialog.getByRole("alert").waitFor();
        });
        await expectReachable({ ...entries, 理由: dialog.getByRole("alert") });
        await page.keyboard.press("Escape");
        await expect(controls.棋譜を取り込む).toBeFocused();
    });

    test(`続きから開いた研究ノートから戻ると、同じ行が同じ高さにある ${name}`, async ({
        page,
        baseURL,
    }) => {
        await prepareStudies(page, baseURL);
        await routeStudies(page, new Set());
        await page.goto("/studies");
        await firstRow(page).waitFor();
        await footerButtons(page).click();
        const row = page.locator("[data-list-scroll] li").nth(59).getByRole("link");
        await row.scrollIntoViewIfNeeded();
        const top = (await row.boundingBox())?.y ?? Number.NaN;
        await row.click();
        await expect(page).toHaveURL(/\/studies\/5555/);
        await page.goBack();
        await expect(row).toBeFocused();
        expect(Math.abs(((await row.boundingBox())?.y ?? Number.NaN) - top)).toBeLessThanOrEqual(1);
    });

    test(`ノートが無いときの取り込みは、クラウドを読めなくても、エラーが出ても送らずに使える ${name}`, async ({
        page,
        baseURL,
    }) => {
        await prepareStudies(page, baseURL);
        await routeStudies(page, new Set(["list"]));
        await page.goto("/studies");
        const main = page.getByRole("main");
        const controls = {
            再試行: button(page, "再試行"),
            平手から作る: button(page, "平手から研究ノートを作る"),
            棋譜の入力欄: kifuText(page),
            研究ノートを作る: createStudyButton(page),
            ファイルを選ぶ: button(page, "ファイルを選ぶ"),
            観戦の棋譜から選ぶ: main.getByRole("link", { name: "観戦の棋譜から選ぶ" }),
            マイ棋譜から選ぶ: main.getByRole("link", { name: "マイ棋譜から選ぶ" }),
        };
        await controls.再試行.waitFor();
        await expectReachable(controls);
        await expectNoPageScroll(page);
        await kifuText(page).fill("こんにちは");
        await expectStill(controls, async () => {
            await controls.研究ノートを作る.click();
            await page.getByText("棋譜として読めません").waitFor();
        });
        await expectReachable(controls);
        await expectNoPageScroll(page);
    });

    test(`新しい研究ノートは、範囲を選び直しても面を移っても、作る操作が動かず画面の中にある ${name}`, async ({
        page,
        baseURL,
    }) => {
        await prepareStudies(page, baseURL);
        const dialog = await openNewNoteDialog(page);
        const visible = (role: "button", name: string) =>
            dialog.getByRole(role, { name }).filter({ visible: true });
        const controls = {
            いまのノートから: dialog.getByRole("tab", { name: "いまのノートから" }),
            "棋譜・局面を読む": dialog.getByRole("tab", { name: "棋譜・局面を読む" }),
            ノートを作る: visible("button", "ノートを作る"),
            キャンセル: visible("button", "キャンセル"),
        };
        const title = dialog.getByRole("textbox", { name: "新しいノートの表題" });
        const analysis = dialog.getByRole("checkbox", { name: /解析結果とコメントも入れる/ });
        await expectReachable({ ...controls, 表題: title, 解析結果: analysis });
        for (const range of [/ノートまるごと/, /この局面だけ/, /開始局面からこの局面まで/]) {
            const radio = dialog.getByRole("radio", { name: range });
            await expectStill({ ...controls, 表題: title, 解析結果: analysis }, async () => {
                await radio.check();
            });
        }
        await expectStill(controls, async () => {
            await controls["棋譜・局面を読む"].click();
            await kifuText(page).waitFor();
        });
        await expectReachable({
            ...controls,
            棋譜の入力欄: kifuText(page),
            ファイルを選ぶ: visible("button", "ファイルを選ぶ"),
        });
        await kifuText(page).fill("こんにちは");
        await expectStill(controls, async () => {
            await controls.ノートを作る.click();
            await dialog.getByText("棋譜として読めません").waitFor();
        });
    });

    test(`マイ棋譜から選ぶ画面は、切り替えと続きの失敗で動かず、足まで届く ${name}`, async ({
        page,
        baseURL,
    }) => {
        await prepareStudies(page, baseURL);
        await routeStudies(page, new Set());
        await seedLocalGames(page);
        await page.route(/\/api\/games(\?|$)/, (route) =>
            route.request().url().includes("cursor=")
                ? route.fulfill({ status: 500, json: {} })
                : route.fulfill({
                      json: {
                          games: Array.from({ length: 20 }, (_, index) => summary(index)),
                          nextCursor: "next",
                      },
                  }),
        );
        await page.goto("/studies/new?from=games");
        await firstRow(page).waitFor();
        const controls = {
            観戦の棋譜: page.locator("#new-study-tab-rshogi"),
            マイ棋譜: page.locator("#new-study-tab-games"),
            アカウントの棋譜: button(page, "アカウントの棋譜"),
            この端末の対局: button(page, "この端末の対局"),
        };
        const more = footerButtons(page);
        await expectReachable({ ...controls, もっと見る: more, 一覧の1行目: firstRow(page) });
        if (fill) await expectNoPageScroll(page);
        await expectStill(
            { ...controls, もっと見る: more, 一覧の1行目: firstRow(page) },
            async () => {
                await more.click();
                await page.getByText("続きを読み込めませんでした").waitFor();
            },
        );
        await expectStill(controls, async () => {
            await controls.この端末の対局.click();
            await expect(page.locator("[data-list-scroll] li")).toHaveCount(30);
        });
    });
}
