import { expect, type Locator, type Page, test } from "@playwright/test";
import { type Locale, localizePath } from "@shogi/i18n";
import { expectNoPageScroll, expectReachable, expectStill, SIZES } from "./layout-fit";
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

// 飛車の往復。手数だけを伸ばす。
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
            `'** ${(index % 7) * 60 - 120} ${Array.from({ length: 12 }, (_, step) => SHUTTLE[(index + 1 + step) % 4]).join(" ")}`,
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

const LIVE_SNAPSHOT = [
    "##[MONITOR2] BEGIN g",
    "BEGIN Game_Summary",
    "Protocol_Version:1.2",
    "Protocol_Mode:Server",
    "Format:Shogi 1.0",
    "Name+:RAMU",
    "Name-:SampleEngine",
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
    ...Array.from({ length: 40 }, (_, index) => [
        `${SHUTTLE[index % 4]},T3`,
        `'* ${index * 10} ${SHUTTLE[(index + 1) % 4]} ${SHUTTLE[(index + 2) % 4]}`,
    ]).flat(),
    "##[MONITOR2] END",
].join("\n");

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
            if (String(message).includes("MONITOR2ON")) ws.send(`${LIVE_SNAPSHOT}\n`);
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
            await expectReachable({ "1手進む": next });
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
