// 文の長さで画面が崩れていないかを、全言語 × 4 つの幅で確かめる (はみ出し・文字の切れ)。
//
// 実行方法:
//   1. ブラウザのインストール: pnpm dlx playwright install chromium
//   2. pnpm --filter web test:layout
//      崩れた要素の一覧が失敗の理由に出る。画面の画像は layout-shots/ に残る (.gitignore)。

import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.LAYOUT_PORT ?? 5291);

export default defineConfig({
    testDir: "./src",
    testMatch: "**/*.layout.ts",
    fullyParallel: true,
    // 開発サーバーの初回の変換が重なると時間切れになるので、並列を抑える
    workers: 4,
    reporter: [["list"]],
    timeout: 60_000,
    use: {
        baseURL: `http://localhost:${PORT}`,
        ...devices["Desktop Chrome"],
    },
    webServer: {
        command: `pnpm exec vite --port ${PORT} --strictPort`,
        port: PORT,
        reuseExistingServer: false,
        timeout: 120_000,
    },
});
