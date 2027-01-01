import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import babel from "@rolldown/plugin-babel";
import tailwindcss from "@tailwindcss/vite";
import react, { reactCompilerPreset } from "@vitejs/plugin-react";
import { visualizer } from "rollup-plugin-visualizer";
import { defineConfig, loadEnv } from "vite";
import { workspaceAliases } from "../../tooling/workspace-aliases.ts";
import { routePreloadPlugin } from "./route-preload.ts";
import { MATCH_SHARED_MODULES, SHOGI_BOARD_MODULES } from "./shogi-board-chunk.ts";
import { startupRecoveryPlugin } from "./startup-recovery.ts";

const rootDir = path.dirname(fileURLToPath(import.meta.url));

// ANALYZE=true でバンドル分析レポートを生成
const isAnalyze = process.env.ANALYZE === "true";

// build 時に package.json::version を読み、`import.meta.env.VITE_APP_VERSION` として
// literal 置換する。viewer API への X-Client ヘッダ (rshogi#564) でクライアント version を識別するために使う。
const pkg = JSON.parse(readFileSync(path.join(rootDir, "package.json"), "utf-8")) as {
    version: string;
};

// 内蔵エンジン（rshogi-core）の版を Cargo.lock から読み、`import.meta.env.VITE_RSHOGI_CORE_VERSION`
// として literal 置換する。研究ノートの解析レイヤー（どの AI で解析したか）の識別に使う。
// git 依存は同じ version のまま rev だけ進むことがあるので、`<version>+<rev の先頭 8 文字>` にする。
// 読めなければ空文字（利用側がアプリの版で代用する）。
function readRshogiCoreVersion(cargoLockPath: string): string {
    let lock: string;
    try {
        lock = readFileSync(cargoLockPath, "utf-8");
    } catch {
        return "";
    }
    const block = lock
        .split("[[package]]")
        .find((entry) => /^\s*name = "rshogi-core"\s*$/m.test(entry));
    const version = block?.match(/^version = "([^"]+)"/m)?.[1];
    if (!version) return "";
    const rev = block?.match(/^source = "git\+[^"#]*#([0-9a-f]{8})[0-9a-f]*"/m)?.[1];
    return rev ? `${version}+${rev}` : version;
}

const rshogiCoreVersion = readRshogiCoreVersion(
    path.join(rootDir, "../../packages/rust-core/Cargo.lock"),
);

/**
 * 小さな部品（packages/ui/src/components 直下）。ここに並べる部品は、react・radix・
 * class-variance-authority・design-system と、この一覧の部品だけを import すること。
 * 対局画面の部品（shogi-match/ 配下）などを import すると、ui-base から重い chunk を引き、
 * どの画面でも最初に読み込むようになる（ビルドは通るので気づきにくい）。
 */
const UI_PRIMITIVES = [
    "alert-dialog",
    "button",
    "card",
    "chevron-icon",
    "close-icon-button",
    "dialog",
    "heading-styles",
    "input",
    "list-date-time",
    "list-footer",
    "list-frame",
    "list-row",
    "list-scroll",
    "native-select",
    "overlay-notice",
    "popover",
    "progress",
    "select",
    "sheet",
    "spinner",
    "steady-label",
    "switch",
    "tooltip",
];

const BOARD_AND_MATCH_CHUNKS = new Set(["shogi-board", "match-shared", "shogi-match"]);

