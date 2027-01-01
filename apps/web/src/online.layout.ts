import { expect, type Locator, type Page, test, type WebSocketRoute } from "@playwright/test";
import { LOCALES, type Locale } from "@shogi/i18n";
import type { ErrorCode, RoomSettings, Seat } from "@shogi/match-client";
import { dragByMouse, dragByTouch, dragWithTwoFingers, heldPiece } from "./layout-drag";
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
/** 盤の無い画面は、タブレットの横向きと、ブラウザのバーが高さを取る横向きのスマートフォンでも使えるようにする */
const FORM_SIZES = {
    ...GAME_SIZES,
    "tablet-landscape": { width: 1024, height: 768 },
    "landscape-330": { width: 812, height: 330 },
};
const FORM_LOCALE_SIZES = ["laptop", "se", "android", "landscape-667"] as const;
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
    let lastUseId: number | null = null;
    let lastPingTs = 0;
    const sentMoves: string[] = [];
    const send = (t: string, payload: unknown) =>
        current?.send(JSON.stringify({ v: 1, t, payload }));
    await page.routeWebSocket(/\/api\/rooms\/Layout\/ws$/, (ws) => {
        if (refuse) {
            void ws.close();
            return;
        }
        current = ws;
        ws.onMessage((data) => {
            const { t, clientMsgId, payload } = JSON.parse(String(data));
            if (t === "use_analysis") lastUseId = clientMsgId;
            if (t === "ping") lastPingTs = payload.ts;
            if (t === "move") sentMoves.push(payload.usi);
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
        await joinButtons(page).last().click();
    }
    // 開発サーバーの初回は、変換を待つ
    await expect(square(page, "5e")).toBeVisible({ timeout: 30_000 });

    const event = (kind: string, body: object = {}) => {
        eventId += 1;
        send("event", { kind, eventId, serverTs: Date.now(), ...body });
    };
    return {
        event,
        /** 画面が送ってきた指し手 */
        sentMoves,
        error: (code: ErrorCode) => send("error", { code, message: "" }),
        /** 解析の使用の届け出を拒む。 */
        refuseAnalysis: async (code: ErrorCode) => {
            await expect.poll(() => lastUseId).not.toBeNull();
            send("error", { code, message: "", clientMsgId: lastUseId });
            send("pong", { ts: lastPingTs, serverTs: Date.now() });
        },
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

/** ▲７六歩 △３四歩 の後。角で２二の角を取ると、成るかどうかを選べる */
const BISHOPS_FACING = {
    sfen: "lnsgkgsnl/1r5b1/pppppp1pp/6p2/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL b - 3",
    moves: ["7g7f", "3c3d"],
    moveElapsedMs: [1000, 1000],
};

for (const [size, viewport] of Object.entries({
    laptop: SIZES.laptop,
    se: SIZES.se,
    "landscape-667": LANDSCAPE_SIZES["landscape-667"],
})) {
    test.describe(`成りの選択 ${size}`, () => {
        test.use({ viewport });

        for (const how of ["駒を押す", "駒を Enter で選ぶ", "駒を掴んで動かす"] as const) {
            test(`成りを選ぶ間に別の${how}と、見えている駒と違う手を送らない ${size}`, async ({
                page,
                baseURL,
                hasTouch,
            }) => {
                const game = await openGame(page, baseURL, {
                    seat: "b",
                    ply: 4,
                    snapshot: BISHOPS_FACING,
                });
                const drag = hasTouch ? dragByTouch : dragByMouse;
                await drag(page, { from: square(page, "8h"), to: square(page, "2b") });
                const promote = page.getByRole("button", { name: "成る", exact: true });
                await expect(promote.locator("img")).toHaveAttribute("src", /horse/);
                if (how === "駒を掴んで動かす") {
                    const grab = { from: square(page, "2g"), to: square(page, "2f") };
                    await (hasTouch
                        ? dragByTouch(page, { ...grab, hold: false })
                        : dragByMouse(page, grab));
                    // 掴めないので、札は動かす駒のまま残る
                    await expect(promote.locator("img")).toHaveAttribute("src", /horse/);
                    await promote.click();
                    await expect.poll(() => game.sentMoves).toEqual(["8h2b+"]);
                    return;
                }
                if (how === "駒を押す") await square(page, "2g").click();
                else {
                    await square(page, "2g").focus();
                    await page.keyboard.press("Enter");
                }
                await expect(promote).toHaveCount(0);
                await square(page, "2g").click();
                await square(page, "2f").click();
                await expect.poll(() => game.sentMoves).toEqual(["2g2f"]);
            });
        }

        for (const first of ["空いたマス", "相手の駒", "自分の駒"] as const) {
            test(`2 本の指で触れても、駒は動かず指し手を送らない（1 本目は${first}） ${size}`, async ({
                page,
                baseURL,
                hasTouch,
            }) => {
                test.skip(!hasTouch, "指で触れる端末だけ");
                const game = await openGame(page, baseURL, {
                    seat: "b",
                    ply: 4,
                    snapshot: BISHOPS_FACING,
                });
                const own = first === "自分の駒";
                const [a, b, to] = own
                    ? ["2g", "5e", "2f"]
                    : [first === "空いたマス" ? "5e" : "5c", "2g", "2f"];
                await dragWithTwoFingers(page, {
                    first: square(page, a),
                    second: square(page, b),
                    moving: own ? "first" : "second",
                    to: square(page, to),
                });
                await expect(heldPiece(page)).toHaveCount(0);
                await page.waitForTimeout(300);
                expect(game.sentMoves).toEqual([]);
                await dragByTouch(page, { from: square(page, "2g"), to: square(page, "2f") });
                await expect.poll(() => game.sentMoves).toEqual(["2g2f"]);
            });
        }
    });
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
                    // 幅 1px は、読み上げだけに出す文
                    e.clientWidth !== 1 &&
                    (e.scrollWidth > e.clientWidth + 1 ||
                        (e.tagName === "P" && e.scrollHeight > e.clientHeight + 1)),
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

        test(`自分の番だけ、駒を掴んで動かして指せる ${size}`, async ({
            page,
            baseURL,
            hasTouch,
        }) => {
            const game = await openGame(page, baseURL, { seat: "b", ply: 3 });
            const drag = (from: string, to: string, grabbable: boolean) => {
                const holding = {
                    from: square(page, from),
                    to: square(page, to),
                    whileHolding: () => expect(heldPiece(page)).toHaveCount(grabbable ? 1 : 0),
                };
                return hasTouch && grabbable
                    ? dragByTouch(page, holding)
                    : dragByMouse(page, holding);
            };
            await drag("6i", "7h", false);
            game.move();
            await expect(square(page, "3b")).toHaveAccessibleName(/^3b 後手の金/);
            await expectStill(await fixedParts(page), async () => {
                await drag("6i", "7h", true);
                await expect.poll(() => game.sentMoves).toEqual(["6i7h"]);
            });
            game.resign("b");
            await page.getByRole("button", { name: "盤面を見る" }).click();
            await drag("6i", "7h", false);
            expect(game.sentMoves).toEqual(["6i7h"]);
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
                観戦をやめる: page.getByRole("button", { name: "観戦をやめる" }),
            });
            await expectTextFits(page, actions(page));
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
                コピー: dialog.getByRole("button", { name: "コピー" }),
                ダウンロード: dialog.getByRole("button", { name: "ダウンロード" }),
            });
        });
    });
}

