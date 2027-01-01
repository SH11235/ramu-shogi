import { fileURLToPath } from "node:url";
import {
    expect,
    type Locator,
    type Page,
    type Route,
    test,
    type WebSocketRoute,
} from "@playwright/test";
import { type Locale, localizePath } from "@shogi/i18n";
import { type ComponentType, createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import { workspaceAliases } from "../../../tooling/workspace-aliases";
import {
    expectNoPageScroll,
    expectReachable,
    expectStill,
    LANDSCAPE_SIZES,
    SIZES,
} from "./layout-fit";
import { installLayoutHooks, routeApi } from "./layout-setup";

installLayoutHooks();

/** 盤と棋譜を並べる幅。1280px 未満は対局情報の列を持たない。 */
const WIDE_SIZES = {
    pc: SIZES.pc,
    hd: SIZES.hd,
    laptop: SIZES.laptop,
    wide: { width: 1920, height: 1080 },
    "window-1279": { width: 1279, height: 800 },
    "window-1024": { width: 1024, height: 768 },
} as const;
const TABLET_SIZES = {
    "tablet-820": { width: 820, height: 1180 },
    "tablet-768": { width: 768, height: 1024 },
} as const;

type Size = { width: number; height: number };
const entriesOf = <T extends Record<string, Size>>(sizes: T) =>
    Object.entries(sizes) as [keyof T & string, Size][];

const RECORD_ID = "wdoor-20261009000001-0a1b2c3d4e";
const LONG_NAMES = ["きのあ将棋2号(読み優先+やね定跡)", "十六式いろは幽（ほのか）と長い名前"];

// 飛車の往復。手数だけを伸ばす。読み筋の長さは手ごとに変える。
const SHUTTLE = ["+2838HI", "-8272HI", "+3828HI", "-7282HI"];
const csaOf = (count: number) =>
    [
        "V2.2",
        "N+RAMU",
        "N-Long Opponent Name For Layout",
        "PI",
        "+",
        ...Array.from({ length: count }, (_, index) => [
            SHUTTLE[index % 4],
            `'** ${(index % 7) * 60 - 120} ${Array.from({ length: 4 + ((index * 7) % 20) }, (_, step) => SHUTTLE[(index + 1 + step) % 4]).join(" ")}`,
        ]).flat(),
    ].join("\n");

/** 公開棋譜の 1 局 (API の応答) */
const publicGame = (publicId: string, moveCount: number) => ({
    id: "00000000-0000-4000-8000-000000000001",
    roomId: null,
    source: "csa_relay",
    visibility: "public",
    publicId,
    status: "finished",
    result: { winner: "b", reason: "resign" },
    participants: [
        { seat: "b", userId: null, displayNameSnapshot: "RAMU" },
        { seat: "w", userId: null, displayNameSnapshot: "Long Opponent Name For Layout" },
    ],
    createdAt: "2026-12-01T09:00:00.000Z",
    startedAt: "2026-12-01T09:00:00.000Z",
    finishedAt: "2026-12-01T10:30:00.000Z",
    initialSfen: "startpos",
    moves: [],
    metadata: {},
    kifuText: csaOf(moveCount),
});

const liveSnapshot = (names: readonly [string, string], moves: string[]) =>
    [
        "##[MONITOR2] BEGIN g",
        "BEGIN Game_Summary",
        "Protocol_Version:1.2",
        "Protocol_Mode:Server",
        "Format:Shogi 1.0",
        `Name+:${names[0]}`,
        `Name-:${names[1]}`,
        "To_Move:+",
        "BEGIN Time",
        "Time_Unit:1sec",
        "Total_Time:300",
        "Byoyomi:10",
        "Least_Time_Per_Move:0",
        "END Time",
        "BEGIN Position",
        "P1-KY-KE-GI-KI-OU-KI-GI-KE-KY",
        "P2 * -HI *  *  *  *  * -KA * ",
        "P3-FU-FU-FU-FU-FU-FU-FU-FU-FU",
        "P4 *  *  *  *  *  *  *  *  * ",
        "P5 *  *  *  *  *  *  *  *  * ",
        "P6 *  *  *  *  *  *  *  *  * ",
        "P7+FU+FU+FU+FU+FU+FU+FU+FU+FU",
        "P8 * +KA *  *  *  *  * +HI * ",
        "P9+KY+KE+GI+KI+OU+KI+GI+KE+KY",
        "+",
        "END Position",
        "Black_Time_Remaining_Ms:300000",
        "White_Time_Remaining_Ms:300000",
        "END Game_Summary",
        ...moves,
        "##[MONITOR2] END",
        "",
    ].join("\n");
const LIVE_SNAPSHOT = liveSnapshot(
    ["RAMU", "SampleEngine"],
    Array.from({ length: 40 }, (_, index) => [
        `${SHUTTLE[index % 4]},T3`,
        `'* ${index * 10} ${SHUTTLE[(index + 1) % 4]} ${SHUTTLE[(index + 2) % 4]}`,
    ]).flat(),
);

/**
 * 棋譜の API を持たないビルドは、再生と `mock-` の観戦を同梱の見本で描く。API を持つ環境でも同じ画面に
 * なるよう、外への読み込みには試験の中で答える。
 */
async function routeRecords(page: Page, baseURL: string): Promise<void> {
    const origin = new URL(baseURL).origin;
    const outside = (path: RegExp) => (url: URL) =>
        url.origin !== origin && path.test(url.pathname);
    const headers = { "access-control-allow-origin": "*" };
    await page.route(outside(/\/games\/events$/), (route) =>
        route.fulfill({ headers, json: { events: [] } }),
    );
    await page.route(outside(/\/games\/wdoor-[^/]+$/), (route) =>
        route.fulfill({
            headers,
            json: {
                game_id: RECORD_ID,
                meta: {
                    game_id: RECORD_ID,
                    black_handle: "RAMU",
                    white_handle: "SampleEngine",
                    result_kind: "WIN_BLACK",
                    end_reason: "RESIGN",
                    started_at_ms: 1_765_000_000_000,
                    ended_at_ms: 1_765_000_900_000,
                    source: "wdoor",
                    moves_count: 15,
                },
                csa: csaOf(15),
            },
        }),
    );
    await page.routeWebSocket(/\/spectate$/, (ws) => {
        ws.onMessage((message) => {
            if (String(message).includes("MONITOR2ON")) ws.send(LIVE_SNAPSHOT);
        });
    });
    await page.route(
        (url) => /\/api\/public\/games\/layout-moves-\d+$/.test(url.pathname),
        (route) => {
            const id = route.request().url().split("/").at(-1) ?? "";
            return route.fulfill({
                json: { game: publicGame(id, Number(id.split("-").at(-1))) },
            });
        },
    );
}

const SCREENS = {
    再生: { path: `/rshogi-viewer/${RECORD_ID}`, action: "研究ノートで開く" },
    観戦: { path: "/rshogi-viewer/live/mock-layout", action: "この局面から対局" },
    公開棋譜: { path: "/public/games/layout-moves-300", action: "研究ノートで開く" },
} as const;

async function openViewer(
    page: Page,
    baseURL: string | undefined,
    path: string,
    locale: Locale = "ja",
): Promise<void> {
    const url = baseURL ?? "";
    await page.context().addCookies([{ name: "ramu_locale", value: locale, url }]);
    await routeApi(page, url);
    await routeRecords(page, url);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(localizePath(path, locale));
}

const visibleButton = (page: Page, name: string | RegExp) =>
    page.getByRole("button", { name, exact: true }).filter({ visible: true });

const partsOf = (page: Page) => ({
    topLeft: page.locator("[data-square]").first(),
    bottomRight: page.locator("[data-square]").last(),
    bottomHand: page.locator("[data-zone^='hand-']").last(),
    first: visibleButton(page, /^最初へ(戻る)?$/),
    next: visibleButton(page, "1手進む"),
    last: visibleButton(page, /^最後へ(進む)?$/),
    row: page.getByRole("option").first(),
    evalSwitch: page.getByRole("switch", { name: "評価値を表示" }),
    graph: visibleButton(page, "評価値グラフを拡大表示"),
    info: visibleButton(page, "対局情報"),
});

/** 棋譜が並び、手を進められるまで待つ */
async function waitForRecord(page: Page): Promise<ReturnType<typeof partsOf>> {
    const parts = partsOf(page);
    await expect(parts.first.or(parts.next).first()).toBeVisible({ timeout: 40_000 });
    await expect(async () => {
        const enabled = await Promise.all([parts.first.isEnabled(), parts.next.isEnabled()]);
        expect(enabled).toContain(true);
    }).toPass({ timeout: 20_000 });
    return parts;
}

type Box = { x: number; y: number; width: number; height: number };
async function boxOf(target: Locator): Promise<Box> {
    const box = await target.boundingBox();
    if (!box) throw new Error("要素が画面に無い");
    return box;
}
const overlaps = (a: Box, b: Box) =>
    a.x < b.x + b.width - 1 &&
    b.x < a.x + a.width - 1 &&
    a.y < b.y + b.height - 1 &&
    b.y < a.y + a.height - 1;
async function boardBox(parts: ReturnType<typeof partsOf>): Promise<Box> {
    const [from, to] = [await boxOf(parts.topLeft), await boxOf(parts.bottomRight)];
    return {
        x: from.x,
        y: from.y,
        width: to.x + to.width - from.x,
        height: to.y + to.height - from.y,
    };
}

for (const [size, viewport] of entriesOf(WIDE_SIZES)) {
    const hasInfoColumn = viewport.width >= 1280;

    for (const [name, { path, action }] of Object.entries(SCREENS)) {
        test(`${name}は、盤・持ち駒・手送り・主な操作がページを送らずに全部見える ${size}`, async ({
            page,
            baseURL,
        }) => {
            await page.setViewportSize(viewport);
            await openViewer(page, baseURL, path);
            const parts = await waitForRecord(page);

            const check = async () => {
                await expectNoPageScroll(page);
                await expectReachable({
                    盤の右下: parts.bottomRight,
                    下の持ち駒: parts.bottomHand,
                    最初へ戻る: parts.first,
                    "1手進む": parts.next,
                    最後へ進む: parts.last,
                    評価値グラフ: parts.graph,
                    ...(hasInfoColumn || name !== "観戦"
                        ? { [action]: visibleButton(page, action) }
                        : {}),
                    ...(hasInfoColumn
                        ? { このアプリについて: visibleButton(page, "このアプリについて") }
                        : { 対局情報: parts.info }),
                });
            };
            await check();
            expect((await boxOf(parts.topLeft)).width).toBeGreaterThanOrEqual(33);

            if (name === "再生") {
                // 名前が 2 行になる大会の棋譜。名前の行が増えた分だけ盤が下がる。
                await page.locator("[data-side]").evaluateAll((sides, names) => {
                    for (const [index, side] of sides.entries()) {
                        const label = [...side.querySelectorAll("span")].find((span) =>
                            /^(RAMU|SampleEngine)$/.test(span.textContent ?? ""),
                        );
                        if (label) label.textContent = names[index] ?? "";
                    }
                }, LONG_NAMES);
                await check();
            }
        });
    }

    test(`評価値の切り替えと手送りで、盤・手送り・棋譜の行が動かない ${size}`, async ({
        page,
        baseURL,
    }) => {
        await page.setViewportSize(viewport);
        await openViewer(page, baseURL, SCREENS.公開棋譜.path);
        const { bottomRight, bottomHand, first, next, row, evalSwitch } = await waitForRecord(page);
        await first.click();
        const still = { bottomRight, bottomHand, next, row };
        await expect(evalSwitch).toBeChecked();
        await expectStill(still, async () => {
            await evalSwitch.click();
            await expect(evalSwitch).not.toBeChecked();
        });
        await expectStill(still, async () => {
            await next.click();
            await expect(row).toHaveAttribute("aria-selected", "true");
        });
    });

    test(`拡大した評価値グラフと読み筋は、盤と手送りを覆わず、押した手へ移れる ${size}`, async ({
        page,
        baseURL,
    }) => {
        await page.setViewportSize(viewport);
        await openViewer(page, baseURL, SCREENS.公開棋譜.path);
        const parts = await waitForRecord(page);
        const panel = hasInfoColumn
            ? page.locator(".z-window")
            : page.locator("[data-docked-window]");
        // 2 列の幅では、棋譜の列に重ねた欄が自分の手送りを持つ。
        const next = parts.next.last();

        const expectClear = async () => {
            await expect(panel).toHaveCount(1);
            const box = await boxOf(panel);
            expect.soft(box.x).toBeGreaterThanOrEqual(0);
            expect.soft(box.y + box.height).toBeLessThanOrEqual(viewport.height);
            const shown = {
                盤: await boardBox(parts),
                下の持ち駒: await boxOf(parts.bottomHand),
                手送り: await boxOf(next),
                ...(hasInfoColumn
                    ? {
                          評価値グラフ: await boxOf(parts.graph),
                          評価値の切り替え: await boxOf(parts.evalSwitch),
                          棋譜の行: await boxOf(parts.row),
                      }
                    : {}),
            };
            for (const [name, target] of Object.entries(shown)) {
                expect.soft(overlaps(box, target), `${name} に重ならない`).toBe(false);
            }
            await expectReachable({
                "1手進む": next,
                研究ノート: visibleButton(page, "研究ノートで開く"),
            });
            await expectNoPageScroll(page);
        };

        await parts.graph.click();
        await expectClear();
        const graph = panel.getByRole("button", { name: "グラフをクリックして手数を選択" });
        const { width, height } = await boxOf(graph);
        await graph.click({ position: { x: width / 2, y: height / 2 } });
        const selected = page.getByRole("option", { selected: true, includeHidden: true });
        await expect(selected).toHaveText(/^1[45]\d/);
        await expect(panel).toHaveCount(1);
        await page.keyboard.press("Escape");
        await expect(panel).toHaveCount(0);

        const toggle = selected.getByRole("button", { name: /手目の読み筋を/ });
        await toggle.click();
        await expect(selected.locator("button[aria-expanded]")).toHaveAttribute(
            "aria-expanded",
            "true",
        );
        await expectClear();
        await expect(panel.getByRole("button", { name: "盤面で確認" })).toBeInViewport();
        await panel.getByRole("button", { name: "閉じる" }).click();
        await expect(panel).toHaveCount(0);
        await expect(toggle).toHaveAttribute("aria-expanded", "false");
    });

    if (hasInfoColumn) {
        for (const [locale, label] of [
            ["ja", "このアプリについて"],
            ["en", "About this app"],
        ] as const) {
            test(`「${label}」が棋譜の欄に重ならず画面の中にある ${size}`, async ({
                page,
                baseURL,
            }) => {
                await page.setViewportSize(viewport);
                await openViewer(page, baseURL, SCREENS.観戦.path, locale);
                const row = page.getByRole("option").last();
                await expect(row).toBeVisible({ timeout: 40_000 });
                const about = visibleButton(page, label);
                await expectReachable({ [label]: about });
                expect(overlaps(await boxOf(about), await boxOf(row))).toBe(false);
                await expectNoPageScroll(page);
            });
        }
    }
}

const TWO_COLUMN_SIZES = {
    "window-1024": WIDE_SIZES["window-1024"],
    "window-1200": { width: 1200, height: 800 },
    "window-1000": { width: 1000, height: 650 },
} as const;

for (const [size, viewport] of entriesOf(TWO_COLUMN_SIZES)) {
    for (const [name, { path }] of Object.entries(SCREENS)) {
        test(`英語の${name}は、棋譜の見出しが 1 行で、ページを送らずに全部見える ${size}`, async ({
            page,
            baseURL,
        }) => {
            await page.setViewportSize(viewport);
            await openViewer(page, baseURL, path, "en");
            await expect(page.getByRole("option").first()).toBeAttached({ timeout: 40_000 });
            await expectNoPageScroll(page);
            const heading = page.getByText("Game record", { exact: true });
            const lines = await heading.evaluate((element) => {
                const text = document.createRange();
                text.selectNodeContents(element);
                return text.getClientRects().length;
            });
            expect(lines).toBe(1);
            await expectReachable({
                "Next move": visibleButton(page, "Next move"),
                "Game info": visibleButton(page, "Game info"),
            });
        });
    }

    test(`読み筋をキーボードで開閉しても、フォーカスが棋譜の欄から失われない ${size}`, async ({
        page,
        baseURL,
    }) => {
        await page.setViewportSize(viewport);
        await openViewer(page, baseURL, SCREENS.公開棋譜.path);
        await waitForRecord(page);
        const panel = page.locator("[data-docked-window]");
        const selected = page.getByRole("option", { selected: true });
        await selected.locator("button[aria-expanded]").press("Enter");
        await expect(panel.getByRole("button", { name: "閉じる" })).toBeFocused();
        await page.keyboard.press("ArrowLeft");
        await expect(panel.getByText("299手目")).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(panel).toHaveCount(0);
        await expect(selected).toHaveText(/^299/);
        await expect(selected.locator("button[aria-expanded]")).toBeFocused();
    });
}

for (const [from, viewport] of entriesOf({ pc: SIZES.pc, ...TWO_COLUMN_SIZES })) {
    test(`読み筋や拡大したグラフを開いたまま窓を狭めても、盤と操作を覆わない ${from} → 820`, async ({
        page,
        baseURL,
    }) => {
        const panel = page.locator(".z-window, [data-docked-window]");
        await page.setViewportSize(viewport);
        await openViewer(page, baseURL, SCREENS.公開棋譜.path);
        const parts = await waitForRecord(page);
        const selected = page.getByRole("option", { selected: true });
        for (const open of [
            () => selected.locator("button[aria-expanded]").click(),
            () => parts.graph.click(),
        ]) {
            await open();
            await expect(panel).toHaveCount(1);
            await page.setViewportSize(TABLET_SIZES["tablet-820"]);
            await expect(visibleButton(page, NAMES.グラフ)).toBeVisible();
            await expect(panel).toHaveCount(0);
            await expectReachable({
                盤の左上: parts.topLeft,
                盤の右下: parts.bottomRight,
                "1手戻る": visibleButton(page, "1手戻る"),
            });
            await page.setViewportSize(viewport);
            await expect(parts.graph).toBeVisible();
            await expect(panel).toHaveCount(0);
        }
    });
}

test("動かしていない拡大グラフの窓は、画面の幅が変わっても盤に重ならない", async ({
    page,
    baseURL,
}) => {
    const wide = WIDE_SIZES.wide;
    await page.setViewportSize(wide);
    await openViewer(page, baseURL, SCREENS.公開棋譜.path);
    const parts = await waitForRecord(page);
    const panel = page.locator(".z-window");
    const expectBesideBoard = async () => {
        await expect(panel).toHaveCount(1);
        await expect
            .poll(async () => overlaps(await boxOf(panel), await boardBox(parts)))
            .toBe(false);
    };
    await parts.graph.click();
    await expectBesideBoard();
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
    await page.setViewportSize(SIZES.pc);
    await parts.graph.click();
    await expectBesideBoard();
    await page.setViewportSize(wide);
    await expectBesideBoard();
    // 棋譜の列に重ねていた 2 列の並びから、小窓の並びへ戻る。
    await page.setViewportSize(TWO_COLUMN_SIZES["window-1200"]);
    await expect(panel).toHaveCount(0);
    await expect(page.locator("[data-docked-window]")).toBeVisible();
    await page.setViewportSize(SIZES.pc);
    await expectBesideBoard();
});

for (const name of ["再生", "公開棋譜"] as const) {
    test(`${name}の棋譜を取り込む前に離れても、取り込めなくても、見ていた手数が残る pc`, async ({
        page,
        baseURL,
    }) => {
        await page.setViewportSize(SIZES.pc);
        await openViewer(page, baseURL, SCREENS[name].path);
        await waitForRecord(page);
        const savedPly = () =>
            page.evaluate(() =>
                Object.entries(sessionStorage)
                    .filter(([key]) => /^ramu-.*-ply:/.test(key))
                    .map(([, ply]) => ply),
            );
        await page.getByRole("option").nth(2).click();
        await expect.poll(savedPly).toEqual(["3"]);

        const board = page.locator("[data-square]").first();
        const held: Route[] = [];
        const rulesEngine = /\.wasm(\?|$)/;
        const hold = (route: Route) => void held.push(route);
        await page.route(rulesEngine, hold);
        await page.reload();
        await expect(board).toBeVisible();
        await expect.poll(() => held.length).toBeGreaterThan(0);
        expect(await savedPly()).toEqual(["3"]);
        for (const route of held) await route.abort();
        await page.unroute(rulesEngine, hold);
        await page.route(rulesEngine, (route) => route.abort());
        await page.reload();
        await expect(board).toBeVisible();
        await page.waitForLoadState("networkidle");
        expect(await savedPly()).toEqual(["3"]);

        await page.unroute(rulesEngine);
        await page.reload();
        await waitForRecord(page);
        await expect(page.getByRole("option", { selected: true })).toHaveText(/^3\D/);
    });
}

for (const [size, viewport] of entriesOf(TABLET_SIZES)) {
    for (const [name, { path, action }] of Object.entries(SCREENS)) {
        test(`${name}は、手送りと対局情報が盤の下に全部見える ${size}`, async ({
            page,
            baseURL,
        }) => {
            await page.setViewportSize(viewport);
            await openViewer(page, baseURL, path);
            const { bottomRight, bottomHand, first, next, last, info } = await waitForRecord(page);
            await expectNoPageScroll(page);
            await expectReachable({
                盤の右下: bottomRight,
                下の持ち駒: bottomHand,
                最初へ戻る: first,
                "1手進む": next,
                最後へ進む: last,
                対局情報: info,
                ...(name === "観戦" ? {} : { [action]: visibleButton(page, action) }),
            });
        });
    }
}

for (const size of ["pc", "sp", "short"] as const) {
    for (const [name, { path }] of Object.entries(SCREENS)) {
        test(`${name}を開いてから棋譜が並ぶまで、盤が動かず編集の操作も出ない ${size}`, async ({
            page,
            baseURL,
        }) => {
            await page.setViewportSize(SIZES[size]);
            await page.addInitScript(() => {
                const seen = { tops: [] as number[], heights: [] as number[], editing: false };
                Object.assign(window, { boardSeen: seen });
                const record = () => {
                    const squares = document.querySelectorAll("[data-square]");
                    const [from, to] = [squares[0], squares[squares.length - 1]];
                    if (from && to) {
                        const top = from.getBoundingClientRect().top;
                        seen.tops.push(top);
                        seen.heights.push(to.getBoundingClientRect().bottom - top);
                        seen.editing ||= [...document.querySelectorAll("[data-zone] button")].some(
                            (button) => button.textContent?.trim() === "＋",
                        );
                    }
                    requestAnimationFrame(record);
                };
                requestAnimationFrame(record);
            });
            await openViewer(page, baseURL, path);
            await waitForRecord(page);
            await page.waitForTimeout(500);
            const seen = await page.evaluate(
                () =>
                    (
                        window as unknown as {
                            boardSeen: { tops: number[]; heights: number[]; editing: boolean };
                        }
                    ).boardSeen,
            );
            const range = (values: number[]) => Math.max(...values) - Math.min(...values);
            expect.soft(range(seen.tops), "盤の上端が動いた幅（px）").toBeLessThanOrEqual(1);
            expect.soft(range(seen.heights), "盤の高さが変わった幅（px）").toBeLessThanOrEqual(1);
            expect.soft(seen.editing, "持ち駒の増減が出た").toBe(false);
        });
    }

    test(`0 手の棋譜と 1 手の棋譜で、盤と手送りの場所が同じ ${size}`, async ({ page, baseURL }) => {
        await page.setViewportSize(SIZES[size]);
        await openViewer(page, baseURL, "/public/games/layout-moves-0");
        const { topLeft, bottomRight, bottomHand, next } = partsOf(page);
        await expect(next).toBeVisible({ timeout: 40_000 });
        await expectStill({ topLeft, bottomRight, bottomHand, next }, async () => {
            await page.goto(localizePath("/public/games/layout-moves-1", "ja"));
            await waitForRecord(page);
        });
    });
}

for (const size of ["window-1024", "window-1279"] as const) {
    test(`対局情報のシートで棋譜をコピーできなかったとき、理由の文が切れずに見える ${size}`, async ({
        page,
        baseURL,
    }) => {
        await page.addInitScript(() => {
            navigator.clipboard.writeText = () => Promise.reject(new Error("denied"));
        });
        await page.setViewportSize(WIDE_SIZES[size]);
        await openViewer(page, baseURL, "/public/games/layout-moves-0");
        await visibleButton(page, "対局情報").click();
        await visibleButton(page, "KIF形式でコピー").last().click();
        const reason = page.getByRole("alert").filter({ hasText: "棋譜をコピーできませんでした" });
        await expect(reason).toBeInViewport({ ratio: 0.99 });
    });
}

test("「キーボード操作」は、指で操作する端末では出さず、狭い窓の PC では出す sp", async ({
    page,
    baseURL,
}, { project }) => {
    await page.setViewportSize(SIZES.sp);
    await openViewer(page, baseURL, SCREENS.再生.path);
    await waitForRecord(page);
    await expect(visibleButton(page, "キーボード操作")).toHaveCount(
        project.name === "touch" ? 0 : 1,
    );
});

const PHONE_SIZES = {
    sp: SIZES.sp,
    short: SIZES.short,
    se: SIZES.se,
    android: SIZES.android,
    small: SIZES.small,
} as const;

/** 言語によらず同じ操作を指す名前 */
const NAMES = {
    グラフ: /^(グラフ|Graph)$/,
    対局情報: /^(対局情報|Game info)$/,
    設定: /^((対局)?設定を開く|(Open|Game) settings)$/,
    "1手進む": /^(1手進む|Next move)$/,
    閉じる: /^(閉じる|Close)$/,
} as const;

/** シートを開き、開く動きが終わるまで待つ */
async function openSheet(page: Page, name: keyof typeof NAMES): Promise<Locator> {
    await visibleButton(page, NAMES[name]).click();
    const sheet = page.getByRole("dialog");
    await expect(sheet.getByRole("button", { name: NAMES.閉じる })).toBeInViewport({ ratio: 1 });
    return sheet;
}

async function expectAllControlsReachable(sheet: Locator, atLeast: number): Promise<void> {
    const controls = await sheet.locator("button:enabled, select, input").all();
    expect(controls.length).toBeGreaterThanOrEqual(atLeast);
    await expectReachable(
        Object.fromEntries(controls.map((control, index) => [`操作 ${index}`, control])),
    );
}

for (const [size, viewport] of entriesOf(PHONE_SIZES)) {
    for (const [name, { path }] of Object.entries(SCREENS)) {
        test(`${name}は、盤のマスが 26px 以上で、手送りまでページを送らずに見える ${size}`, async ({
            page,
            baseURL,
        }) => {
            await page.setViewportSize(viewport);
            await openViewer(page, baseURL, path);
            const { topLeft, bottomHand, first, next, last, info } = await waitForRecord(page);
            await expectNoPageScroll(page);
            expect((await boxOf(topLeft)).width).toBeGreaterThanOrEqual(26);
            await expectReachable({
                下の持ち駒: bottomHand,
                最初へ戻る: first,
                "1手進む": next,
                最後へ進む: last,
                グラフ: visibleButton(page, NAMES.グラフ),
                対局情報: info,
            });
        });
    }
}

const SHEET_SIZES = {
    ...PHONE_SIZES,
    "landscape-812": LANDSCAPE_SIZES["landscape-812"],
    "landscape-667": LANDSCAPE_SIZES["landscape-667"],
} as const;

for (const [size, viewport] of entriesOf(SHEET_SIZES)) {
    for (const locale of ["ja", "en"] as const) {
        test(`再生の対局情報・グラフ・設定のシートは、どの操作も送らずに届く ${locale} ${size}`, async ({
            page,
            baseURL,
        }) => {
            await page.setViewportSize(viewport);
            await openViewer(page, baseURL, SCREENS.再生.path, locale);
            await expect(page.getByRole("button", { name: NAMES["1手進む"] })).toBeVisible({
                timeout: 40_000,
            });

            const info = await openSheet(page, "対局情報");
            // 大会の情報や長い名前で欄が伸びても、操作は押し出されない。
            await info
                .locator("section")
                .first()
                .evaluate((section) => {
                    section.style.minHeight = "600px";
                });
            await expectAllControlsReachable(info, 4);
            await page.keyboard.press("Escape");
            await expect(info).toHaveCount(0);

            await expectAllControlsReachable(await openSheet(page, "グラフ"), 5);
            await page.keyboard.press("Escape");
            await expect(page.getByRole("dialog")).toHaveCount(0);

            await expectAllControlsReachable(await openSheet(page, "設定"), 6);
        });
    }

    test(`シートをキーボードで開くとフォーカスが中へ移り、閉じると開いたボタンへ戻る ${size}`, async ({
        page,
        baseURL,
    }) => {
        await page.setViewportSize(viewport);
        await openViewer(page, baseURL, SCREENS.再生.path);
        await waitForRecord(page);
        const sheet = page.getByRole("dialog");
        for (const name of ["設定", "グラフ", "対局情報"] as const) {
            const opener = visibleButton(page, NAMES[name]);
            await opener.press("Enter");
            // 設定は、シートそのものから始める。
            await expect(name === "設定" ? sheet : sheet.locator(":focus")).toBeFocused();
            // 中の操作を使った後でも、開いたボタンへ戻る。
            await page.keyboard.press("Tab");
            await expect(sheet.locator(":focus"), `${name}の中`).toHaveCount(1);
            await page.keyboard.press("Escape");
            await expect(sheet).toHaveCount(0);
            await expect(opener, name).toBeFocused();
        }
    });

    test(`グラフのシートで手を送っても、手送りとシートが動かず「盤面で確認」が見えている ${size}`, async ({
        page,
        baseURL,
    }) => {
        await page.setViewportSize(viewport);
        await openViewer(page, baseURL, SCREENS.公開棋譜.path);
        const { first } = await waitForRecord(page);
        await first.click();
        const sheet = await openSheet(page, "グラフ");
        const next = sheet.getByRole("button", { name: NAMES["1手進む"] });
        const tops = await sheet
            .getByRole("navigation")
            .getByRole("button")
            .evaluateAll((buttons) => buttons.map((button) => button.getBoundingClientRect().top));
        expect(tops).toHaveLength(6);
        // 幅 320px の PC の窓は、スクロールバーの分だけ足りず折り返す。
        if (viewport.width >= 360) {
            expect(new Set(tops).size, "手送りが 1 行に並ぶ").toBe(1);
        }
        const still = {
            シート: sheet,
            "1手進む": next,
            閉じる: sheet.getByRole("button", { name: NAMES.閉じる }),
        };
        for (let ply = 1; ply <= 10; ply++) {
            await expectStill(still, async () => {
                await next.click();
                await expect(sheet.getByText(`${ply}/300`)).toBeVisible();
            });
            await expectReachable({
                盤面で確認: sheet.getByRole("button", { name: "盤面で確認" }),
            });
        }
    });
}

for (const [size, viewport] of entriesOf(LANDSCAPE_SIZES)) {
    for (const [name, { path }] of Object.entries(SCREENS)) {
        test(`${name}は、横に倒しても盤と操作がページを送らずに全部見える ${size}`, async ({
            page,
            baseURL,
        }) => {
            await page.setViewportSize(viewport);
            await openViewer(page, baseURL, path);
            const { topLeft, bottomRight, bottomHand, first, next, last, info } =
                await waitForRecord(page);
            await expectNoPageScroll(page);
            await expectReachable({
                盤の左上: topLeft,
                盤の右下: bottomRight,
                下の持ち駒: bottomHand,
                最初へ戻る: first,
                "1手進む": next,
                最後へ進む: last,
                グラフ: visibleButton(page, NAMES.グラフ),
                対局情報: info,
                設定: visibleButton(page, NAMES.設定),
                ...(name === "観戦" ? {} : { 研究ノート: visibleButton(page, "研究ノートで開く") }),
            });
            const atStart = await next.isEnabled();
            await expectStill({ topLeft, bottomRight, bottomHand, first, next }, async () => {
                await (atStart ? next : first).click();
                await expect(first).toBeEnabled({ enabled: atStart });
            });
        });
    }
}

const both = <T>(value: T) => ({ sente: value, gote: value });
const CLOCK = { mainMs: 0, byoyomiMs: 10_000 };
const LOCAL_SHUTTLE = ["2h3h", "8b7b", "3h2h", "7b8b"];

/** 端末に残した 1 局。`withEval` は、AI の読みと分かれ目のある対局 */
const localGame = (id: string, count: number, finished: boolean, withEval: boolean) => ({
    id,
    startedAt: 1_765_000_000_000,
    startSfen: "startpos",
    moves: Array.from({ length: count }, (_, index) => ({
        usi: LOCAL_SHUTTLE[index % 4],
        elapsedMs: 3000,
        ...(withEval && index % 2 === 1
            ? {
                  search: {
                      depth: 12,
                      seldepth: 18,
                      nodes: 120_000,
                      nps: 350_000,
                      scoreCp: index < count * 0.7 ? 140 : 2500,
                      pv: Array.from(
                          { length: 1 + (index % 9) },
                          (_, step) => LOCAL_SHUTTLE[(index + step) % 4],
                      ),
                  },
              }
            : {}),
    })),
    startPly: 0,
    sides: { sente: { role: "human" }, gote: { role: "engine", engineId: "wasm" } },
    players: { sente: "とても長い名前の対局者さん二〇二六年大会出場者", gote: "RAMU" },
    nnue: both({ presetKey: null, nnueId: null }),
    timeSettings: both({ ...CLOCK, incrementMs: 0, enabled: true }),
    searchLimits: both({ kind: "clock" }),
    engineThreads: both(0),
    clocks: both(CLOCK),
    hintCount: 0,
    result: finished
        ? {
              winner: "gote",
              reason: { kind: "resignation", loser: "sente" },
              totalMoves: count,
          }
        : null,
});

const LOCAL_GAMES = {
    分かれ目のある対局: localGame("layout-eval", 120, true, true),
    評価値の無い対局: localGame("layout-plain", 120, true, false),
    指しかけの対局: localGame("layout-open", 9, false, true),
} as const;

async function openLocalGame(
    page: Page,
    baseURL: string | undefined,
    record: ReturnType<typeof localGame>,
) {
    const url = baseURL ?? "";
    await page.context().addCookies([{ name: "ramu_locale", value: "ja", url }]);
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await routeApi(page, url);
    await page.addInitScript((record) => {
        window.localStorage.setItem(
            `ramu-local-game:${record.id}`,
            JSON.stringify({ v: 1, record, updatedAt: record.startedAt }),
        );
    }, record);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(localizePath(`/games/local/${record.id}`, "ja"));
    await expect(page.locator("[data-square]").last()).toBeVisible({ timeout: 40_000 });
    return {
        copy: page.getByRole("button", { name: "KIF形式でコピー" }),
        remove: page.getByRole("button", { name: "削除" }),
        parts: {
            盤の左上: page.locator("[data-square]").first(),
            盤の右下: page.locator("[data-square]").last(),
            主な操作: visibleButton(page, record.result ? "研究ノートで開く" : "続きから指す"),
        },
    };
}

/** 押しても、押したボタンと盤が動かないこと。成功はボタンの文字で知らせる */
async function expectCopyStill(
    page: Page,
    copy: Locator,
    remove: Locator,
    message: string,
): Promise<void> {
    await expectStill({ コピー: copy, 削除: remove }, async () => {
        await copy.click();
        await expect(copy).toHaveText(message);
    });
    await expectNoPageScroll(page);
}

for (const [name, record] of Object.entries(LOCAL_GAMES)) {
    for (const [size, viewport] of entriesOf({ ...PHONE_SIZES, ...LANDSCAPE_SIZES })) {
        test(`端末の${name}は、主な操作・グラフ・対局情報がページを送らずに見え、コピーと削除に届く ${size}`, async ({
            page,
            baseURL,
        }) => {
            await page.setViewportSize(viewport);
            const { parts, copy, remove } = await openLocalGame(page, baseURL, record);
            const graph = visibleButton(page, NAMES.グラフ);
            await expect(graph).toHaveCount(record === LOCAL_GAMES.分かれ目のある対局 ? 1 : 0);
            await expectNoPageScroll(page);
            await expectReachable({
                ...parts,
                "1手戻る": visibleButton(page, "1手戻る"),
                最後へ進む: visibleButton(page, /^最後へ(進む)?$/),
                盤面を反転: visibleButton(page, /反転/),
                対局情報: visibleButton(page, NAMES.対局情報),
                ...((await graph.count()) ? { グラフ: graph } : {}),
            });

            const info = await openSheet(page, "対局情報");
            await expectReachable({ コピー: copy, 削除: remove });
            await expectCopyStill(page, copy, remove, "コピーしました");
            await page.keyboard.press("Escape");
            await expect(info).toHaveCount(0);

            if (await graph.count()) {
                const sheet = await openSheet(page, "グラフ");
                await expectAllControlsReachable(sheet, 5);
                const back = sheet.getByRole("button", { name: "1手戻る" });
                for (let ply = 119; ply >= 115; ply--) {
                    await expectStill({ シート: sheet, "1手戻る": back }, async () => {
                        await back.click();
                        await expect(sheet.getByText(`${ply}/120`)).toBeVisible();
                    });
                }
            }
        });
    }

    for (const size of ["pc", "hd", "laptop"] as const) {
        test(`端末の${name}は、コピー・削除がページを送らずに見え、棋譜も 3 行以上見える ${size}`, async ({
            page,
            baseURL,
        }) => {
            await page.setViewportSize(SIZES[size]);
            const { parts, copy, remove } = await openLocalGame(page, baseURL, record);
            await expectNoPageScroll(page);
            await expectReachable({ ...parts, コピー: copy, 削除: remove });
            const rows = await page
                .getByRole("list", { name: "棋譜" })
                .getByRole("listitem")
                .evaluateAll(
                    (items) =>
                        items.filter((item) => {
                            const box = item.closest(".overflow-y-auto")?.getBoundingClientRect();
                            const { top, bottom } = item.getBoundingClientRect();
                            // 一覧の上には、列の名前の行が重なる。
                            return box && top >= box.top + 24 && bottom <= box.bottom + 1;
                        }).length,
                );
            expect(rows).toBeGreaterThanOrEqual(3);
            await expectCopyStill(page, copy, remove, "コピーしました");
        });
    }
}

const LIVE_NAMES = ["Suisho5_teacher1", "十六式いろは幽ほのか将棋部門代"] as const;

const NARROW_CLOCKS = {
    sente: 0,
    gote: 0,
    sideToMove: "gote",
    senteInByoyomi: true,
    goteInByoyomi: true,
} as const;
/** スマホの観戦の、盤の上の欄が取りうる状態 */
const HEADER_STATES: Record<string, Record<string, unknown>> = {
    開始待ち: { clocks: null, waiting: true },
    秒読み: { latestEvalCp: 120, thinkingMs: 3000 },
    つなぎ直し中: { connectionState: "reconnecting", latestEvalCp: 120 },
    切断: { connectionState: "closed", onReconnect: () => {}, notice: "再接続の上限" },
    終局: {
        clocks: null,
        connectionState: "closed",
        result: { kind: "resignation", winner: "gote" },
    },
    引き分け: { clocks: null, connectionState: "closed", result: { kind: "max_moves" } },
    保存済み: {
        clocks: null,
        connectionState: "closed",
        archived: true,
        result: { kind: "resignation", winner: "sente" },
    },
};

test.describe("観戦の対局者の欄", () => {
    let markup = "";
    test.beforeAll(async () => {
        // Playwright は .tsx の JSX を部品の試験用の値に変えるので、React の部品としては Vite で読む。
        const vite = await createServer({
            configFile: false,
            appType: "custom",
            logLevel: "error",
            optimizeDeps: { noDiscovery: true },
            resolve: { alias: workspaceAliases },
            server: { middlewareMode: true, ws: false, watch: null },
        });
        try {
            const { installSourceTranslatorForTests } = (await vite.ssrLoadModule(
                "@shogi/i18n/testing",
            )) as { installSourceTranslatorForTests: () => void };
            installSourceTranslatorForTests();
            const { RshogiLiveMobileHeader: Header } = (await vite.ssrLoadModule(
                fileURLToPath(
                    new URL(
                        "../../../packages/ui/src/components/rshogi-csa-live-viewer.tsx",
                        import.meta.url,
                    ),
                ),
            )) as { RshogiLiveMobileHeader: ComponentType<Record<string, unknown>> };
            markup = Object.entries(HEADER_STATES)
                .map(([state, props]) => {
                    const header = createElement(Header, {
                        meta: {
                            gameId: "g",
                            senteName: LIVE_NAMES[0],
                            goteName: LIVE_NAMES[1],
                            timeControl: {
                                kind: "countdown",
                                mainSeconds: 300,
                                byoyomiSeconds: 10,
                            },
                        },
                        clocks: NARROW_CLOCKS,
                        elapsedSinceAnchor: 0,
                        connectionState: "connected",
                        ...props,
                    });
                    // 右の 128px は、画面の余白と反転・音・設定のボタンが使う。
                    return `<div data-state="${state}" style="width: calc(100vw - 128px)">${renderToStaticMarkup(header)}</div>`;
                })
                .join("");
        } finally {
            await vite.close();
        }
    });

    for (const size of ["sp", "short", "android"] as const) {
        test(`高さがどの状態でも同じで、終局後は長い名前が切れない ${size}`, async ({
            page,
            baseURL,
        }) => {
            await page.setViewportSize(SIZES[size]);
            await routeApi(page, baseURL ?? "");
            await page.goto("/privacy");
            await page.locator("main h1").waitFor();
            await page.evaluate((html) => {
                document.body.innerHTML = html;
            }, markup);
            const states = page.locator("[data-state]");
            await expect(states).toHaveCount(Object.keys(HEADER_STATES).length);
            const heights = await states.evaluateAll((elements) =>
                elements.map((element) => element.getBoundingClientRect().height),
            );
            expect(new Set(heights).size, heights.join(" ")).toBe(1);
            for (const state of ["終局", "引き分け", "保存済み"]) {
                const cut = await page
                    .locator(`[data-state="${state}"] [data-side] .truncate`)
                    .evaluateAll((names) =>
                        names
                            .filter((name) => name.scrollWidth > name.clientWidth)
                            .map((name) => name.textContent),
                    );
                expect.soft(cut, state).toEqual([]);
            }
        });
    }
});

/** 1 手目から読み筋なしで始まる観戦。読み筋・切断・終局を試験から起こす */
async function openLive(page: Page, baseURL: string | undefined) {
    const played: string[] = [];
    const live = {
        socket: null as WebSocketRoute | null,
        refusing: false,
        send: (...lines: string[]) => {
            played.push(...lines.filter((line) => /^[+-]/.test(line)));
            live.socket?.send(`${lines.join("\n")}\n`);
        },
    };
    await page.clock.install();
    await openViewer(page, baseURL, "/privacy");
    await page.routeWebSocket(/\/spectate$/, (ws) => {
        if (live.refusing) {
            void ws.close({ code: 1011, reason: "drop" });
            return;
        }
        live.socket = ws;
        ws.onMessage((message) => {
            if (String(message).includes("MONITOR2ON")) ws.send(liveSnapshot(LIVE_NAMES, played));
        });
    });
    await page.goto(localizePath("/rshogi-viewer/live/layout-live", "ja"));
    const board = page.locator("[data-square]").last();
    const unavailable = page.getByText("切断済み");
    await page.clock.runFor(1000);
    await expect(async () => {
        await page.clock.runFor(200);
        expect((await board.count()) + (await unavailable.count())).toBeGreaterThan(0);
    }).toPass({ timeout: 40_000 });
    test.skip(live.socket === null, "棋譜の API を持たないビルドは、観戦の接続を開かない");
    await expect(board).toBeVisible();
    return live;
}

/** スコアボードの対局者名が省略されていないこと。1px 未満の不足でも省略されるので、文字の幅で比べる */
async function expectWholeNames(page: Page): Promise<void> {
    const cut = await page
        .locator("[data-side] .truncate")
        .filter({ visible: true })
        .evaluateAll((elements) =>
            elements
                .filter((element) => {
                    const text = document.createRange();
                    text.selectNodeContents(element);
                    const { width } = element.getBoundingClientRect();
                    return text.getBoundingClientRect().width > width + 0.1;
                })
                .map((element) => element.textContent),
        );
    expect.soft(cut, "省略された名前").toEqual([]);
}

const LIVE_SIZES = {
    pc: SIZES.pc,
    laptop: SIZES.laptop,
    ...TWO_COLUMN_SIZES,
    ...PHONE_SIZES,
    ...LANDSCAPE_SIZES,
} as const;

for (const [size, viewport] of entriesOf(LIVE_SIZES)) {
    test(`観戦は、読み筋・切断・再接続・終局のどれでも、盤と操作が動かない ${size}`, async ({
        page,
        baseURL,
    }) => {
        await page.setViewportSize(viewport);
        const live = await openLive(page, baseURL);
        const play = visibleButton(page, "この局面から対局");
        const back = visibleButton(page, "1手戻る");
        const still: Record<string, Locator> = {
            盤の左上: page.locator("[data-square]").first(),
            盤の右下: page.locator("[data-square]").last(),
            "1手戻る": back,
            反転: visibleButton(page, /反転/),
            ...(viewport.width >= 1280
                ? { 対局: play, このアプリについて: visibleButton(page, "このアプリについて") }
                : { 対局情報: visibleButton(page, "対局情報") }),
        };
        const reconnect = visibleButton(page, /再接続$/);
        live.send("+2726FU,T3");
        await expect(back).toBeEnabled();

        await expectStill(still, async () => {
            live.send("-8384FU,T3", "'* 120 +2625FU -8485FU");
            await expect(page.getByText(/8四歩/).first()).toBeAttached();
            if (viewport.width >= 1280) {
                await expect(page.getByText("2手目の読み筋")).toBeVisible();
            }
        });
        await back.click();
        await expectStill(still, async () => {
            live.refusing = true;
            await live.socket?.close({ code: 1011, reason: "drop" });
            await expect(async () => {
                await page.clock.runFor(10_000);
                await expect(reconnect).toBeVisible({ timeout: 200 });
            }).toPass({ timeout: 20_000 });
        });
        await expectReachable({ 再接続: reconnect });
        await expect(page.getByText(/終局/)).toHaveCount(0);
        await expectStill(still, async () => {
            live.refusing = false;
            await reconnect.click();
            await expect(reconnect).toHaveCount(0);
        });
        if (viewport.width >= 1000) {
            await expectWholeNames(page);
            if (viewport.width < 1280) {
                const info = await openSheet(page, "対局情報");
                for (const name of LIVE_NAMES) await expect(info.getByText(name)).toBeInViewport();
                await page.keyboard.press("Escape");
                await expect(info).toHaveCount(0);
            }
        }
        // さかのぼって見ていた手に留まる。
        await expect(visibleButton(page, "1手進む")).toBeEnabled();
        await expectStill(still, async () => {
            live.send("#RESIGN", "#WIN");
            await expect(page.getByText("Win").filter({ visible: true })).toBeVisible();
        });
        if (viewport.width >= 1000) {
            await expectWholeNames(page);
        }
        await expectNoPageScroll(page);
    });
}

test("観戦をつなぎ直した棋譜に評価値が無ければ、前の評価値と読み筋を残さない pc", async ({
    page,
    baseURL,
}) => {
    await page.setViewportSize(SIZES.pc);
    const live = await openLive(page, baseURL);
    const rows = page.getByRole("option");
    live.send("+2726FU,T3", "'* 120 -8384FU +2625FU");
    await expect(rows).toHaveText([/\+120/]);
    await live.socket?.close({ code: 1011, reason: "drop" });
    const closed = live.socket;
    await expect(async () => {
        await page.clock.runFor(2000);
        expect(live.socket).not.toBe(closed);
    }).toPass({ timeout: 20_000 });
    await expect(rows).toHaveText([/^(?!.*\+120)/]);
    await expect(rows.first().getByRole("button", { name: /読み筋/ })).toHaveCount(0);
    // 着手の後に届く評価値は、つなぎ直した棋譜に足す。
    live.send("-8384FU,T3", "'* 80 +2625FU");
    await expect(rows).toHaveText([/^(?!.*\+120)/, /\+80/]);
});