function chunkName(id: string): string | undefined {
    const normalizedId = id.split(path.sep).join("/");

    if (normalizedId.includes("/node_modules/")) {
        // react / react-dom / scheduler を専用 chunk に分離してはいけない。vendor 側の
        // react 依存 CJS interop と chunk 初期化順の循環が生じ、本番ビルドのみ
        // `Cannot set properties of undefined (setting 'Activity')` で起動不能になる。
        // (resolve.dedupe の react 指定は複数インスタンス重複を防ぐ別の保護で、
        //  この chunk 分割の制約とは独立)

        // 現状 @tanstack は react-router のみ。将来 @tanstack/query 等を足すと
        // この chunk に同梱され肥大化しうるので、その際は router 系に限定するか
        // chunk を分けること。
        if (normalizedId.includes("/node_modules/@tanstack/")) {
            return "vendor-router";
        }

        return "vendor";
    }

    // useLocalStorage は cross-tab 同期 util(react のみ依存の leaf)で、物理的には
    // shogi-match/hooks 配下にあるが app-shell の useUserSettingsSync(eager)からも
    // 使われる。shogi-match chunk に含めると eager path が重い shogi-match を丸ごと
    // 引くため、起動時に必ず読む ui-base に入れる(shogi-match ルールより前に判定する)。
    // useMediaQuery も react のみ依存の leaf で、詰将棋の画面が対局の chunk を読まずに使う。
    if (
        normalizedId.endsWith("/packages/ui/src/components/shogi-match/hooks/useLocalStorage.ts") ||
        normalizedId.endsWith("/packages/ui/src/components/shogi-match/hooks/useMediaQuery.ts")
    ) {
        return "ui-base";
    }

    // ボタン・入力欄・ダイアログなどの小さな部品。どの画面も使うが、放置すると rollup が先に参照した
    // 重い chunk（shogi-match）へ同梱する。以前は起動時に読む棋譜一覧の検索欄が
    // 入力欄を使うため、どの画面でも shogi-match（~400KB）を丸ごと読み込んでいた。
    // design-system（cn・テーマ）は ui-base の部品が使う。ui-base に入れないと rollup が app-shell に
    // 入れ、ui-base と app-shell が互いを読み込む（初期化の順によっては本番だけ落ちうる）。
    if (normalizedId.includes("/packages/design-system/src/")) {
        return "ui-base";
    }
    if (
        UI_PRIMITIVES.some((name) =>
            [".ts", ".tsx"].some((extension) =>
                normalizedId.endsWith(`/packages/ui/src/components/${name}${extension}`),
            ),
        )
    ) {
        return "ui-base";
    }

    // 盤（ShogiBoard）と、盤が使う駒・座標・局面変換の小さな util。トップページの詰将棋が
    // 使う。shogi-match/ 配下にあるものも、下の shogi-match ルールより前に分けないと、盤を出すだけで
    // shogi-match（~530KB）を丸ごと読み込む。一覧と、そのファイルが import してよいものは shogi-board-chunk.ts。
    // shogi-match/ のほかのファイルを import すると、2 つの chunk が互いを読み込む（ビルドは通り、初期化の順に
    // よっては本番だけ落ちうる）ので、shogi-board-chunk.test.ts で確かめる。
    if (
        SHOGI_BOARD_MODULES.some((file) =>
            normalizedId.endsWith(path.posix.join("/packages/ui/src/components", file)),
        )
    ) {
        return "shogi-board";
    }

    if (
        MATCH_SHARED_MODULES.some((file) =>
            normalizedId.endsWith(`/packages/ui/src/components/${file}`),
        )
    ) {
        return "match-shared";
    }

    // ShogiMatch は本体ファイル `shogi-match.tsx` と `shogi-match/` 配下(hooks/utils
    // 等)の両方から成る。trailing slash だけだと本体ファイルを取りこぼし entry 等へ
    // 落ちるため、ファイル本体も同 chunk に含める。
    if (
        normalizedId.includes("/packages/ui/src/components/shogi-match/") ||
        normalizedId.endsWith("/packages/ui/src/components/shogi-match.tsx") ||
        // 棋譜のメタデータは app-shell に先読みさせず、対局の chunk に含める。
        normalizedId.endsWith("/packages/ui/src/record/kifEnding.ts") ||
        normalizedId.endsWith("/packages/ui/src/record/kifDates.ts") ||
        normalizedId.endsWith("/packages/ui/src/record/playRecord.ts") ||
        // 盤のある画面だけが使う。放置すると、数 KB のファイルが別々にできて読み込みの回数が増える。
        normalizedId.endsWith("/packages/ui/src/components/static-board-view.tsx") ||
        normalizedId.endsWith("/packages/ui/src/components/KifuKeyboardHelp.tsx") ||
        normalizedId.endsWith("/packages/ui/src/components/mobile-game-info.tsx") ||
        normalizedId.endsWith("/packages/app-controller/src/analysis-controller.ts")
    ) {
        return "shogi-match";
    }

    // 研究ノートの画面（`/studies/$studyId` と一覧の取り込みフォームが使う）。放置すると
    // rollup が共有 chunk（app-shell）に同梱し、全ルートの初期読み込みに載ってしまう。
    if (
        normalizedId.includes("/packages/ui/src/components/study-workspace/") ||
        normalizedId.endsWith("/packages/ui/src/components/study-workspace.tsx")
    ) {
        return "study-workspace";
    }

    if (normalizedId.includes("/packages/app-core/src/")) {
        return "app-core";
    }

    if (normalizedId.includes("/packages/match-client/src/")) {
        return "match-client";
    }

    // 全画面で使う NnueProvider と保存処理は起動時の共有ファイルにまとめる。
    // Wasm 本体は盤面操作や評価関数の検査を始めるまで読み込まない。
    if (normalizedId.includes("/packages/ui/src/providers/")) {
        return "ui-base";
    }

    if (
        normalizedId.endsWith("/packages/engine-wasm/src/nnue/indexed-db.ts") ||
        normalizedId.endsWith("/apps/web/src/components/HeaderNav.tsx") ||
        normalizedId.endsWith("/apps/web/src/components/PageHeader.tsx") ||
        normalizedId.endsWith("/apps/web/src/hooks/useAuthSession.tsx")
    ) {
        return "app-shell";
    }

    return undefined;
}