for (const size of ["laptop", "short", "se", "android", "landscape-667", "tablet"] as const) {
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

        test(`待ったに答えるダイアログは盤と自分の名前・時計を隠さず、2 つの返事が見える ${size}`, async ({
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
            const dialog = await page.getByRole("alertdialog").boundingBox();
            for (const [name, part] of Object.entries({
                盤の下端: square(page, "5i"),
                自分の名前: page.getByText("▲ せんて", { exact: true }),
                自分の時計: clocks(page).last(),
            })) {
                const box = await part.boundingBox();
                if (!box || !dialog) throw new Error(`${name}かダイアログがありません`);
                const overlaps =
                    dialog.x < box.x + box.width &&
                    box.x < dialog.x + dialog.width &&
                    dialog.y < box.y + box.height &&
                    box.y < dialog.y + dialog.height;
                expect.soft(overlaps, `ダイアログが${name}に重なる`).toBe(false);
            }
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
            const visibleRows = await latest.evaluate((element) => {
                const row = element.getBoundingClientRect();
                let box = element.parentElement;
                while (box && !/auto|scroll/.test(getComputedStyle(box).overflowY)) {
                    box = box.parentElement;
                }
                return box ? box.clientHeight / row.height : 0;
            });
            expect(visibleRows, "一度に見える手の数").toBeGreaterThan(5);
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
                解析する: page.getByRole("button", { name: /^解析する/ }),
                閉じる: page.getByRole("button", { name: "閉じる" }),
            });
        });

        test(`回数を決めた部屋で、使用の答えを待つ間もボタンは動かず、拒まれたらわけが見える ${size}`, async ({
            page,
            baseURL,
        }) => {
            const game = await openGame(page, baseURL, {
                seat: "b",
                ply: 4,
                settings: FULL_SETTINGS,
            });
            const board = await fixedParts(page);
            await expectStill(board, async () => {
                await actions(page)
                    .getByRole("button", { name: /^AI解析/ })
                    .click();
                const sheet = page.getByRole("dialog");
                const analyze = sheet.locator("button").last();
                await expect(analyze).toHaveText(/^解析する/);
                // 開く動きの途中の場所を比べない
                await page.waitForTimeout(400);
                await expectStill({ シート: sheet, 解析する: analyze }, async () => {
                    await analyze.click();
                    await expect(analyze).toBeDisabled();
                    await expect(analyze).toHaveText(/^解析中/);
                });
                await game.refuseAnalysis("SPECTATOR_FORBIDDEN");
                await expect(sheet).toBeHidden();
                await expect(slot(page)).toContainText("この画面では操作できません");
            });
            await expectReachable({ わけ: slot(page).locator("p") });
        });

        test(`シートを開くと中へ、閉じると開いたボタンへフォーカスが移る ${size}`, async ({
            page,
            baseURL,
        }) => {
            await openGame(page, baseURL, { seat: "b", ply: 4, settings: FULL_SETTINGS });
            for (const name of [/^棋譜$/, /^AI解析/]) {
                const opener = actions(page).getByRole("button", { name });
                await opener.focus();
                await page.keyboard.press("Enter");
                const sheet = page.getByRole("dialog");
                await expect(sheet).toBeFocused();
                await page.keyboard.press("Tab");
                await expect(sheet.locator(":focus")).toHaveCount(1);
                await page.keyboard.press("Escape");
                await expect(sheet).toBeHidden();
                await expect(opener).toBeFocused();
            }
        });
    });
}

