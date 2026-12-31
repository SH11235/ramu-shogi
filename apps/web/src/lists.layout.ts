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
    // 棋士の詳細は別のサービスに問い合わせる。結果は配置に関わらず、届かなくてよい。
    await page.route("**/api/public/csa-players/**", (route) =>
        route.fulfill({
            status: 404,
            headers: { "access-control-allow-origin": "*" },
            json: {},
        }),
    );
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

/** 条件の印を外すボタン。狭い幅では、すぐ上の欄に出ている対局場所と対局者名の印を省く。 */
const conditionChips = (page: Page) =>
    page.getByRole("list", { name: "適用中の条件" }).getByRole("button").filter({ visible: true });

/** 欄と画面を途中まで送った量。先頭なら 0。 */
const scrolledBy = (page: Page): Promise<number> =>
    page.evaluate(
        () => (document.querySelector("[data-list-scroll]")?.scrollTop ?? 0) + window.scrollY,
    );

/** 応答を止めておき、`release` で答える。 */
function hold(): { wait: Promise<void>; release: () => void } {
    let release: () => void = () => {};
    const wait = new Promise<void>((resolve) => {
        release = resolve;
    });
    return { wait, release };
}

/** 棋譜サーバーの応答を差し替える。`liveHold`・`playersHold` は、答えるまで待つ約束。 */
async function routeViewerApi(
    page: Page,
    {
        liveCount = 0,
        liveHold,
        playersHold,
    }: { liveCount?: number; liveHold?: Promise<void>; playersHold?: Promise<void> } = {},
): Promise<{ used: () => boolean }> {
    let isUsed = false;
    const game = (id: string) => ({
        game_id: id,
        black_handle: "RAMU",
        white_handle: "SampleEngine",
        started_at_ms: 1_766_400_000_000,
        ended_at_ms: 1_766_401_000_000,
        clock: { kind: "fischer", total_sec: 300, increment_sec: 10 },
        result_kind: "WIN_BLACK",
        end_reason: "RESIGN",
        moves_count: 90,
        source: "wdoor",
    });
    const player = (index: number) => ({
        player_id: `player-${index}`,
        display_name: `Engine-${index}`,
        rating: 3200 - index,
        games: 120,
        wins: 70,
        losses: 40,
        draws: 10,
        last_played_at_ms: 1_766_400_000_000,
    });
    const rows = (prefix: string, count: number) =>
        Array.from({ length: count }, (_, index) => game(`${prefix}-${index}`));
    await page.route(
        (url) => /\/api\/v1\/(games|players)/.test(url.pathname),
        async (route) => {
            isUsed = true;
            const url = new URL(route.request().url());
            const path = url.pathname.replace(/^.*\/api\/v1/, "");
            const number = Number(url.searchParams.get("page") ?? 1);
            const paged = { page: number, total_count: 230 };
            const headers = { "access-control-allow-origin": "*" };
            if (path === "/games/events") return route.fulfill({ headers, json: { events: [] } });
            if (path === "/games/live") {
                await liveHold;
                const start = Number(url.searchParams.get("cursor") ?? 0);
                const end = start + 50;
                return route.fulfill({
                    headers,
                    json: {
                        live_games: rows("live", liveCount).slice(start, end),
                        next_cursor: end < liveCount ? String(end) : null,
                    },
                });
            }
            if (path === "/players") {
                await playersHold;
                const players = Array.from({ length: 50 }, (_, index) => player(index));
                return route.fulfill({
                    headers,
                    json: {
                        ...paged,
                        players,
                        page_size: 50,
                        total_games: 1000,
                        leader: player(0),
                    },
                });
            }
            if (path.startsWith("/players/")) {
                return route.fulfill({
                    headers,
                    json: {
                        ...paged,
                        player: player(1),
                        games: rows(`p${number}`, 20),
                        page_size: 20,
                    },
                });
            }
            if (path === "/games/search" || url.searchParams.has("page")) {
                return route.fulfill({
                    headers,
                    json: { ...paged, games: rows(`s${number}`, 20), page_size: 20 },
                });
            }
            const cursor = Number(url.searchParams.get("cursor") ?? 0);
            return route.fulfill({
                headers,
                json: { games: rows(`r${cursor}`, 50), next_cursor: String(cursor + 50) },
            });
        },
    );
    return { used: () => isUsed };
}

