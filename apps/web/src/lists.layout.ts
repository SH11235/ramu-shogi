import { expect, type Locator, type Page, test } from "@playwright/test";
import type { GameRecordDetail, GameRecordSummary } from "@shogi/api-contract";
import { localizePath } from "@shogi/i18n";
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

/** 条件の欄を一覧の左にいつも出す大きさ。ほかの大きさでは、条件の箱を押して面を開く。 */
const isSide = ({ width, height }: { width: number; height: number }): boolean =>
    width >= 1024 && height >= 600;

const filterBox = (page: Page) => page.locator("[data-usage-action='viewer.search_detail']");
const filterFields = (page: Page) => ({
    対局者名: page.getByLabel("対局者名", { exact: true }),
    イベント: page.getByLabel("イベント", { exact: true }),
    対局場所: page.getByLabel("対局場所", { exact: true }),
    終わり方: page.getByLabel("終わり方", { exact: true }),
    この日から: page.getByLabel("終局した日（この日から）"),
    この日まで: page.getByLabel("終局した日（この日まで）"),
});
/** 面を開かなくても、いつも見えている条件の操作。 */
const filterControls = (page: Page, name: SizeName): Record<string, Locator> => ({
    ...(isSide(SIZES[name]) ? filterFields(page) : { 条件の箱: filterBox(page) }),
    すべて外す: button(page, "すべて外す"),
});
const sheetSubmit = (page: Page) => page.getByRole("dialog").locator("button[type=submit]");

/** 条件の欄を触れるようにする。面を開く大きさでは、開く動きが終わるまで待つ。 */
async function openFilters(page: Page, name: SizeName): Promise<void> {
    if (isSide(SIZES[name])) return;
    await filterBox(page).dispatchEvent("click");
    await settleSheet(page);
}

/** 面を開いても、後ろの一覧と条件の箱が動かないことを確かめる。 */
async function openFiltersStill(page: Page, name: SizeName): Promise<void> {
    if (isSide(SIZES[name])) return;
    await expectStill(
        {
            条件の箱: filterBox(page),
            一覧の1行目: firstRow(page),
            もっと見る: footerButtons(page).last(),
        },
        () => openFilters(page, name),
    );
}

async function settleSheet(page: Page): Promise<void> {
    await page.getByRole("dialog").evaluate(async (dialog) => {
        await Promise.all(dialog.getAnimations().map((animation) => animation.finished));
    });
}

/** 面と左の欄が、送らずに全部入っていることを確かめる。 */
async function expectFiltersFit(page: Page): Promise<void> {
    const hidden = await page
        .locator("form")
        .first()
        .evaluate((form) => {
            const scroller = form.closest("[role=dialog]") ? form.parentElement : form;
            return scroller ? scroller.scrollHeight - scroller.clientHeight : Number.NaN;
        });
    expect(hidden, "条件の欄の隠れた高さ（px）").toBeLessThanOrEqual(0);
}

/** 面の中で日付の前後が逆でも、理由が 1 行で欄の左端にそろい、面の中を送らずに済むことを確かめる。 */
async function expectReversedDatesFit(page: Page, locale: string): Promise<void> {
    await page.locator("form input[type=date]").last().fill("2026-01-01");
    await sheetSubmit(page).click();
    const error = page.locator("form [role=alert]");
    await expect(error).toBeVisible();
    const { height, indent } = await error.evaluate((element) => {
        const box = element.getBoundingClientRect();
        const frame = document.querySelector("form fieldset")?.getBoundingClientRect();
        return { height: box.height, indent: box.left - (frame?.left ?? Number.NaN) };
    });
    expect(height, `${locale}: 理由の文の高さ（px）`).toBeLessThanOrEqual(17);
    expect(Math.abs(indent), `${locale}: 理由の文と欄の左端のずれ（px）`).toBeLessThanOrEqual(1);
    await expectFiltersFit(page);
}

/** 条件の欄で見えている字の大きさ。縮めて見せる欄は、縮めた後の大きさで数える。 */
const shownFontSizes = (page: Page): Promise<number[]> =>
    page
        .locator("form")
        .first()
        .evaluate((form) => {
            const shown = [
                ...form.querySelectorAll<HTMLElement>("input, span[aria-hidden]"),
            ].filter(
                (element) =>
                    element.getClientRects().length > 0 &&
                    element.textContent !== "–" &&
                    !element.closest("a") &&
                    getComputedStyle(element).visibility === "visible" &&
                    getComputedStyle(element).color !== "rgba(0, 0, 0, 0)",
            );
            const sizes = shown.map((element) => {
                const scale = element.getBoundingClientRect().width / element.offsetWidth;
                return Math.round(Number.parseFloat(getComputedStyle(element).fontSize) * scale);
            });
            return [...new Set(sizes)];
        });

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