for (const [size, locale] of [
    ["landscape-667", "ja"],
    ["android", "en"],
] as const) {
    test.describe(`対局者の名前 ${size} ${locale}`, () => {
        test.use({ viewport: GAME_SIZES[size] });

        test(`観戦者がいて勝ちの印が付いても、短い名前は切れない ${size} ${locale}`, async ({
            page,
            baseURL,
        }) => {
            const game = await openGame(page, baseURL, {
                seat: "b",
                ply: 3,
                settings: FULL_SETTINGS,
                snapshot: { spectators: 12 },
                locale,
            });
            const name = page.getByText("▲ せんて", { exact: true });
            const isClipped = () =>
                name.evaluate((element) => element.scrollWidth > element.clientWidth);
            expect(await isClipped()).toBe(false);
            game.resign("b");
            await page.getByRole("button", { name: /^(盤面を見る|View board)$/ }).click();
            await expect(page.getByText(/^(勝ち|Won)$/)).toBeVisible();
            expect(await isClipped()).toBe(false);
        });
    });
}

test.describe("解析の欄 laptop", () => {
    test.use({ viewport: SIZES.laptop });

    test("終局しても「解析する」は動かない laptop", async ({ page, baseURL }) => {
        const game = await openGame(page, baseURL, {
            seat: "b",
            ply: 4,
            settings: FULL_SETTINGS,
        });
        await page.getByRole("tab", { name: /^AI/ }).click();
        const analyze = page.getByRole("button", { name: /^解析する/ });
        await expect(analyze).toHaveText("解析する (残り 3 回)");
        await expectStill({ 解析する: analyze }, async () => {
            game.resign("b");
            await page.getByRole("button", { name: "盤面を見る" }).click();
            await expect(analyze).toHaveText("解析する");
        });
    });
});

