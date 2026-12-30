import { expect, type Locator, type Page, test, type WebSocketRoute } from "@playwright/test";
import { LOCALES, type Locale } from "@shogi/i18n";
import type { ErrorCode, RoomSettings, Seat } from "@shogi/match-client";
import {
    expectNoPageScroll,
    expectReachable,
    expectStill,
    LANDSCAPE_SIZES,
    SIZES,
} from "./layout-fit";
import { installLayoutHooks, routeApi } from "./layout-setup";

installLayoutHooks();

const ROOM_ID = "Layout";
const GAME_SIZES = {
    ...SIZES,
    wide: { width: 1920, height: 1080 },
    tablet: { width: 820, height: 1180 },
    ...LANDSCAPE_SIZES,
};
const LONG_NAMES = { b: "とても長い名前で参加した先手の人の二十文字", w: "Long Opponent Name20" };

const LINE =
    "7g7f 8c8d 2g2f 4a3b 6i7h 8d8e 8h7g 3c3d 7i6h 2b7g+ 6h7g 3a4b 3i3h 4b3c 4g4f 7a6b 3h4g 6c6d 1g1f 6b6c 9g9f 1c1d 3g3f 9c9d".split(
        " ",
    );
/** 上の手順の途中の局面。画面は指し手を並べ直し、これと違えばサーバーに取り直しを頼む */
const SFENS = {
    0: "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1",
    3: "lnsgkgsnl/1r5b1/p1ppppppp/1p7/9/2P4P1/PP1PPPP1P/1B5R1/LNSGKGSNL w - 4",
    4: "lnsgk1snl/1r4gb1/p1ppppppp/1p7/9/2P4P1/PP1PPPP1P/1B5R1/LNSGKGSNL b - 5",
    24: "ln1gk2nl/1r4g2/2psppsp1/p2p2p1p/1p7/P1P2PPPP/1PSPPS3/2G4R1/LN2KG1NL b Bb 25",
} as const;
type Ply = keyof typeof SFENS;

const SETTINGS: RoomSettings = {
    startSfen: "startpos",
    timeControl: { type: "byoyomi", initialMs: 600_000, byoyomiMs: 30_000 },
    passRights: null,
    aiSupport: null,
    takeback: true,
};
/** 操作がいちばん多い部屋 */
const FULL_SETTINGS: RoomSettings = {
    ...SETTINGS,
    passRights: { initialCount: 2 },
    aiSupport: {
        b: { mode: "limited", limitCount: 3 },
        w: { mode: "limited", limitCount: 3 },
        searchDepth: null,
        searchTimeMs: 1000,
    },
};

interface RoomScene {
    seat: Seat;
    ply: Ply;
    settings?: RoomSettings;
    names?: typeof LONG_NAMES;
    locale?: Locale;
    /** 既定の snapshot から変える項目 */
    snapshot?: Record<string, unknown>;
}

