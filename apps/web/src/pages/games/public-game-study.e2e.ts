import { expect, test } from "@playwright/test";
import type { GameRecordDetail } from "@shogi/api-contract";

test("公開棋譜で戻した局面から、残りの手を含む研究ノートを開く", async ({ page }) => {
    const game: GameRecordDetail = {
        id: "test-game",
        publicId: "example",
        source: "online_room",
        visibility: "public",
        status: "finished",
        roomId: null,
        initialSfen: "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1",
        moves: ["7g7f", "3c3d", "2g2f", "8c8d"],
        participants: [],
        metadata: null,
        result: null,
        kifuText: null,
        createdAt: "2026-01-01T00:00:00Z",
        startedAt: null,
        finishedAt: null,
    };
    await page.route("**/api/public/games/example", (route) => route.fulfill({ json: { game } }));
    await page.goto("/public/games/example");
    const square = (id: string) => page.locator(`[data-square="${id}"]:visible`);
    await expect(square("8d")).toHaveAccessibleName(/後手の歩/);
    const back = page.getByRole("button", { name: "1手戻る", exact: true });
    await back.click();
    await back.press("Enter");
    await expect(square("2g")).toHaveAccessibleName(/先手の歩/);
    await expect(square("3d")).toHaveAccessibleName(/後手の歩/);
    await page.getByRole("button", { name: "研究ノートで開く" }).click();
    await expect(page).toHaveURL(/\/studies\/[^/]+$/);
    await expect(square("2g")).toHaveAccessibleName(/先手の歩/);
    await expect(square("3d")).toHaveAccessibleName(/後手の歩/);
    await page.getByRole("button", { name: /^(最後へ|最後の局面へ)$/ }).click();
    await expect(square("8d")).toHaveAccessibleName(/後手の歩/);
    await page.goBack();
    await expect(square("3d")).toHaveAccessibleName(/後手の歩/);
    await expect(square("2g")).toHaveAccessibleName(/先手の歩/);
    await page.goto("/");
    await page.goto("/public/games/example");
    await expect(square("8d")).toHaveAccessibleName(/後手の歩/);
});
