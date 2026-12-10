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
    // CI では開発サーバーの初回の変換が重なって時間切れになることがあるので、1 度だけやり直す
    retries: process.env.CI ? 1 : 0,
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
        // 配布 AI の欄 (説明・スレッド数・計測の表) は長い文で崩れやすいので、リポジトリの一覧
        // (nnue/manifest.json、各言語の訳を含む) を開発サーバーから読んで描く
        env: {
            VITE_NNUE_MANIFEST_URL:
                process.env.VITE_NNUE_MANIFEST_URL ?? `http://localhost:${PORT}/nnue/manifest.json`,
        },
        timeout: 120_000,
    },
});