/** サーバーの代わりに部屋を返し、試験から出来事を送る。 */
async function openGame(
    page: Page,
    baseURL: string | undefined,
    {
        seat,
        ply,
        settings = SETTINGS,
        names = { b: "せんて", w: "ごて" },
        locale = "ja",
        snapshot,
    }: RoomScene,
) {
    if (!baseURL) throw new Error("baseURL がありません");
    await routeApi(page, baseURL);
    await page.route(/\/api\/auth\/session/, (route) =>
        route.fulfill({ json: { authenticated: false } }),
    );
    await page.route(/\/api\/rooms\/Layout$/, (route) =>
        route.fulfill({
            json: {
                roomId: ROOM_ID,
                settings,
                status: "playing",
                players: { b: { name: names.b }, w: { name: names.w } },
            },
        }),
    );

    const passRights = settings.passRights && {
        b: settings.passRights.initialCount,
        w: settings.passRights.initialCount,
    };
    const { initialMs } = settings.timeControl;
    const clockFor = (running: "b" | "w" | null, remainMs = initialMs) => ({
        b: { remainMs },
        w: { remainMs },
        running,
        lastTickTs: Date.now(),
    });
    const turnAt = (n: number) => (n % 2 === 0 ? "b" : "w");
    let current: WebSocketRoute | null = null;
    let refuse = false;
    let eventId = 10;
    const send = (t: string, payload: unknown) =>
        current?.send(JSON.stringify({ v: 1, t, payload }));
    await page.routeWebSocket(/\/api\/rooms\/Layout\/ws$/, (ws) => {
        if (refuse) {
            void ws.close();
            return;
        }
        current = ws;
        ws.onMessage((data) => {
            const { t } = JSON.parse(String(data)) as { t: string };
            if (t !== "join" && t !== "resume") return;
            send("joined", {
                roomId: ROOM_ID,
                seat,
                youAre: seat === "s" ? "spectator" : "player",
                ...(seat === "s" ? {} : { resumeToken: "layout-token" }),
            });
            send("snapshot", {
                eventId,
                status: "playing",
                sfen: SFENS[ply],
                moves: LINE.slice(0, ply),
                moveElapsedMs: LINE.slice(0, ply).map((_, i) => (i + 1) * 1000),
                turn: turnAt(ply),
                clock: clockFor(turnAt(ply)),
                passRights,
                players: {
                    b: { name: names.b, online: true },
                    w: { name: names.w, online: true },
                },
                spectators: 0,
                settings,
                ...snapshot,
            });
        });
    });

    await page.context().addCookies([{ name: "ramu_locale", value: locale, url: baseURL }]);
    await page.addInitScript(
        ([roomId, player]) => {
            if (player === "s") return;
            localStorage.setItem(`ramu_resume_token_${roomId}`, "layout-token");
            localStorage.setItem(`ramu_seat_${roomId}`, player);
        },
        [ROOM_ID, seat],
    );
    await page.goto(`/online/${ROOM_ID}`);
    if (seat === "s") {
        await page.locator("#join-name").fill("みるひと");
        await page.getByRole("button", { name: "観戦者として参加する" }).click();
    }
    // 開発サーバーの初回は、変換を待つ
    await expect(square(page, "5e")).toBeVisible({ timeout: 30_000 });

    const event = (kind: string, body: object = {}) => {
        eventId += 1;
        send("event", { kind, eventId, serverTs: Date.now(), ...body });
    };
    return {
        event,
        error: (code: ErrorCode) => send("error", { code, message: "" }),
        /** 手順の次の 1 手を進める。 */
        move: (remainMs = initialMs) =>
            event("move", {
                usi: LINE[ply],
                turn: turnAt(ply + 1),
                passRights,
                elapsedMs: 1000,
                clock: clockFor(turnAt(ply + 1), remainMs),
            }),
        resign: (winner: "b" | "w") =>
            event("game_end", { result: { winner, reason: "resign" }, kifu: "" }),
        /** 切ってから、つなぎ直しも受け付けない。 */
        cut: async () => {
            refuse = true;
            await current?.close();
        },
    };
}

const square = (page: Page, id: string) => page.locator(`[data-square="${id}"]`);
const slot = (page: Page) => page.locator("[data-notice-slot]");
const actions = (page: Page) => page.locator("[data-game-actions]");
const clocks = (page: Page) => page.getByText(/^残り (\d+:\d\d|\d+秒)$/).filter({ visible: true });

/** 動いてはいけないもの。操作の行は、ボタンごとの場所も比べる。 */
async function fixedParts(page: Page): Promise<Record<string, Locator>> {
    const parts: Record<string, Locator> = {
        盤: square(page, "5e"),
        知らせの枠: slot(page),
        操作の行: actions(page),
    };
    // ダイアログが開いている間は役割では見つからないので、要素で探す
    const buttons = actions(page).locator("button");
    for (let i = 0; i < (await buttons.count()); i += 1) {
        parts[`操作 ${i + 1}`] = buttons.nth(i);
    }
    return parts;
}

/** 文が枠や自分のボタンからあふれず、画面の横にもはみ出さないことを確かめる。 */
async function expectTextFits(page: Page, area: Locator): Promise<void> {
    const clipped = await area.evaluate((element) =>
        [element, ...element.querySelectorAll("*")]
            .filter(
                (e) =>
                    e.scrollWidth > e.clientWidth + 1 ||
                    (e.tagName === "P" && e.scrollHeight > e.clientHeight + 1),
            )
            .map((e) => `${e.tagName} ${e.textContent}`),
    );
    expect.soft(clipped, "あふれた文").toEqual([]);
    const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect.soft(overflow, "横のはみ出し（px）").toBeLessThanOrEqual(0);
}