const createButton = (page: Page) =>
    // 文言は送信中に替わるので、下の帯のボタンとして探す
    page.locator("button[aria-busy]");
const startPosition = (page: Page) => page.getByRole("combobox");
const sfenInput = (page: Page) => page.locator("input.font-mono");

async function chooseSfen(page: Page): Promise<void> {
    await startPosition(page).click();
    await page.getByRole("option").last().click();
    // 選択肢が閉じきるまでは、画面のどこも押せない。
    await expect(page.locator("[role='listbox']")).toHaveCount(0);
    await sfenInput(page).fill("abc");
    await expect(sfenInput(page)).toHaveAttribute("aria-invalid", "true");
}

/** 設定のシートの中で、選ぶ・打つ・押すところの数。詳細設定は、使う設定を全部選んだとき */
const CLOCK_SHEET_CONTROLS = 6;
const DETAIL_SHEET_CONTROLS = 13;
/** パス権・解析の時間・先手と後手の解析の回数 */
const DETAIL_NUMBER_INPUTS = 4;

async function openCreate(page: Page, baseURL: string | undefined, locale: Locale = "ja") {
    if (!baseURL) throw new Error("baseURL がありません");
    await routeApi(page, baseURL);
    await page.context().addCookies([{ name: "ramu_locale", value: locale, url: baseURL }]);
    await page.goto("/online/create");
    await expect(page.locator("#player-name")).toBeVisible({ timeout: 30_000 });
}

for (const [size, viewport] of Object.entries(FORM_SIZES)) {
    test.describe(`ルームを作る ${size}`, () => {
        test.use({ viewport });

        test(`送らずに設定して作れ、設定を変えても誤りが出ても動かない ${size}`, async ({
            page,
            baseURL,
        }) => {
            await openCreate(page, baseURL);
            const submit = createButton(page);
            const presets = page.locator("input[name=clock-preset]");
            const details = page.getByRole("button", { name: "詳細設定" });
            const customClock = page.getByRole("button", { name: /^ほかの時間を決める/ });
            const inline = (await details.count()) === 0;
            await expectNoPageScroll(page);
            await expectReachable({
                名前: page.locator("#player-name"),
                持ち時間の候補: presets.first(),
                無制限: presets.last(),
                開始局面: startPosition(page),
                作る: submit,
                ...(inline
                    ? { 考える時間: page.locator("#ai-search-time") }
                    : { 詳細設定: details, ほかの時間: customClock }),
            });
            if (viewport.height > 340) {
                await expectReachable({ 見出し: page.getByRole("heading", { level: 1 }) });
            }

            const parts = {
                名前: page.locator("#player-name"),
                "5 分の候補": presets.nth(1),
                無制限: presets.last(),
                開始局面: startPosition(page),
                作る: submit,
            };
            await expectStill(parts, async () => {
                await page.locator("#player-name").fill("やまだ");
                await presets.nth(1).check();
                if (!inline) await customClock.click();
                await page.getByRole("radio", { name: "無制限" }).last().check();
                await page.getByRole("radio", { name: "秒読み", exact: true }).check();
                await page.locator("#initial-minutes").fill("");
                await expect(page.locator("#time-error")).toBeVisible();
                await page.locator("#byoyomi-seconds").fill("");
                await expect(submit).toBeEnabled();
                if (!inline) {
                    await page.keyboard.press("Escape");
                    await details.click();
                }
                await page.getByRole("radio", { name: "あり" }).check();
                await page.locator("#pass-rights-count").fill("99");
                await expect(submit).toBeEnabled();
                await page.locator("#ai-support").check();
                if (!inline) await page.keyboard.press("Escape");
            });
            await expectStill(parts, () => chooseSfen(page));
            await expect(submit).toHaveAccessibleName("平手に戻して作る");
            await expect(submit).toBeEnabled();
            await expectNoPageScroll(page);
            await expectReachable({ SFEN: sfenInput(page), 作る: submit });
        });
    });
}

