import { expect, type Page, test } from "@playwright/test";

async function openRoomWithDelayedReply(page: Page, roomId: string) {
    const settings = {
        startSfen: "startpos",
        timeControl: { type: "byoyomi", initialMs: 600_000, byoyomiMs: 30_000 },
        passRights: null,
        aiSupport: null,
        takeback: false,
    };
    await page.setViewportSize({ width: 390, height: 664 });
    await page.clock.install();
    await page.route("**/api/auth/session", (route) =>
        route.fulfill({ json: { authenticated: false } }),
    );
    await page.route(`**/api/rooms/${roomId}`, (route) =>
        route.fulfill({
            json: { roomId, settings, status: "waiting", players: { w: null, b: null } },
        }),
    );
    let joins = 0;
    let replyToPlayer: (() => void) | undefined;
    await page.routeWebSocket(`**/api/rooms/${roomId}/ws`, (socket) => {
        socket.onMessage((message) => {
            if (typeof message !== "string") return;
            const data = JSON.parse(message);
            if (data.t !== "join") return;
            joins += 1;
            const snapshot = {
                v: 1,
                t: "snapshot",
                payload: {
                    eventId: 0,
                    sfen: "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1",
                    moves: [],
                    turn: "b",
                    status: "waiting",
                    clock: {
                        b: { remainMs: 600_000 },
                        w: { remainMs: 600_000 },
                        running: null,
                        lastTickTs: 0,
                    },
                    players: {
                        b: null,
                        w: data.payload.seat === "w" ? { name: "対局テスト", online: true } : null,
                    },
                    spectators: data.payload.seat === "s" ? 1 : 0,
                    passRights: null,
                    settings,
                },
            };
            if (data.payload.seat === "s") {
                if (joins === 2) socket.send(JSON.stringify(snapshot));
                return;
            }
            // 席は確保されたが、サーバーからの受理通知と局面の到着が遅れる。
            replyToPlayer = () => {
                socket.send(
                    JSON.stringify({
                        v: 1,
                        t: "joined",
                        payload: { roomId, seat: "w", youAre: "player", resumeToken: "test-token" },
                    }),
                );
                socket.send(JSON.stringify(snapshot));
            };
        });
    });

    await page.goto(`/online/${roomId}`);
    await page.getByLabel("名前").fill("対局テスト");
    return {
        getJoins: () => joins,
        replyToPlayer: () => {
            if (!replyToPlayer) throw new Error("No player join received");
            replyToPlayer();
        },
    };
}

test("観戦の応答がなければ、フォームから参加し直せる", async ({ page }) => {
    const { getJoins } = await openRoomWithDelayedReply(page, "Test01");
    const join = page.getByRole("button", { name: "観戦者として参加する" });
    await join.click();
    await expect.poll(getJoins).toBe(1);
    await page.clock.fastForward(10_000);
    await expect(page.locator("#join-name-error")).toHaveText(
        "接続がタイムアウトしました。再度お試しください。",
    );
    await expect(join).toBeEnabled();
    await expect(page.getByLabel("名前")).toHaveValue("対局テスト");

    await join.click();
    await expect(page.getByText("接続しました", { exact: false })).toBeVisible();
    expect(getJoins()).toBe(2);
});

test("対局の席を確保した応答が遅れても元の接続で受け取れる", async ({ page }) => {
    const { getJoins, replyToPlayer } = await openRoomWithDelayedReply(page, "Test02");
    await page.getByRole("button", { name: "後手として参加する" }).click();
    await expect.poll(getJoins).toBe(1);
    await page.clock.fastForward(10_000);
    await expect(page.getByRole("status").filter({ hasText: "参加を確認中です" })).toBeVisible();
    await expect(page.getByRole("button", { name: "先手として参加する" })).toBeDisabled();

    replyToPlayer();
    await expect(page.getByText("接続しました", { exact: false })).toBeVisible();
    await page.clock.fastForward(30_000);
    await expect(page.getByText("接続しました", { exact: false })).toBeVisible();
    expect(getJoins()).toBe(1);
});