for (const [size, viewport] of Object.entries(GAME_SIZES)) {
    test.describe(`対局の画面 ${size}`, () => {
        test.use({ viewport });

        test(`対局者は送らずに盤・時計・操作を使え、1 手指しても終局しても動かない ${size}`, async ({
            page,
            baseURL,
        }) => {
            const game = await openGame(page, baseURL, {
                seat: "b",
                ply: 3,
                settings: FULL_SETTINGS,
                names: LONG_NAMES,
            });
            const buttons = actions(page).getByRole("button");
            await expectNoPageScroll(page);
            await expectReachable({
                盤の上端: square(page, "5a"),
                盤の下端: square(page, "5i"),
                相手の時計: clocks(page).first(),
                自分の時計: clocks(page).last(),
                投了: buttons.nth(0),
                待った: buttons.nth(1),
                パス: buttons.nth(2),
            });
            await expectTextFits(page, actions(page));

            await expectStill(await fixedParts(page), async () => {
                game.move();
                await expect(square(page, "3b")).toHaveAccessibleName(/^3b 後手の金/);
            });
            const { 盤, 知らせの枠, 操作の行 } = await fixedParts(page);
            await expectStill(
                { 盤, 知らせの枠, 操作の行 },
                async () => {
                    game.resign("b");
                    await page.getByRole("button", { name: "盤面を見る" }).click();
                    await expect(page.getByRole("button", { name: "結果を表示" })).toBeFocused();
                },
                // 列では、操作が減ると段も減る。上の段の場所は同じ
                { sizeMayChange: ["操作の行"] },
            );
            await expectNoPageScroll(page);
            await expectReachable({
                結果を表示: page.getByRole("button", { name: "結果を表示" }),
                "1手戻る": page.getByRole("button", { name: "1手戻る" }),
                自分の時計: clocks(page).last(),
            });
        });

        test(`観戦者は送らずに手送りと時計を使える ${size}`, async ({ page, baseURL }) => {
            await openGame(page, baseURL, { seat: "s", ply: 24, names: LONG_NAMES });
            await expectNoPageScroll(page);
            await expectReachable({
                盤の上端: square(page, "5a"),
                盤の下端: square(page, "5i"),
                最初へ戻る: page.getByRole("button", { name: /^最初/ }),
                "1手戻る": page.getByRole("button", { name: "1手戻る" }),
                時計: clocks(page).last(),
            });
        });

        test(`長い名前と使用回数のある終局の結果で、閉じる操作がいつも見える ${size}`, async ({
            page,
            baseURL,
        }) => {
            await openGame(page, baseURL, {
                seat: "b",
                ply: 24,
                names: LONG_NAMES,
                settings: FULL_SETTINGS,
                snapshot: {
                    status: "finished",
                    result: { winner: "b", reason: "resign" },
                    analysisLog: [
                        { seat: "b", ply: 3 },
                        { seat: "w", ply: 4 },
                    ],
                },
            });
            const dialog = page.getByRole("dialog");
            await expectReachable({
                盤面を見る: dialog.getByRole("button", { name: "盤面を見る" }),
                トップへ戻る: dialog.getByRole("button", { name: "トップへ戻る" }),
            });
        });
    });
}

for (const size of ["laptop", "short", "se", "android", "landscape-667"] as const) {
    test.describe(`対局中の知らせ ${size}`, () => {
        test.use({ viewport: GAME_SIZES[size] });

        test(`どの知らせが出ても盤と操作は動かず、文は枠に収まる ${size}`, async ({
            page,
            baseURL,
        }) => {
            for (const locale of LOCALES) {
                await test.step(locale, async () => {
                    const game = await openGame(page, baseURL, {
                        seat: "b",
                        ply: 3,
                        settings: FULL_SETTINGS,
                        locale,
                    });
                    await expectTextFits(page, actions(page));
                    const parts = await fixedParts(page);
                    const notice = slot(page).locator("p");
                    const shown = async (act: () => void) => {
                        const before = await notice.or(slot(page)).last().textContent();
                        await expectStill(parts, async () => {
                            act();
                            await expect(notice).toBeVisible();
                            await expect(notice).not.toHaveText(before ?? "");
                        });
                        await expectTextFits(page, slot(page));
                    };
                    await shown(() => game.event("takeback_requested", { seat: "b", ply: 3 }));
                    await expectReachable({ 取り消す: slot(page).getByRole("button") });
                    await shown(() => game.event("takeback_rejected"));
                    await shown(() => game.error("CHECKMATE_NOT_CONFIRMED"));
                    await shown(() => game.error("SPECTATOR_FORBIDDEN"));
                });
            }
        });

        test(`待ったに答えるダイアログは盤を隠さず、2 つの返事が見える ${size}`, async ({
            page,
            baseURL,
        }) => {
            const game = await openGame(page, baseURL, { seat: "b", ply: 4 });
            await expectStill(await fixedParts(page), async () => {
                game.event("takeback_requested", { seat: "w", ply: 4 });
                await expect(page.getByRole("alertdialog")).toContainText("3二金(41)");
            });
            await expectReachable({
                拒否する: page.getByRole("button", { name: "拒否する" }),
                承認する: page.getByRole("button", { name: "承認する" }),
            });
            const board = await square(page, "5i").boundingBox();
            const dialog = await page.getByRole("alertdialog").boundingBox();
            if (!board || !dialog) throw new Error("盤かダイアログがありません");
            const overlaps =
                dialog.x < board.x + board.width &&
                board.x < dialog.x + dialog.width &&
                dialog.y < board.y + board.height &&
                board.y < dialog.y + dialog.height;
            expect(overlaps, "ダイアログが盤の下端に重なる").toBe(false);
        });

        test(`接続が切れても、案内は名前・時計・盤に重ならない ${size}`, async ({
            page,
            baseURL,
        }) => {
            test.setTimeout(120_000);
            const game = await openGame(page, baseURL, { seat: "b", ply: 3 });
            const parts = await fixedParts(page);
            await expectStill(parts, async () => {
                game.event("player_offline", { seat: "w" });
                await expect(page.getByText("切断中")).toBeVisible();
            });
            const reload = page.getByRole("button", { name: "再読み込み" });
            await expectStill(parts, async () => {
                await game.cut();
                await expect(reload).toBeVisible({ timeout: 60_000 });
            });
            await expectTextFits(page, slot(page));
            await expectReachable({
                再読み込み: reload,
                相手の時計: clocks(page).first(),
                自分の時計: clocks(page).last(),
                盤の上端: square(page, "5a"),
            });
        });
    });
}