for (const [size, viewport] of Object.entries(FORM_SIZES)) {
    test.describe(`ルームの設定のシート ${size}`, () => {
        test.use({ viewport });

        test(`どの言語でも、全部選んでも送らずに使え、要約は 2 行までで切れない ${size}`, async ({
            page,
            baseURL,
            isMobile,
        }) => {
            test.skip(
                !isMobile && viewport.width < 340,
                "PC の幅 320px は、スクロールバーの分だけ実機のスマートフォンより狭い",
            );
            test.setTimeout(120_000);
            for (const locale of LOCALES) {
                await test.step(locale, async () => {
                    await openCreate(page, baseURL, locale);
                    const triggers = page.locator("main button[aria-haspopup='dialog']");
                    // 2 列の画面は、シートを使わずに全部出す
                    if ((await triggers.count()) === 0) return;
                    const dialog = page.getByRole("dialog");
                    const openSheet = async (index: number) => {
                        await triggers.nth(index).click();
                        await expect(dialog).toBeVisible();
                        // 開く動きの途中の場所を測らない
                        await page.waitForTimeout(400);
                    };
                    const expectAllReachable = async (count: number) => {
                        const controls = dialog
                            .locator("label:has(input), input:not(label input), button")
                            .filter({ visible: true });
                        await expect(controls).toHaveCount(count);
                        const parts: Record<string, Locator> = {};
                        // 先手と後手の欄は文が同じなので、順番を付けて区別する
                        for (const [index, control] of (await controls.all()).entries()) {
                            const name = await control.evaluate((e) => e.id || e.textContent || "");
                            parts[`${index + 1} ${name}`] = control;
                        }
                        await expectReachable(parts);
                    };
                    await openSheet(0);
                    await expectAllReachable(CLOCK_SHEET_CONTROLS);
                    await page.locator("#initial-minutes").fill("7");
                    await page.keyboard.press("Escape");
                    await expect(dialog).toBeHidden();

                    await openSheet(1);
                    await page.locator("[name='pass-rights']").last().check();
                    await page.locator("#takeback").check();
                    await page.locator("#ai-support").check();
                    for (const name of ["aiBMode", "aiWMode"]) {
                        await page.locator(`[name='${name}']`).last().check();
                    }
                    await expect(dialog.locator("input[type='number']")).toHaveCount(
                        DETAIL_NUMBER_INPUTS,
                    );
                    await expectAllReachable(DETAIL_SHEET_CONTROLS);
                    await page.keyboard.press("Escape");
                    await expect(dialog).toBeHidden();
                    await expectTextFits(page, triggers.nth(0));
                    await expectTextFits(page, triggers.nth(1));
                    const lines = await page.locator("#room-details-summary").evaluate((e) => {
                        const range = document.createRange();
                        range.selectNodeContents(e);
                        return range.getBoundingClientRect().height;
                    });
                    expect.soft(lines, "要約の高さ（px）").toBeLessThanOrEqual(32);
                });
            }
        });
    });
}

for (const size of ["sp", "short", "se", "android"] as const) {
    test.describe(`人の確認の枠 ${size}`, () => {
        test.use({ viewport: SIZES[size] });

        test(`確認の枠が出ても、作るボタンは動かず画面に残る ${size}`, async ({
            page,
            baseURL,
        }) => {
            await openCreate(page, baseURL);
            const submit = createButton(page);
            await expectStill({ 作る: submit }, () =>
                submit.evaluate((button) => {
                    const slot = button.closest(".sticky")?.firstElementChild;
                    if (!slot) throw new Error("確認の枠を置く場所がありません");
                    const frame = document.createElement("div");
                    frame.style.height = "65px";
                    slot.append(frame);
                }),
            );
            await expectReachable({ 作る: submit });
        });
    });
}