/**
 * 棋譜サーバーの応答を差し替える。`liveHold`・`playersHold`・`searchHold` は、答えるまで待つ約束。
 * `searchTotal` は、検索の条件に合う棋譜の数。
 */
async function routeViewerApi(
    page: Page,
    {
        liveCount = 0,
        liveHold,
        playersHold,
        searchHold,
        searchTotal = () => 230,
        events = [],
    }: {
        liveCount?: number;
        liveHold?: Promise<void>;
        playersHold?: Promise<void>;
        searchHold?: () => Promise<void> | undefined;
        searchTotal?: (conditions: URLSearchParams) => number;
        events?: readonly unknown[];
    } = {},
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
            if (path === "/games/events") return route.fulfill({ headers, json: { events } });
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
            if (path === "/games/search") {
                await searchHold?.();
                const total = searchTotal(url.searchParams);
                const hasNext = number * 20 < total;
                return route.fulfill({
                    headers,
                    json: {
                        games: rows(`s${number}`, Math.min(20, total - (number - 1) * 20)),
                        page: number,
                        page_size: 20,
                        has_next: hasNext,
                        total_count: total,
                    },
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

/** 検索の結果が出るまで待つ。差し替えた応答なら複数のページがあるので、ページ送りが出るまで待って true を返す。 */
async function searchSettled(page: Page, api: { used: () => boolean }): Promise<boolean> {
    await expect(page.locator("[data-list-scroll] > *").first()).toBeVisible();
    await expect(page.locator("[data-list-scroll] [aria-busy]")).toHaveCount(0);
    if (api.used()) await expect(footerButtons(page)).toHaveCount(2);
    return api.used();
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
            ...filterControls(page, name),
            もっと見る: footerButtons(page).last(),
        };
        await expectReachable(controls);
        if (isFill(name)) await expectNoPageScroll(page);
        await openFiltersStill(page, name);
        await expectReachable(filterFields(page));
        await expectFiltersFit(page);
        if (!isSide(SIZES[name])) {
            await expectReachable({
                決定: sheetSubmit(page),
                やめる: button(page, "キャンセル"),
            });
            // 今の条件は面の欄に出ているので、後ろの箱に同じ値を見せない。
            await expect(filterBox(page).locator("span").first()).toBeHidden();
        }
        await page.keyboard.press("Escape");
        await expect(page.getByRole("dialog")).toBeHidden();

        await scrollList(page, name);
        await expectReachable(isFill(name) ? controls : { もっと見る: controls.もっと見る });
    });

    test(`条件を選んでも、0 件でも、外しても、条件と一覧の場所が動かず、条件が多くてもページ送りが見える ${name}`, async ({
        page,
        baseURL,
    }) => {
        await prepare(page, name, baseURL);
        const api = await routeViewerApi(page, {
            searchTotal: (conditions) =>
                Number(conditions.get("to") ?? Infinity) < Date.UTC(2021, 0) ? 0 : 47,
        });
        await page.goto("/rshogi-viewer");
        await firstRow(page).waitFor();
        const still = {
            ...filterControls(page, name),
            一覧: page.locator("[data-list-scroll]"),
            足: page.locator("[data-list-footer]"),
        };
        // スマートフォンでは、一覧の高さは行の数で変わる。
        const options = { sizeMayChange: ["一覧"] } as const;
        const fields = filterFields(page);
        const steps: [string, () => Promise<unknown>][] = [
            [
                "名前",
                async () => {
                    await fields.対局者名.fill("RAMU");
                    await fields.対局者名.press("Enter");
                },
            ],
            [
                "終わり方",
                async () => {
                    await fields.終わり方.selectOption("resignation");
                    if (!isSide(SIZES[name])) await sheetSubmit(page).click();
                },
            ],
            [
                "日付",
                async () => {
                    await fields.この日から.fill("2020-01-01");
                    await fields.この日から.press("Enter");
                },
            ],
            [
                "0 件",
                async () => {
                    await fields.この日まで.fill("2020-01-02");
                    await fields.この日まで.press("Enter");
                },
            ],
        ];
        for (const [, act] of steps) {
            await expectStill(
                still,
                async () => {
                    await openFilters(page, name);
                    await act();
                    await expect(page.getByRole("dialog")).toBeHidden();
                    await expect(page.locator("[data-list-scroll] [aria-busy]")).toHaveCount(0);
                    await expect(page.getByRole("status")).toHaveText(/^検索結果/);
                },
                options,
            );
        }
        await expectStill(
            still,
            async () => {
                await button(page, "すべて外す").click();
                await expect(button(page, "もっと見る")).toBeVisible();
            },
            options,
        );
        await expect(button(page, "すべて外す")).toBeDisabled();

        const conditions = new URLSearchParams({
            name: "RAMU",
            event: "サンプル大会",
            result: "resignation",
            from: "2026-01-01",
            to: "2026-12-31",
        });
        await page.goto(`/rshogi-viewer?${conditions}`);
        const pagination = page.getByRole("navigation", { name: "検索結果のページネーション" });
        // 組み込みの見本は 1 ページに収まり、ページ送りを出さない。
        const isPaged = await searchSettled(page, api);
        await expectReachable({
            ...filterControls(page, name),
            足: page.locator("[data-list-footer]"),
            ...(isPaged && {
                前へ: pagination.getByRole("button", { name: "前へ" }),
                次へ: pagination.getByRole("button", { name: "次へ" }),
            }),
        });
        if (isFill(name)) await expectNoPageScroll(page);
    });

    test(`1 ページ・複数のページ・0 件・検索中のどれでも、足の場所と高さが変わらない ${name}`, async ({
        page,
        baseURL,
    }) => {
        await prepare(page, name, baseURL);
        const totals: Record<string, number> = { RAMU: 47, ONE: 7, NONE: 0 };
        let answer: Promise<void> | undefined;
        const api = await routeViewerApi(page, {
            searchHold: () => answer,
            searchTotal: (conditions) => totals[conditions.get("name") ?? ""],
        });
        await page.goto("/rshogi-viewer?name=RAMU");
        await firstRow(page).waitFor();
        test.skip(!api.used(), NEEDS_VIEWER_API);
        const footer = page.locator("[data-list-footer]");
        const still = { ...filterControls(page, name), 足: footer };
        await expect(footer).toHaveText(/^47件中 1-20件/);
        await expectReachable({ 前へ: button(page, "前へ"), 次へ: button(page, "次へ") });
        await expectStill(still, async () => {
            await button(page, "次へ").click();
            await expect(footer).toHaveText(/^47件中 21-40件/);
            await button(page, "次へ").click();
            await expect(footer).toHaveText(/^47件中 41-47件/);
        });
        await expect(button(page, "次へ")).toHaveAttribute("aria-disabled", "true");

        const player = filterFields(page).対局者名;
        for (const [value, text, buttons] of [
            ["ONE", /^7件$/, 0],
            ["RAMU", /^47件中 1-20件/, 2],
            ["NONE", /^$/, 0],
            ["ONE", /^7件$/, 0],
        ] as const) {
            const { wait, release } = hold();
            answer = wait;
            await expectStill(still, async () => {
                await openFilters(page, name);
                await player.fill(value);
                await player.press("Enter");
                await expect(page.getByRole("dialog")).toBeHidden();
                await expect(page.getByRole("status")).toHaveText("検索しています。");
            });
            await expectStill(still, async () => {
                release();
                await expect(footer).toHaveText(text);
                await expect(page.getByRole("status")).toHaveText(/^検索結果/);
            });
            await expect(footerButtons(page)).toHaveCount(buttons);
        }
        if (isFill(name)) await expectNoPageScroll(page);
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
                もっと見る: footerButtons(page).last(),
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

    test(`棋譜を選ぶ画面でも、条件の全部とページ送りが画面の中にあり、開閉で動かない ${name}`, async ({
        page,
        baseURL,
    }) => {
        await prepare(page, name, baseURL);
        const api = await routeViewerApi(page);
        await page.goto("/studies/new");
        await lengthenList(page);
        const controls = {
            ...filterControls(page, name),
            もっと見る: footerButtons(page).last(),
        };
        await expectReachable(controls);
        if (isFill(name)) await expectNoPageScroll(page);
        await openFiltersStill(page, name);
        const fields = filterFields(page);
        await expectReachable(fields);
        await expectFiltersFit(page);
        await fields.対局者名.fill("RAMU");
        await fields.対局者名.press("Enter");
        await expect(page.getByRole("dialog")).toBeHidden();
        const isPaged = await searchSettled(page, api);
        await expectReachable({
            足: page.locator("[data-list-footer]"),
            ...(isPaged && {
                前へ: footerButtons(page).first(),
                次へ: footerButtons(page).last(),
            }),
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
        const api = await routeViewerApi(page);
        await page.goto(
            "/en/rshogi-viewer?name=RAMU&result=resignation&from=2026-01-01&to=2026-12-31",
        );
        const live = button(page, /^Live games/);
        await button(page, "Clear all").waitFor();
        if (await searchSettled(page, api))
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

/** 大会の名前は長く、訳されないので、どの言語でも同じ長さで入る。 */
const LONG_EVENT = "第36回世界コンピュータ将棋選手権 決勝";

for (const [name, size] of [
    ["wide", { width: 1920, height: 1080 }],
    ["laptop", SIZES.laptop],
    ["narrow-pc", { width: 1024, height: 600 }],
    ["tablet-768", { width: 768, height: 1024 }],
    ["sp", SIZES.sp],
    ["se", SIZES.se],
    ["android", SIZES.android],
    ["landscape-812", LANDSCAPE_SIZES["landscape-812"]],
    ["landscape-667", LANDSCAPE_SIZES["landscape-667"]],
    ["landscape-640", { width: 640, height: 360 }],
] as const) {
    test(`条件を全部入れても、4 つの言語でどれも読めて、送らずに外せる ${name}`, async ({
        page,
        baseURL,
    }) => {
        await prepare(page, "sp", baseURL);
        await page.setViewportSize(size);
        const api = await routeViewerApi(page, {
            events: [
                {
                    event: "WCSC36-final",
                    source: "wdoor",
                    games: 120,
                    meta: {
                        title: LONG_EVENT,
                        organizer: "コンピュータ将棋協会",
                        official_url: "https://example.org/wcsc36/",
                        kifu_source_url: "https://example.org/wcsc36/kifu/",
                    },
                },
            ],
        });
        const conditions = new URLSearchParams({
            name: "SuperLongEngineName_2026",
            venue: "floodgate",
            event: "WCSC36-final",
            result: "oute_sennichite",
            from: "2026-10-01",
            to: "2026-12-31",
        });
        for (const locale of ["ja", "en", "zh-CN", "zh-TW"] as const) {
            await page.goto(`${localizePath("/rshogi-viewer", locale)}?${conditions}`);
            await searchSettled(page, api);
            if (!isSide(size)) {
                // 日付は省略すると値が読めなくなるので、箱の中でいつも全部見せる。
                const cut = await filterBox(page)
                    .locator(".tabular-nums")
                    .evaluate((dates) => {
                        const line = dates.parentElement?.getBoundingClientRect();
                        return dates.getBoundingClientRect().right - (line?.right ?? Number.NaN);
                    });
                expect(cut, `${locale}: 日付の、箱の行からはみ出した幅（px）`).toBeLessThanOrEqual(
                    1,
                );
                await filterBox(page).click();
                await settleSheet(page);
                await expectReachable({ 決定: sheetSubmit(page) });
            }
            const clears = page.locator("form button[aria-label][title]");
            await expect(clears).toHaveCount(5);
            for (const clear of await clears.all())
                await expectReachable({ [`${locale}: 外すボタン`]: clear });
            if (size.width !== 1024) await expectFiltersFit(page);
            if (!isSide(size)) await expectReversedDatesFit(page, locale);
            expect(await shownFontSizes(page), `${locale}: 5 つの条件の字の大きさ（px）`).toEqual([
                14,
            ]);
            if (api.used()) {
                for (const link of await page
                    .getByTestId("rshogi-event-links")
                    .getByRole("link")
                    .all())
                    await expectReachable({ [`${locale}: 大会のリンク`]: link });
                await expect(page.locator("form").getByText(/決勝$/).first()).toBeVisible();
            }
            expect(
                await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
            ).toBeLessThanOrEqual(0);
        }
    });
}

for (const name of ["se", "android"] as const) {
    test(`条件を入れても、一覧が 3 行以上見える ${name}`, async ({ page, baseURL }) => {
        await prepare(page, name, baseURL);
        await page.goto("/rshogi-viewer?name=RAMU&result=resignation&from=2026-01-01");
        await lengthenList(page);
        const visible = await page.evaluate(() => {
            const footer = document.querySelector("[data-list-footer]")?.getBoundingClientRect();
            return [...document.querySelectorAll("[data-list-scroll] li")].filter(
                (row) => row.getBoundingClientRect().bottom <= (footer?.top ?? 0),
            ).length;
        });
        expect(visible).toBeGreaterThanOrEqual(3);
    });
}

test("選ぶとすぐ URL に載り、打ちかけの日付では検索せず、戻る・進むで欄も戻る laptop", async ({
    page,
    baseURL,
}) => {
    await prepare(page, "laptop", baseURL);
    await page.goto("/rshogi-viewer");
    await firstRow(page).waitFor();
    const fields = filterFields(page);
    await fields.終わり方.selectOption("resignation");
    await expect(page).toHaveURL(/\?result=resignation$/);
    await fields.この日から.fill("0202-10-01");
    await page.waitForTimeout(1000);
    await expect(page).toHaveURL(/\?result=resignation$/);
    await fields.この日から.fill("2026-10-01");
    await expect(page).toHaveURL(/\?result=resignation&from=2026-10-01$/);
    await fields.この日まで.fill("2026-10-20");
    await expect(page).toHaveURL(/&to=2026-10-20$/);

    await page.goBack();
    await expect(page).toHaveURL(/\?result=resignation$/);
    await expect(fields.この日から).toHaveValue("");
    await page.goBack();
    await expect(fields.終わり方).toHaveValue("");
    await page.goForward();
    await expect(fields.終わり方).toHaveValue("resignation");
});

test("対局者名は、欄を離れるか消すだけで一覧に効き、日付の × で打った名前が消えない laptop", async ({
    page,
    baseURL,
}) => {
    await prepare(page, "laptop", baseURL);
    await page.goto("/rshogi-viewer?name=Panda&from=2026-12-01");
    const { 対局者名: player, この日から: from } = filterFields(page);
    await player.fill("");
    await expect(page).toHaveURL(/\?from=2026-12-01$/);
    await expect(player).toBeFocused();
    await player.fill("QQ");
    await button(page, "終局した日 を外す").click();
    await expect(page).toHaveURL(/\?name=QQ$/);
    await expect(player).toHaveValue("QQ");
    await expect(from).toHaveValue("");
    await player.fill("RAMU");
    await player.press("Tab");
    await expect(page).toHaveURL(/\?name=RAMU$/);
    await expect(filterFields(page).イベント).toBeFocused();
});

test("検索に使えない日付も、× か「すべて外す」で消せる laptop", async ({ page, baseURL }) => {
    await prepare(page, "laptop", baseURL);
    await page.goto("/rshogi-viewer");
    await firstRow(page).waitFor();
    const { 対局者名: player, この日から: from, この日まで: to } = filterFields(page);
    const clear = button(page, "終局した日 を外す");
    const error = page.locator("form [role=alert]");
    const expectEmpty = async () => {
        await page.waitForTimeout(800);
        await expect(from).toHaveValue("");
        await expect(to).toHaveValue("");
        await expect(error).toHaveCount(0);
        await expect(clear).toHaveCount(0);
        await expect(page).toHaveURL(/\/rshogi-viewer$/);
    };
    await from.fill("0020-12-20");
    await clear.click();
    await expectEmpty();
    await from.fill("2026-12-20");
    await to.fill("2026-12-10");
    await clear.click();
    await expectEmpty();
    await from.fill("2026-12-20");
    await clear.click();
    await expectEmpty();
    for (const remove of [clear, button(page, "すべて外す")]) {
        await from.click({ position: { x: 5, y: 15 } });
        await page.keyboard.type("10");
        await player.click();
        await expect(error).toHaveText("日付の入力が途中です。");
        await remove.click();
        await expectEmpty();
        expect(await from.evaluate((input) => (input as HTMLInputElement).validity.badInput)).toBe(
            false,
        );
    }
});

test("片側の日付が途中の間は、もう片側の日付でも検索せず、打ちかけを消すと検索する laptop", async ({
    page,
    baseURL,
}) => {
    await prepare(page, "laptop", baseURL);
    await page.goto("/rshogi-viewer");
    await firstRow(page).waitFor();
    const { この日から: from, この日まで: to } = filterFields(page);
    await from.fill("2026-10-01");
    await to.click({ position: { x: 5, y: 15 } });
    // 2 桁打つと、月が先に並ぶブラウザでは次の欄へ移り、Backspace 1 回で消えない。
    await page.keyboard.type("1");
    expect(await to.evaluate((input) => (input as HTMLInputElement).validity.badInput)).toBe(true);
    await page.waitForTimeout(1500);
    await expect(page).toHaveURL(/\/rshogi-viewer$/);
    await page.keyboard.press("Backspace");
    await expect(page).toHaveURL(/\?from=2026-10-01$/);
    await expect(to).toBeFocused();
});

test("検索に使えない日付の URL で開くと、欄にも URL にも残さない laptop", async ({
    page,
    baseURL,
}) => {
    await prepare(page, "laptop", baseURL);
    const { この日から: from, この日まで: to } = filterFields(page);
    for (const dates of ["from=2026-10-05&to=2026-10-01", "from=2026-02-31"]) {
        await page.goto(`/rshogi-viewer?result=resignation&${dates}`);
        await firstRow(page).waitFor();
        await expect(page).toHaveURL(/\?result=resignation$/);
        await expect(from).toHaveValue("");
        await expect(to).toHaveValue("");
    }
});

test("条件の面を開いたまま広げて狭く戻しても、入れかけの面を出し直さない", async ({
    page,
    baseURL,
}) => {
    await prepare(page, "sp", baseURL);
    const narrow = { width: 768, height: 1024 };
    await page.setViewportSize(narrow);
    await page.goto("/rshogi-viewer");
    await firstRow(page).waitFor();
    await filterBox(page).click();
    const { 対局者名: player, 終わり方: result } = filterFields(page);
    await player.fill("RAMU");
    await page.setViewportSize({ width: 1024, height: 768 });
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(player).toHaveValue("");
    await result.selectOption("resignation");
    await expect(page).toHaveURL(/\?result=resignation$/);
    await page.setViewportSize(narrow);
    await expect(filterBox(page)).toContainText("投了");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await filterBox(page).click();
    await expect(player).toHaveValue("");
    await expect(result).toHaveValue("resignation");
});

test("短い対局者名の後ろに空きを作らず、長い名前は箱の中で縮める se", async ({ page, baseURL }) => {
    await prepare(page, "se", baseURL);
    for (const name of ["A", "Iris", "水匠", "SuperLongEngineName_2026_Tournament_Edition"]) {
        const conditions = new URLSearchParams({ name, result: "resignation", from: "2020-10-01" });
        await page.goto(`/rshogi-viewer?${conditions}`);
        const { slack, overflow } = await filterBox(page)
            .locator("[data-name]")
            .evaluate((element) => {
                const text = document.createRange();
                text.selectNodeContents(element.firstElementChild ?? element);
                const line = element.parentElement;
                return {
                    slack:
                        element.getBoundingClientRect().width - text.getBoundingClientRect().width,
                    overflow: line ? line.scrollWidth - line.clientWidth : Number.NaN,
                };
            });
        // 省いた名前の後ろには、1 字に満たない端数が残る。
        expect(slack, `${name} の後ろの空き（px）`).toBeLessThan(name.length > 10 ? 12 : 1);
        expect(overflow, `${name}: 行からのはみ出し（px）`).toBeLessThanOrEqual(0);
    }
});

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
                    ...filterControls(page, name),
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
        // 条件の箱はページと一緒に送れるので、送らずに開く。
        await openFilters(page, name);
        await filterFields(page).対局者名.press("Enter");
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
    test(`マイ棋譜と観戦の棋譜を行き来しても、続きの行と、打った対局者名が残る ${name}`, async ({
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
        // 欄を離れると検索に効く。条件を面に入れる大きさでは、決定しない入力は面を閉じると捨てる。
        const player = isSide(SIZES[name]) ? filterFields(page).対局者名 : null;
        await player?.fill("RA");
        const rows = page.locator("[data-list-scroll] li");
        await page.locator("#new-study-tab-games").click();
        await expect(rows).toHaveCount(20);
        await footerButtons(page).click();
        await expect(rows).toHaveCount(40);
        await page.locator("#new-study-tab-rshogi").click();
        if (player) await expect(player).toHaveValue("RA");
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
