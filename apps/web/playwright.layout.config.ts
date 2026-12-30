// 文の長さで画面が崩れていないかを、全言語 × 4 つの幅で確かめる (はみ出し・文字の切れ)。
//
// 実行方法:
//   1. ブラウザのインストール: pnpm dlx playwright install chromium
//   2. pnpm --filter web test:layout
//      崩れた要素の一覧が失敗の理由に出る。画面の画像は layout-shots/<project>/ に残る (.gitignore)。
//   配備済みの環境で確かめるときは LAYOUT_BASE_URL にその URL を渡す (開発サーバーは立てない):
//      LAYOUT_BASE_URL=https://stg.example.com pnpm --filter web test:layout

// LAYOUT_LOCAL_ONLY=1 pnpm --filter web test:layout : CI と同じ条件で確かめる。配布 AI の画像も同梱版を
//   使い、開発サーバーの代わりにビルド済みの dist/ を配る (変換の待ちがなく、画面が速く出る)。先に
//      VITE_BASE_PATH=/ VITE_NNUE_MANIFEST_URL=http://localhost:5291/nnue/manifest.json pnpm build
//   でビルドしておく (LAYOUT_PORT を変えるときは、この URL のポートも合わせる)。
//   CI ではさらにネットワーク名前空間を分ける。外部の配備先とは併用しない。
import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.LAYOUT_PORT ?? 5291);
const REMOTE_BASE_URL = process.env.LAYOUT_BASE_URL;

const localOnly = process.env.LAYOUT_LOCAL_ONLY === "1";
if (localOnly && REMOTE_BASE_URL !== undefined) {
    throw new Error("LAYOUT_LOCAL_ONLY と LAYOUT_BASE_URL は併用できません");
}
const localManifest = `http://localhost:${PORT}/nnue/manifest.json`;

export default defineConfig({
    testDir: "./src",
    testMatch: "**/*.layout.ts",
    fullyParallel: true,
    // 開発サーバーの初回の変換が重なると時間切れになるので、並列を抑える
    workers: 4,
    // 混んだ CI の機械や、応答の遅い配備済みの環境では時間切れになることがあるので、1 度だけやり直す
    retries: process.env.CI || REMOTE_BASE_URL ? 1 : 0,
    reporter: [["list"]],
    timeout: 60_000,
    use: {
        ...(localOnly ? { serviceWorkers: "block" as const } : {}),
        baseURL: REMOTE_BASE_URL ?? `http://localhost:${PORT}`,
    },
    projects: [
        { name: "desktop", use: { ...devices["Desktop Chrome"] } },
        // 指で操作する端末では (pointer: coarse) で入力欄の文字が 16px になり、同じ幅でも切れ方が
        // 変わる。スマホの大きさだけを、タッチの端末として描き直して確かめる
        {
            name: "touch",
            use: { ...devices["Desktop Chrome"], hasTouch: true, isMobile: true },
            grep: / (390|375|360|sp|short|se|android|small|landscape-\d+)$/,
        },
    ],
    webServer: REMOTE_BASE_URL
        ? undefined
        : {
              command: localOnly
                  ? `node ./node_modules/vite/bin/vite.js preview --port ${PORT} --strictPort`
                  : `pnpm exec vite --port ${PORT} --strictPort`,
              port: PORT,
              reuseExistingServer: false,
              // 配布 AI の欄 (説明・スレッド数・計測の表) は長い文で崩れやすいので、リポジトリの一覧
              // (nnue/manifest.json、各言語の訳を含む) を開発サーバーから読んで描く
              env: {
                  VITE_NNUE_MANIFEST_URL: process.env.VITE_NNUE_MANIFEST_URL ?? localManifest,
              },
              timeout: 120_000,
          },
});