/** 参加前の部屋を開く。席に着く・離れるの応答は、サーバーの代わりに返す。 */
async function openLobby(
    page: Page,
    baseURL: string | undefined,
    {
        players = {},
        locale = "ja",
    }: { players?: Partial<Record<"b" | "w", string>>; locale?: Locale },
) {
    if (!baseURL) throw new Error("baseURL がありません");
    await routeApi(page, baseURL);
    const seats = Object.fromEntries(
        (["b", "w"] as const).map((seat) => {
            const name = players[seat];
            return [seat, name === undefined ? null : { name, online: false }];
        }),
    );
    await page.route(/\/api\/rooms\/Layout$/, (route) =>
        route.fulfill({
            json: { roomId: ROOM_ID, settings: FULL_SETTINGS, status: "waiting", players: seats },
        }),
    );
    let current: WebSocketRoute | null = null;
    let refuseConnection = false;
    let dropSettings = false;
    let startSfen = FULL_SETTINGS.startSfen;
    await page.routeWebSocket(/\/api\/rooms\/Layout\/ws$/, (ws) => {
        if (refuseConnection) {
            void ws.close();
            return;
        }
        current = ws;
        const send = (t: string, payload?: unknown) =>
            ws.send(JSON.stringify({ v: 1, t, payload }));
        ws.onMessage((data) => {
            const { t, payload } = JSON.parse(String(data));
            if (t === "ping") send("pong", { ts: payload.ts, serverTs: Date.now() });
            if (t === "update_settings" && !dropSettings) {
                startSfen = payload.startSfen;
                send("event", {
                    kind: "settings_updated",
                    eventId: 2,
                    serverTs: Date.now(),
                    settings: { startSfen },
                });
            }
            if (t === "leave") {
                for (const seat of ["b", "w"]) if (seats[seat]?.online) seats[seat] = null;
                send("left");
            }
            if (t !== "join" && t !== "resume") return;
            if (t === "join") {
                seats[payload.seat] = { name: payload.name, online: true };
                send("joined", {
                    roomId: ROOM_ID,
                    seat: payload.seat,
                    youAre: "player",
                    resumeToken: "layout-token",
                });
            }
            const { initialMs } = FULL_SETTINGS.timeControl;
            send("snapshot", {
                eventId: 1,
                status: "waiting",
                sfen: SFENS[0],
                moves: [],
                turn: "b",
                clock: {
                    b: { remainMs: initialMs },
                    w: { remainMs: initialMs },
                    running: null,
                    lastTickTs: Date.now(),
                },
                passRights: null,
                players: seats,
                spectators: 0,
                settings: { ...FULL_SETTINGS, startSfen },
            });
        });
    });
    await page.context().addCookies([{ name: "ramu_locale", value: locale, url: baseURL }]);
    // 前に着いた席へ自動で戻らないようにする
    await page.addInitScript((roomId) => {
        localStorage.removeItem(`ramu_resume_token_${roomId}`);
        localStorage.removeItem(`ramu_seat_${roomId}`);
    }, ROOM_ID);
    await page.goto(`/online/${ROOM_ID}`);
    await expect(page.locator("#join-name")).toBeVisible({ timeout: 30_000 });
    return {
        /** 開始局面の変更を、知らせずに捨てる。 */
        ignoreSettings: () => {
            dropSettings = true;
        },
        cut: async () => {
            refuseConnection = true;
            await current?.close();
        },
        allowReconnect: () => {
            refuseConnection = false;
        },
    };
}

/** 先手・後手・観戦の順に並ぶ、参加のボタン。 */
const joinButtons = (page: Page) => page.locator("section:has(#join-name) button");