/** 接続先の無い配信は組み込みの見本をその場で出すので、応答を待たせる試験ができない。 */
const NEEDS_VIEWER_API = "VITE_RSHOGI_API_BASE を設定した配信でだけ確かめる";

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
            もっと見る: footerButtons(page).last(),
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
        await expectReachable(isFill(name) ? controls : { もっと見る: controls.もっと見る });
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
            名前の欄: page.getByPlaceholder("対局者名"),
            クリア: button(page, "クリア"),
            前へ: pagination.getByRole("button", { name: "前へ" }),
            次へ: pagination.getByRole("button", { name: "次へ" }),
        });
        for (const chip of await conditionChips(page).all())
            await expectReachable({ [(await chip.getAttribute("aria-label")) ?? "条件"]: chip });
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
            もっと見る: footerButtons(page).last(),
        });
        if (isFill(name)) await expectNoPageScroll(page);
    });

    test(`続きまで読んだ進行中の対局から戻ると、同じ行が同じ高さにある ${name}`, async ({
        page,
        baseURL,
    }) => {
        await prepare(page, name, baseURL);
        const api = await routeViewerApi(page, { liveCount: 120 });
        await page.goto("/rshogi-viewer?live=1");
        await firstRow(page).waitFor();
        test.skip(!api.used(), NEEDS_VIEWER_API);
        await footerButtons(page).click();
        const row = page.locator("[data-list-scroll] li").nth(69).getByRole("button");
        await row.scrollIntoViewIfNeeded();
        const top = (await row.boundingBox())?.y ?? Number.NaN;
        await row.click();
        await expect(page).toHaveURL(/\/rshogi-viewer\/live\/live-69/);
        await expect(row).toBeHidden();
        await page.goBack();
        await expect(row).toBeFocused();
        await expect(footerButtons(page)).toHaveText("もっと見る");
        await expect(page.locator("[data-list-scroll] li")).toHaveCount(100);
        expect(Math.abs(((await row.boundingBox())?.y ?? Number.NaN) - top)).toBeLessThanOrEqual(1);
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
        await expectReachable({ 検索: search, 詳細条件: details, もっと見る: more });
        if (isFill(name)) await expectNoPageScroll(page);
        await expectStill(
            { 検索: search, 詳細条件: details, もっと見る: more, 一覧の1行目: firstRow(page) },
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
        await expect(footerButtons(page)).toHaveCount(2);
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
            .locator("button > span:not([aria-hidden])")
            .filter({ visible: true })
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

/** ログイン中の応答と、クラウドの研究ノート 80 件。`failing` に入れた取得だけを失敗させ、`listHold` まで答えない。 */
async function routeStudies(
    page: Page,
    failing: Set<"list" | "more">,
    listHold?: Promise<void>,
): Promise<void> {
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
        async (route) => {
            await listHold;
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
            局面を並べて作る: button(page, "局面を並べて作る"),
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
        await expect(more).toBeFocused();
        failing.clear();
        await expectStill(stable, async () => {
            await more.click();
            await expect(page.locator("[data-list-scroll] li")).toHaveCount(80);
        });
        await expect(more).toBeFocused();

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
        await expect(page.locator("[data-list-scroll] li")).toHaveCount(0, { timeout: 15_000 });
        await page.goBack();
        await expect(row).toBeFocused();
        expect(Math.abs(((await row.boundingBox())?.y ?? Number.NaN) - top)).toBeLessThanOrEqual(1);
    });

    test(`続きから開いた研究ノートへ戻ったときに続きを読めなければ、足の再試行でその行まで読む ${name}`, async ({
        page,
        baseURL,
    }) => {
        await prepareStudies(page, baseURL);
        const failing = new Set<"list" | "more">();
        await routeStudies(page, failing);
        await page.goto("/studies");
        await firstRow(page).waitFor();
        const more = footerButtons(page);
        const rows = page.locator("[data-list-scroll] li");
        await more.click();
        await rows.nth(59).getByRole("link").click();
        await expect(rows).toHaveCount(0, { timeout: 15_000 });
        failing.add("more");
        await page.goBack();
        await expect(page.getByText("続きを読み込めませんでした")).toBeVisible();
        await expect(rows).toHaveCount(40);
        await expectReachable({ 再試行: more });
        failing.clear();
        await expectStill({ 再試行: more, 一覧の1行目: firstRow(page) }, async () => {
            await more.click();
            await expect(rows).toHaveCount(80);
        });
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
            局面を並べて作る: button(page, "局面を並べて作る"),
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
        const labels = await dialog.locator("svg text").evaluateAll((texts) =>
            texts
                .filter((text): text is SVGTextElement => text.checkVisibility())
                .map((text) => {
                    const scale = text.getScreenCTM()?.a ?? 0;
                    return Number.parseFloat(getComputedStyle(text).fontSize) * scale;
                }),
        );
        if (fill) expect(labels.length).toBeGreaterThan(0);
        for (const label of labels) expect(label, "図の文字（px）").toBeGreaterThanOrEqual(12);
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
            局面を並べて作る: visible("button", "局面を並べて作る"),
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

    for (const [players, black, white] of [
        ["短い名前", "RAMU", "guest"],
        [
            "長い名前どうし",
            "SuperLongEngineName_2026_Edition",
            "あいうえおかきくけこさしすせそたちつてと",
        ],
    ] as const) {
        test(`棋譜の詳細は、送らずに全部の操作が使え、公開範囲を変えても動かない ${players} ${name}`, async ({
            page,
            baseURL,
        }) => {
            await prepareStudies(page, baseURL);
            const detail: GameRecordDetail = {
                ...summary(1),
                visibility: "private",
                source: "import",
                participants: [
                    { seat: "b", userId: null, displayNameSnapshot: black },
                    { seat: "w", userId: null, displayNameSnapshot: white },
                ],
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
            const toggle = main.getByRole("button", { name: "棋譜を表示" });
            if (await toggle.isVisible()) {
                // 残りの高さが足りないときだけ、本文を開くまで出さない。
                const room = await toggle.evaluate((element) => {
                    const panel = element.closest("section");
                    if (!panel) throw new Error("棋譜の面がありません");
                    return (
                        panel.getBoundingClientRect().bottom -
                        element.getBoundingClientRect().bottom
                    );
                });
                expect(room, "本文を出せる高さを空けたままにしない（px）").toBeLessThan(105);
                await expectStill({ 棋譜をコピー: controls.棋譜をコピー }, async () => {
                    await toggle.click();
                    await kif.waitFor();
                });
                await expectReachable({ 閉じる: main.getByRole("button", { name: "閉じる" }) });
                // 本文に隠れた公開設定へは、キー操作でも移れない。
                await page.keyboard.press("Shift+Tab");
                await expect(controls.棋譜をコピー).toBeFocused();
                await page.keyboard.press("Shift+Tab");
                const covered = await kif.evaluate((text) => {
                    const box = text.getBoundingClientRect();
                    const focused = document.activeElement?.getBoundingClientRect();
                    return (
                        !!focused &&
                        focused.bottom > box.top &&
                        focused.top < box.bottom &&
                        focused.right > box.left &&
                        focused.left < box.right
                    );
                });
                expect(covered, "隠れた操作へフォーカスが移る").toBe(false);
            } else {
                await expectReachable({ ...controls, 棋譜: kif });
            }
            await expect(kif).toBeVisible();
            await expectNoPageScroll(page);
            const canScroll = await kif.evaluate((text) => text.scrollHeight > text.clientHeight);
            expect(canScroll, "棋譜は欄の中で送れる").toBe(true);
        });
    }

    if (size.width > size.height) {
        test(`0 件のとき、作る操作が欄の右端に揃う ${name}`, async ({ page, baseURL }) => {
            await prepareStudies(page, baseURL);
            await page.goto("/studies");
            await kifuText(page).waitFor();
            const right = (target: Locator) =>
                target.evaluate((element) => Math.round(element.getBoundingClientRect().right));
            expect(await right(button(page, "局面を並べて作る"))).toBe(
                await right(page.locator("section").filter({ has: kifuText(page) })),
            );
        });
    }

    test(`クラウドの一覧が遅れて届いても、作る操作が動かず、0 件の画面を挟まない ${name}`, async ({
        page,
        baseURL,
    }) => {
        await prepareStudies(page, baseURL);
        const { wait, release } = hold();
        await routeStudies(page, new Set(), wait);
        await page.goto("/studies");
        const start = button(page, "平手から研究ノートを作る");
        await page.getByRole("main").getByText("読み込み中").first().waitFor();
        await expect(kifuText(page)).toHaveCount(0);
        await expectStill(
            {
                平手から作る: start,
                局面を並べて作る: button(page, "局面を並べて作る"),
                棋譜を取り込む: button(page, "棋譜を取り込む"),
            },
            async () => {
                release();
                await firstRow(page).waitFor();
            },
        );
    });

    test(`一覧の失敗の知らせは、長くても作る操作と足に重ならない ${name}`, async ({
        page,
        baseURL,
    }) => {
        await prepareStudies(page, baseURL);
        await routeStudies(page, new Set());
        await page.route(/\/api\/studies\/[^/]+$/, (route) =>
            route.fulfill({ status: 500, json: { error: "x" } }),
        );
        await page.goto("/studies");
        await firstRow(page).waitFor();
        await firstRow(page).getByRole("button", { name: /削除/ }).click();
        await page.getByRole("alertdialog").getByRole("button", { name: /削除/ }).click();
        const alert = page.getByRole("alert").filter({ has: page.getByRole("button") });
        await alert.waitFor();
        await alert
            .locator("p, span")
            .first()
            .evaluate((element) => {
                element.textContent =
                    "ノートを保存できませんでした。空き容量を確かめてください。".repeat(8);
            });
        await expectReachable({
            知らせ: alert,
            平手から作る: button(page, "平手から研究ノートを作る"),
            局面を並べて作る: button(page, "局面を並べて作る"),
            棋譜を取り込む: button(page, "棋譜を取り込む"),
            もっと見る: footerButtons(page),
        });
    });
}

for (const name of sizeNames) {
    test(`続きを読む間にログインが切れても、行も足も動かず、ログインし直せる ${name}`, async ({
        page,
        baseURL,
    }) => {
        await prepare(page, name, baseURL);
        await seedLocalGames(page);
        await page.route(/\/api\/games(\?|$)/, (route) =>
            route.request().url().includes("cursor=")
                ? route.fulfill({ status: 401, json: {} })
                : route.fulfill({
                      json: {
                          games: Array.from({ length: 20 }, (_, index) => summary(index)),
                          nextCursor: "next",
                      },
                  }),
        );
        await page.goto("/games");
        await firstRow(page).waitFor();
        const login = page.getByRole("link", { name: "ログインし直す" });
        await expectStill(
            {
                足: page.locator("[data-list-footer]"),
                一覧の1行目: firstRow(page),
                この端末の対局: button(page, "この端末の対局"),
            },
            async () => {
                await footerButtons(page).click();
                await login.waitFor();
            },
        );
        await expect(page.locator("[data-list-scroll] li")).toHaveCount(20);
        await expectReachable({ ログインし直す: login });
        await expect(login).toBeFocused();
    });

    test(`一覧を読めなくても、画面を替えずに欄の中で読み直せる ${name}`, async ({
        page,
        baseURL,
    }) => {
        await prepare(page, name, baseURL);
        let failing = true;
        await page.route(/\/api\/public\/games(\?|$)/, (route) =>
            failing
                ? route.fulfill({ status: 500, json: {} })
                : route.fulfill({ json: { games: [summary(1)], nextCursor: null } }),
        );
        await page.goto("/public/games");
        const heading = page.getByRole("main").getByRole("heading", { level: 1 });
        await page.getByRole("alert").waitFor();
        await expectReachable({ 見出し: heading, 再試行: button(page, "再試行") });
        failing = false;
        await expectStill({ 見出し: heading }, async () => {
            await button(page, "再試行").click();
            await firstRow(page).waitFor();
        });
    });
}

for (const [name, size] of [
    ...Object.entries(LANDSCAPE_SIZES),
    ["landscape-330", { width: 812, height: 330 }],
] as const) {
    for (const [source, path] of [
        ["観戦の棋譜", "/rshogi-viewer"],
        ["観戦の棋譜から作る画面", "/studies/new"],
    ] as const) {
        test(`横に倒しても、${source}を読めなかったときの再試行が足に隠れない ${name}`, async ({
            page,
            baseURL,
        }) => {
            await prepare(page, "sp", baseURL);
            await page.setViewportSize(size);
            let isUsed = false;
            await page.route(/\/api\/v1\/games(\?|$)/, (route) => {
                isUsed = true;
                return route.fulfill({
                    status: 500,
                    headers: { "access-control-allow-origin": "*" },
                    json: {},
                });
            });
            await page.goto(path);
            const retry = button(page, "再試行");
            await retry.or(firstRow(page)).first().waitFor();
            test.skip(!isUsed, NEEDS_VIEWER_API);
            await expectReachable({
                失敗の文: page.locator("[data-list-scroll] [role=alert]"),
                再試行: retry,
            });
        });
    }
}

for (const [name, size] of [
    ["tablet-768", { width: 768, height: 1024 }],
    ["tablet-820", { width: 820, height: 1180 }],
    ["sp", SIZES.sp],
    ["android", SIZES.android],
    ["landscape-812", LANDSCAPE_SIZES["landscape-812"]],
] as const) {
    test(`条件を全部入れても、印どうしが重ならず、どれも送らずに外せる ${name}`, async ({
        page,
        baseURL,
    }) => {
        await prepare(page, "sp", baseURL);
        await page.setViewportSize(size);
        const conditions = new URLSearchParams({
            name: "RAMU",
            venue: "other",
            event: "サンプル大会",
            result: "resignation",
            from: "2026-01-01",
            to: "2026-12-31",
        });
        await page.goto(`/rshogi-viewer?${conditions}`);
        await conditionChips(page).first().waitFor();
        const chips = await conditionChips(page).all();
        expect(chips.length, "欄に出ていない 4 つの条件").toBe(4);
        let right = 0;
        for (const chip of chips) {
            await expectReachable({ 条件の印: chip });
            const box = await chip.boundingBox();
            expect(box?.x, "左隣の印の右端より右").toBeGreaterThanOrEqual(right);
            expect(box?.width, "文字を読める幅（px）").toBeGreaterThanOrEqual(48);
            right = (box?.x ?? 0) + (box?.width ?? 0);
        }
    });
}

for (const [name, size] of [
    ["sp", SIZES.sp],
    ["short", SIZES.short],
    ["landscape-812", LANDSCAPE_SIZES["landscape-812"]],
] as const) {
    test(`一覧の足は画面の端まで敷き、件数の始まりが行とそろう ${name}`, async ({
        page,
        baseURL,
    }) => {
        await prepare(page, "sp", baseURL);
        await page.setViewportSize(size);
        await page.goto("/rshogi-viewer");
        await lengthenList(page);
        const footer = await page.locator("[data-list-footer]").boundingBox();
        expect(footer?.x).toBe(0);
        expect(footer?.width).toBe(await page.evaluate(() => document.body.clientWidth));
        const left = (target: Locator): Promise<number> =>
            target.evaluate((element) => {
                const range = document.createRange();
                range.selectNodeContents(element);
                return range.getBoundingClientRect().left;
            });
        const count = await left(page.locator("[data-list-footer] p"));
        const row = await left(
            firstRow(page).getByText(/手$/).filter({ visible: true }).locator(".."),
        );
        expect(Math.abs(count - row)).toBeLessThanOrEqual(1);
    });
}

for (const name of ["laptop", "short"] as const) {
    for (const liveCount of [0, 3, 20]) {
        test(`進行中の対局 ${liveCount} 局が遅れて届いても、条件と一覧と足が動かない ${name}`, async ({
            page,
            baseURL,
        }) => {
            await prepare(page, name, baseURL);
            const { wait, release } = hold();
            const api = await routeViewerApi(page, { liveCount, liveHold: wait });
            await page.goto("/rshogi-viewer");
            await firstRow(page).waitFor();
            test.skip(!api.used(), NEEDS_VIEWER_API);
            const live = button(page, /^進行中の対局/);
            await expectStill(
                {
                    終局済みの棋譜: button(page, "終局済みの棋譜"),
                    進行中の対局: live,
                    検索: button(page, "検索"),
                    詳細条件: button(page, /^詳細条件/),
                    クリア: button(page, "クリア"),
                    一覧の1行目: firstRow(page),
                    もっと見る: footerButtons(page).last(),
                },
                async () => {
                    release();
                    await expect(live).toHaveText(new RegExp(`${liveCount}$`));
                },
            );
        });
    }

    test(`レーティングが遅れて届いても、列見出しとページ送りが動かない ${name}`, async ({
        page,
        baseURL,
    }) => {
        await prepare(page, name, baseURL);
        const { wait, release } = hold();
        const api = await routeViewerApi(page, { playersHold: wait });
        await page.goto("/rshogi-viewer/players");
        await footerButtons(page).last().waitFor();
        await page.waitForTimeout(300);
        test.skip(!api.used(), NEEDS_VIEWER_API);
        await expectStill(
            {
                見出し: page.locator("main h1"),
                列見出し: page.getByText("レート", { exact: true }).first(),
                上位: footerButtons(page).first(),
                下位: footerButtons(page).last(),
            },
            async () => {
                release();
                await firstRow(page).waitFor();
            },
        );
    });

    test(`同じ条件で検索し直しても、履歴でページを戻っても、一覧を先頭から見せる ${name}`, async ({
        page,
        baseURL,
    }) => {
        await prepare(page, name, baseURL);
        const api = await routeViewerApi(page);
        await page.goto("/rshogi-viewer?name=RAMU");
        await firstRow(page).waitFor();
        test.skip(!api.used(), NEEDS_VIEWER_API);
        const range = page.locator("[data-list-footer] p");
        await scrollList(page, name);
        await expect.poll(() => scrolledBy(page)).toBeGreaterThan(0);
        // 条件の欄はページと一緒に送れるので、送らずに押す。
        await page.locator("[data-usage-action='viewer.search']").dispatchEvent("click");
        await expect.poll(() => scrolledBy(page)).toBe(0);

        for (const url of ["/rshogi-viewer?name=RAMU", "/rshogi-viewer/players/player-1"]) {
            await page.goto(url);
            await firstRow(page).waitFor();
            await footerButtons(page).last().click();
            await expect(range).toHaveText(/21|^2 \//);
            await scrollList(page, name);
            await expect.poll(() => scrolledBy(page)).toBeGreaterThan(0);
            await page.goBack();
            await expect(range).not.toHaveText(/21|^2 \//);
            await expect.poll(() => scrolledBy(page)).toBe(0);
        }
    });

    test(`ページの取得に 2 回失敗しても操作は動かず、出せた後は「戻る」1 回で前のページへ戻る ${name}`, async ({
        page,
        baseURL,
    }) => {
        await prepare(page, name, baseURL);
        const api = await routeViewerApi(page);
        let failures = 0;
        let answer: Promise<void> | undefined;
        await page.route(
            (url) => /\/api\/v1\//.test(url.pathname) && url.searchParams.get("page") === "2",
            async (route) => {
                await answer;
                return failures-- > 0 ? route.abort() : route.fallback();
            },
        );
        const next = footerButtons(page).last();
        const range = page.locator("[data-list-footer] p");
        for (const url of [
            "/rshogi-viewer?name=RAMU",
            "/rshogi-viewer/players",
            "/rshogi-viewer/players/player-1",
        ]) {
            await page.goto(url);
            await firstRow(page).waitFor();
            test.skip(!api.used(), NEEDS_VIEWER_API);
            const first = (await range.textContent()) ?? "";
            const historyLength = await page.evaluate(() => history.length);
            const opened = page.url();
            failures = 2;
            const parts = { 前へ: footerButtons(page).first(), 次へ: next, 行: firstRow(page) };
            for (let attempt = 0; attempt < 2; attempt++) {
                const { wait, release } = hold();
                answer = wait;
                await expectStill(parts, async () => {
                    await next.click();
                    await expect(button(page, "読み込み中...")).toBeVisible();
                });
                await expectStill(parts, async () => {
                    release();
                    await expect(button(page, "再試行")).toBeVisible();
                    await expect(page.locator("[data-list-footer] [role=alert]")).toBeVisible();
                });
                expect(page.url()).toBe(opened);
            }
            await next.click();
            await expect(page).toHaveURL(/[?&]page=2/);
            expect(await page.evaluate(() => history.length)).toBe(historyLength + 1);
            await page.goBack();
            await expect(range).toHaveText(first);
            await expect(page).toHaveURL(opened);
        }
    });

    test(`観戦の棋譜とマイ棋譜を行き来しても、続きまで読んだ行が残る ${name}`, async ({
        page,
        baseURL,
    }) => {
        await prepare(page, name, baseURL);
        const api = await routeViewerApi(page);
        await page.goto("/studies/new");
        await firstRow(page).waitFor();
        test.skip(!api.used(), NEEDS_VIEWER_API);
        const rows = page.locator("[data-list-scroll] li");
        await footerButtons(page).last().click();
        await expect(rows).toHaveCount(100);
        await page.locator("#new-study-tab-games").click();
        await expect(rows).not.toHaveCount(100);
        await page.locator("#new-study-tab-rshogi").click();
        await expect(rows).toHaveCount(100);
    });
}

for (const path of ["/rshogi-viewer/", "/Rshogi-Viewer", "/en/rshogi-viewer/"]) {
    test(`${path} で開いても、進行中の対局と終局済みの棋譜を何度でも切り替えられる`, async ({
        page,
        baseURL,
    }) => {
        await prepare(page, sizeNames[0], baseURL);
        const api = await routeViewerApi(page, { liveCount: 3 });
        await page.goto(path);
        await firstRow(page).waitFor();
        test.skip(!api.used(), NEEDS_VIEWER_API);
        const [finished, live] = [0, 1].map((index) =>
            page.locator("main [aria-pressed]").nth(index),
        );
        for (let round = 0; round < 2; round++) {
            await live.click();
            await expect(live).toHaveAttribute("aria-pressed", "true");
            await expect(page.locator("[data-list-scroll] li")).toHaveCount(3);
            await finished.click();
            await expect(finished).toHaveAttribute("aria-pressed", "true");
            await expect(page.locator("[data-list-scroll] li")).toHaveCount(50);
        }
    });
}

for (const name of sizeNames) {
    test(`マイ棋譜と観戦の棋譜を行き来しても、続きの行と、検索していない入力が残る ${name}`, async ({
        page,
        baseURL,
    }) => {
        await prepare(page, name, baseURL);
        await routeStudies(page, new Set());
        await page.route(/\/api\/games(\?|$)/, (route) => {
            const start = route.request().url().includes("cursor=") ? 20 : 0;
            return route.fulfill({
                json: {
                    games: Array.from({ length: 20 }, (_, index) => summary(start + index)),
                    nextCursor: `after-${start}`,
                },
            });
        });
        await page.goto("/studies/new");
        const player = page.getByRole("textbox", { name: "名前" });
        await player.fill("RA");
        const rows = page.locator("[data-list-scroll] li");
        await page.locator("#new-study-tab-games").click();
        await expect(rows).toHaveCount(20);
        await footerButtons(page).click();
        await expect(rows).toHaveCount(40);
        await page.locator("#new-study-tab-rshogi").click();
        await expect(player).toHaveValue("RA");
        await page.locator("#new-study-tab-games").click();
        await expect(rows).toHaveCount(40);
    });
}

for (const [path, held] of [
    ["/games", /\/api\/games(\?|$)/],
    ["/public/games", /\/api\/public\/games(\?|$)/],
    ["/studies", /\/StudiesPage(-[^/]+\.js|\.tsx)(\?|$)/],
] as const) {
    for (const name of ["pc", "laptop"] as const) {
        test(`読み込みを待つ画面から一覧に替わっても、見出しが動かない ${path} ${name}`, async ({
            page,
            baseURL,
        }) => {
            await prepare(page, name, baseURL);
            await routeStudies(page, new Set());
            const { wait, release } = hold();
            await page.route(held, async (route) => {
                await wait;
                await (path === "/studies"
                    ? route.fallback()
                    : route.fulfill({ json: { games: [summary(0)], nextCursor: null } }));
            });
            await page.goto(path, { waitUntil: "commit" });
            await page.locator("main [role=status]").waitFor();
            await page.waitForFunction(() => getComputedStyle(document.body).marginLeft === "0px");
            const heading = page.getByRole("heading", { level: 1 });
            const before = await heading.boundingBox();
            release();
            await firstRow(page).waitFor();
            const after = await heading.boundingBox();
            expect(Math.abs((after?.x ?? Number.NaN) - (before?.x ?? 0))).toBeLessThanOrEqual(2);
            expect(Math.abs((after?.y ?? Number.NaN) - (before?.y ?? 0))).toBeLessThanOrEqual(2);
        });
    }
}

test("英語の研究ノートの一覧は、行の項目を途中で切らない short", async ({ page, baseURL }) => {
    await prepare(page, "short", baseURL);
    await routeStudies(page, new Set());
    await page.goto("/privacy?set-locale=en");
    await page.goto("/studies");
    await firstRow(page).waitFor();
    await expect(button(page, "Import record")).toBeVisible();
    const cut = await firstRow(page)
        .getByText(/^Updated/)
        .evaluate((element) => element.scrollWidth - element.clientWidth);
    expect(cut).toBeLessThanOrEqual(0);
    await expect(firstRow(page).getByText(/^Updated/)).toBeInViewport({ ratio: 0.99 });
});
