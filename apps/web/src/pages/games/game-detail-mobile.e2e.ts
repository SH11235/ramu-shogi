import { expect, test } from "@playwright/test";
import type { GameRecordDetail } from "@shogi/api-contract";

test("スマホのマイ棋譜で長い対局者名がページの横にはみ出さない", async ({ page }) => {
    const player = "ShogiStudyClubDecemberQualifier2026EastDivisionRoundThree";
    const game: GameRecordDetail = {
        id: "11111111-1111-4111-8111-111111111111",
        publicId: null,
        source: "import",
        visibility: "private",
        status: "finished",
        roomId: null,
        initialSfen: "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1",
        moves: ["7g7f"],
        participants: [
            { seat: "b", userId: null, displayNameSnapshot: player },
            { seat: "w", userId: null, displayNameSnapshot: "後手" },
        ],
        metadata: null,
        result: { winner: "b", reason: "resign" },
        kifuText: `#KIF version=2.0\n先手：${player}\n後手：後手\n1 ７六歩(77)`,
        createdAt: "2026-12-12T00:00:00Z",
        startedAt: null,
        finishedAt: null,
    };
    await page.setViewportSize({ width: 390, height: 664 });
    await page.route("**/api/games", (route) =>
        route.fulfill({ json: { games: [game], nextCursor: null } }),
    );
    await page.route(`**/api/games/${game.id}`, (route) => route.fulfill({ json: { game } }));
    await page.goto("/games");
    await page.getByRole("link", { name: new RegExp(player) }).click();
    await expect(page.getByRole("heading", { name: `${player} vs 後手` })).toBeVisible();
    await expect(page.getByText(`${player} 勝ち (投了)`, { exact: true })).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    expect(
        await page.evaluate(
            () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        ),
    ).toBeLessThanOrEqual(0);
    await expect(page.getByRole("button", { name: "研究ノートで開く" })).toBeInViewport();
});