for (const [size, viewport] of Object.entries(FORM_SIZES)) {
    test.describe(`参加前と待機 ${size}`, () => {
        test.use({ viewport });

        test(`送らずに参加でき、名前を入れてもボタンは動かない ${size}`, async ({
            page,
            baseURL,
        }) => {
            await openLobby(page, baseURL, {});
            const parts = {
                名前: page.locator("#join-name"),
                先手: joinButtons(page).nth(0),
                後手: joinButtons(page).nth(1),
                観戦: joinButtons(page).nth(2),
            };
            await expectNoPageScroll(page);
            await expectReachable(parts);
            await expectStill(parts, async () => {
                await page.locator("#join-name").fill(LONG_NAMES.b);
                await expect(joinButtons(page).first()).toBeEnabled();
            });
        });

        test(`待機中に送らずに招待リンク・離席・開始局面を使える ${size}`, async ({
            page,
            baseURL,
        }) => {
            await openLobby(page, baseURL, { players: { b: LONG_NAMES.b } });
            await page.locator("#join-name").fill(LONG_NAMES.w);
            await joinButtons(page).last().click({ trial: true });
            await page.getByRole("button", { name: /^後手で参加/ }).click();
            const parts = {
                招待リンク: page.locator("#room-invite-url"),
                コピー: page.getByRole("button", { name: "コピー" }),
                席を離れる: page.getByRole("button", { name: "席を離れる" }),
                開始局面: startPosition(page),
            };
            await expect(parts.席を離れる).toBeVisible();
            await expectNoPageScroll(page);
            await expectReachable(parts);
            await expectStill(parts, () => chooseSfen(page));
            await expectNoPageScroll(page);
            await parts.席を離れる.click();
            await expect(page.locator("#join-name")).toBeVisible();
            await expectReachable({ 先手: page.getByRole("button", { name: /^先手/ }) });
        });

        test(`待機中に切れて、つなぎ直しても部品は動かず、つながるまでは届かない操作を押せない ${size}`, async ({
            page,
            baseURL,
        }) => {
            const lobby = await openLobby(page, baseURL, { players: { b: LONG_NAMES.b } });
            await page.locator("#join-name").fill(LONG_NAMES.w);
            await page.getByRole("button", { name: /^後手で参加/ }).click();
            const leave = page.getByRole("button", { name: "席を離れる" });
            const parts = {
                招待リンク: page.locator("#room-invite-url"),
                コピー: page.getByRole("button", { name: "コピー" }),
                相手の名前: page.getByText(LONG_NAMES.b, { exact: true }),
                席を離れる: leave,
                開始局面: startPosition(page),
            };
            const status = page.getByText("再接続中...").filter({ visible: true });
            await expect(leave).toBeEnabled();
            await expectStill(parts, async () => {
                await lobby.cut();
                await expect(status).toBeVisible();
                await expect(leave).toBeDisabled();
                await expect(startPosition(page)).toBeDisabled();
            });
            await expectReachable(parts);
            await expectNoPageScroll(page);
            await expectTextFits(page, status);
            await expectStill(parts, async () => {
                lobby.allowReconnect();
                await expect(leave).toBeEnabled({ timeout: 20_000 });
                await expect(startPosition(page)).toBeEnabled();
            });
        });

        test(`開始局面を選び直しても部品は動かず、サーバーが受理しなければ元へ戻す ${size}`, async ({
            page,
            baseURL,
        }) => {
            const lobby = await openLobby(page, baseURL, {});
            await page.locator("#join-name").fill(LONG_NAMES.b);
            await page.getByRole("button", { name: /^先手で参加/ }).click();
            const parts = {
                招待リンク: page.locator("#room-invite-url"),
                席を離れる: page.getByRole("button", { name: "席を離れる" }),
                開始局面: startPosition(page),
            };
            await expect(startPosition(page)).toBeEnabled();
            await expectStill(parts, async () => {
                await startPosition(page).click();
                await page.getByRole("option", { name: "角落ち", exact: true }).click();
                await expect(startPosition(page)).toHaveText("角落ち");
                await expect(page.getByText(/^今の開始局面/)).toHaveCount(0);
            });
            lobby.ignoreSettings();
            const failed = page.getByText(/^変更できませんでした/);
            await expectStill(parts, async () => {
                await startPosition(page).click();
                await page.getByRole("option", { name: "飛車落ち", exact: true }).click();
                await expect(failed).toBeVisible();
                await expect(startPosition(page)).toHaveText("角落ち");
            });
            await expectReachable({ わけ: failed });
            await expectNoPageScroll(page);
        });
    });
}

