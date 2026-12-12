import { expect, test } from "@playwright/test";

test("ルームに接続しても応答がなければ、フォームから参加し直せる", async ({ page }) => {
    const roomId = "Test01";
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
    await page.routeWebSocket(`**/api/rooms/${roomId}/ws`, (socket) => {
        socket.onMessage((message) => {
            if (typeof message !== "string" || JSON.parse(message).t !== "join") return;
            joins += 1;
            // 最初はブラウザーに WebSocket の open だけ届き、参加の要求に応答がない。
            if (joins === 1) return;
            socket.send(
                JSON.stringify({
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
                        players: { b: null, w: { name: "対局テスト", online: true } },
                        spectators: 0,
                        passRights: null,
                        settings,
                    },
                }),
            );
        });
    });

    await page.goto(`/online/${roomId}`);
    await page.getByLabel("名前").fill("対局テスト");
    const join = page.getByRole("button", { name: "後手として参加する" });
    await join.click();
    await expect.poll(() => joins).toBe(1);
    await page.clock.fastForward(10_000);
    await expect(page.locator("#join-name-error")).toHaveText(
        "接続がタイムアウトしました。再度お試しください。",
    );
    await expect(join).toBeEnabled();
    await expect(page.getByLabel("名前")).toHaveValue("対局テスト");

    await join.click();
    await expect(page.getByText("接続しました", { exact: false })).toBeVisible();
    expect(joins).toBe(2);
});