// https://vite.dev/config/
export default defineConfig(({ command, mode }) => {
    const env = loadEnv(mode, rootDir, "");

    return {
        define: {
            "import.meta.env.VITE_APP_VERSION": JSON.stringify(pkg.version),
            "import.meta.env.VITE_RSHOGI_CORE_VERSION": JSON.stringify(rshogiCoreVersion),
        },
        // Cloudflare Workers 配信では "/" を使う。過去の GitHub Pages 向け fallback は維持するが、
        // 実際の値は .env.production などから loadEnv で解決する。
        base: env.VITE_BASE_PATH || (command === "build" ? "/ramu-shogi/" : "/"),
        server: {
            headers: {
                "Cross-Origin-Opener-Policy": "same-origin",
                "Cross-Origin-Embedder-Policy": "require-corp",
            },
            allowedHosts: env.VITE_ALLOWED_HOSTS?.split(",") ?? [],
            proxy: {
                "/api": {
                    target: "http://localhost:8787",
                    changeOrigin: true,
                    ws: true,
                },
            },
        },
        worker: {
            // ES モジュール形式の Worker を使用する。
            // engine-wasm 内の Worker が import 文を使用するため必須。
            // 主要ブラウザ対応状況: Chrome 80+, Edge 80+, Safari 15+, Firefox 114+
            // (Firefox が最後発で 2023年6月にサポート、現在は全主要ブラウザで利用可能)
            format: "es",
        },
        optimizeDeps: {
            // wasm-bindgen の生成コードは依存の事前バンドルを経由せずに読み込む。
            exclude: ["@shogi/engine-wasm"],
        },
        preview: {
            headers: {
                "Cross-Origin-Opener-Policy": "same-origin",
                "Cross-Origin-Embedder-Policy": "require-corp",
            },
        },
        build: {
            target: ["chrome107", "edge107", "firefox104", "safari16"],
            rolldownOptions: {
                output: {
                    strictExecutionOrder: true,
                    codeSplitting: {
                        // 起動時に使う共有モジュールから対局画面全体が先読みされるのを防ぐ。
                        includeDependenciesRecursively: false,
                        // 合計 24 KiB 未満の自動生成の共有 chunk は利用先に含め、ルート遷移時のリクエスト数を抑える。
                        experimentalInlineCommonChunks: { maxSize: 24 * 1024 },
                        groups: [
                            // 棋譜の日時の表記や棋譜の読み取りだけを使う一覧の画面に、対局画面や研究ノートの
                            // 部品一式を読み込ませない。閾値を下げるとファイル数、上げると余分な読み込みが増える。
                            {
                                debugName: "board-and-match",
                                name: chunkName,
                                test: (id) => BOARD_AND_MATCH_CHUNKS.has(chunkName(id) ?? ""),
                                entriesAware: true,
                                entriesAwareMergeThreshold: 48 * 1024,
                            },
                            {
                                debugName: "study-workspace",
                                name: chunkName,
                                test: (id) => chunkName(id) === "study-workspace",
                                entriesAware: true,
                                // 大きくすると、一覧の画面まで研究ノートの画面一式（~350KB）を読み込む。
                                entriesAwareMergeThreshold: 20 * 1024,
                            },
                            {
                                debugName: "startup",
                                // vendor や app-core のうち遅延ルートだけが使うコードを先読みしない。
                                tags: ["$initial"],
                                name: (id, context) =>
                                    context.getModuleInfo(id)?.isEntry
                                        ? null
                                        : (chunkName(id) ?? "app-shell"),
                            },
                        ],
                    },
                },
            },
        },
        plugins: [
            tailwindcss(),
            react(),
            babel({ presets: [reactCompilerPreset()] }),
            routePreloadPlugin(),
            startupRecoveryPlugin(),
            ...(isAnalyze
                ? [
                      visualizer({
                          filename: "dist/stats.html",
                          open: true,
                          gzipSize: true,
                          brotliSize: true,
                      }),
                  ]
                : []),
        ],
        resolve: {
            alias: workspaceAliases,
            dedupe: ["react", "react-dom"],
        },
    };
});