for (const size of FORM_LOCALE_SIZES) {
    test.describe(`参加までの画面の言語 ${size}`, () => {
        test.use({ viewport: GAME_SIZES[size] });

        test(`どの言語でも、送らずに作れて参加でき、文があふれない ${size}`, async ({
            page,
            baseURL,
        }) => {
            test.setTimeout(120_000);
            for (const locale of LOCALES) {
                await test.step(locale, async () => {
                    await openCreate(page, baseURL, locale);
                    const main = page.locator("main");
                    await expectNoPageScroll(page);
                    await expectTextFits(page, main);
                    const customClock = page.locator("main button[aria-haspopup='dialog']").first();
                    const inSheet = (await customClock.count()) > 0;
                    if (inSheet) await customClock.click();
                    const timeTypes = page.locator("label:has([name='time-type'])");
                    await expect(timeTypes.last()).toBeVisible();
                    // 開く動きの途中の場所を比べない
                    if (inSheet) await page.waitForTimeout(400);
                    // 選んだ項目の太字は幅を変えるので、隣の項目が押し出されないこと
                    await expectStill({ 無制限: timeTypes.last() }, async () => {
                        await timeTypes.nth(1).locator("input").check();
                    });
                    if (inSheet) await page.keyboard.press("Escape");
                    await chooseSfen(page);
                    await expectNoPageScroll(page);
                    await expectReachable({ 作る: createButton(page) });

                    await openLobby(page, baseURL, { players: { b: LONG_NAMES.b }, locale });
                    await expectNoPageScroll(page);
                    await expectReachable({ 観戦: joinButtons(page).last() });
                    await page.locator("#join-name").fill(LONG_NAMES.w);
                    await joinButtons(page).filter({ visible: true }).nth(-2).click();
                    await expect(page.locator("#room-invite-url")).toBeVisible();
                    await expectNoPageScroll(page);
                    await chooseSfen(page);
                    await expectNoPageScroll(page);
                });
            }
        });
    });
}

test.describe("観戦の操作の行", () => {
    test.use({ viewport: SIZES.android });

    test("どの言語でも、観戦をやめるボタンの文字が 1 行に入る android", async ({
        page,
        baseURL,
    }) => {
        for (const locale of LOCALES) {
            await test.step(locale, async () => {
                await openGame(page, baseURL, {
                    seat: "s",
                    ply: 4,
                    settings: FULL_SETTINGS,
                    locale,
                });
                await expectTextFits(page, actions(page));
                const lines = await actions(page)
                    .locator("button")
                    .evaluateAll((buttons) =>
                        buttons.map((button) => {
                            const range = document.createRange();
                            range.selectNodeContents(button);
                            return new Set(
                                [...range.getClientRects()].map(({ bottom }) => Math.round(bottom)),
                            ).size;
                        }),
                    );
                expect.soft(Math.max(...lines), "ボタンの文字の行数").toBe(1);
            });
        }
    });
});

for (const [size, viewport] of Object.entries(FORM_SIZES)) {
    test.describe(`オンライン対局の入口 ${size}`, () => {
        test.use({ viewport });

        test(`送らずに、作る入口と招待リンクの欄を使える ${size}`, async ({ page, baseURL }) => {
            if (!baseURL) throw new Error("baseURL がありません");
            await routeApi(page, baseURL);
            await page.goto("/online");
            const input = page.locator("#join-room-id");
            await expect(input).toBeVisible({ timeout: 30_000 });
            await expectNoPageScroll(page);
            const parts = {
                作る: page.locator("[data-usage-action='online.create_open']"),
                欄: input,
                参加: page.locator("[data-usage-action='online.join_by_id']"),
            };
            await expectReachable(parts);
            await expectStill(parts, async () => {
                await input.fill("https://example.com/unknown");
                await expect(input).toHaveAttribute("aria-invalid", "true");
            });
        });
    });
}