for (const size of ["pc", "sp"] as const) {
    test.describe(`時計 ${size}`, () => {
        test.use({ viewport: SIZES[size] });

        test(`残り 10 秒を切っても、時計も隣も動かない ${size}`, async ({ page, baseURL }) => {
            const game = await openGame(page, baseURL, {
                seat: "b",
                ply: 3,
                settings: {
                    ...SETTINGS,
                    timeControl: { type: "byoyomi", initialMs: 600_000, byoyomiMs: 12_000 },
                },
            });
            const own = clocks(page).last();
            const parts = { 盤: square(page, "5e"), 操作の行: actions(page) };
            const cell = own.locator("xpath=ancestor::*[contains(@class,'inline-grid')][1]");
            await expectStill({ ...parts, 時計の場所: cell }, async () => {
                game.move(0);
                await expect(own).toHaveText(/^残り [1-9]秒$/);
            });
            await expectTextFits(page, actions(page));
        });
    });
}

for (const size of ["laptop", "se", "landscape-667"] as const) {
    test.describe(`棋譜の一覧 ${size}`, () => {
        test.use({ viewport: GAME_SIZES[size] });

        test(`開くと最新の手が見え、送る箱は 1 つだけ ${size}`, async ({ page, baseURL }) => {
            await openGame(page, baseURL, { seat: "b", ply: 24 });
            const open = actions(page).getByRole("button", { name: "棋譜", exact: true });
            if (size !== "laptop") await open.click();
            const latest = page.locator("[aria-current='true']").filter({ hasText: "24." });
            await expectReachable({ 最新の手: latest });
            const scrollers = await latest.evaluate((element) => {
                let count = 0;
                for (let e = element.parentElement; e; e = e.parentElement) {
                    const { overflowY } = getComputedStyle(e);
                    if (/auto|scroll/.test(overflowY) && e.scrollHeight > e.clientHeight + 1) {
                        count += 1;
                    }
                }
                return count;
            });
            expect(scrollers).toBe(1);
        });
    });
}

for (const size of ["se", "landscape-667"] as const) {
    test.describe(`解析のシート ${size}`, () => {
        test.use({ viewport: GAME_SIZES[size] });

        test(`開いてすぐ、送らずに解析を始められる ${size}`, async ({ page, baseURL }) => {
            await openGame(page, baseURL, { seat: "b", ply: 4, settings: FULL_SETTINGS });
            await actions(page)
                .getByRole("button", { name: /^AI 解析|^AI解析/ })
                .click();
            await expectReachable({
                解析する: page.getByRole("button", { name: "解析する" }),
                閉じる: page.getByRole("button", { name: "閉じる" }),
            });
        });
    });
}

test.describe("対局者の名前", () => {
    test.use({ viewport: GAME_SIZES["landscape-667"] });

    test("いちばん狭い列でも、短い名前は勝ちの印が付いて切れない landscape-667", async ({
        page,
        baseURL,
    }) => {
        const game = await openGame(page, baseURL, { seat: "b", ply: 3, settings: FULL_SETTINGS });
        game.resign("b");
        await page.getByRole("button", { name: "盤面を見る" }).click();
        await expect(page.getByText("勝ち", { exact: true })).toBeVisible();
        const clipped = await page
            .getByText("▲ せんて", { exact: true })
            .evaluate((element) => element.scrollWidth > element.clientWidth);
        expect(clipped).toBe(false);
    });
});
