import type { Config } from "tailwindcss";
import plugin from "tailwindcss/plugin";
import animate from "tailwindcss-animate";

// 幕と本体を同じ高さに置くと、後から開いた portal の幕が先に開いた本体を覆う。
const modalLevel = "51";

// 画面の並びの境目。JS で並びを分ける側（packages/ui の useMediaQuery.ts）と値を揃える。
const layoutVariants = plugin(({ addVariant }) => {
    addVariant(
        "landscape-phone",
        "@media (max-height: 480px) and (orientation: landscape) and (max-width: 1023px)",
    );
    addVariant("page-fill", "@media (min-width: 768px) and (min-height: 600px)");
});

const preset = {
    content: [],
    theme: {
        container: {
            center: true,
            padding: "1.5rem",
            screens: {
                "2xl": "1400px",
            },
        },
        extend: {
            colors: {
                border: "hsl(var(--border))",
                input: "hsl(var(--input))",
                ring: "hsl(var(--ring))",
                background: "hsl(var(--background))",
                foreground: "hsl(var(--foreground))",
                primary: {
                    DEFAULT: "hsl(var(--primary))",
                    foreground: "hsl(var(--primary-foreground))",
                    disabled: {
                        DEFAULT: "hsl(var(--primary-disabled))",
                        foreground: "hsl(var(--primary-disabled-foreground))",
                        border: "hsl(var(--primary-disabled-border))",
                    },
                },
                secondary: {
                    DEFAULT: "hsl(var(--secondary))",
                    foreground: "hsl(var(--secondary-foreground))",
                },
                destructive: {
                    DEFAULT: "hsl(var(--destructive))",
                    foreground: "hsl(var(--destructive-foreground))",
                },
                muted: {
                    DEFAULT: "hsl(var(--muted))",
                    foreground: "hsl(var(--muted-foreground))",
                },
                accent: {
                    DEFAULT: "hsl(var(--accent))",
                },
                popover: {
                    DEFAULT: "hsl(var(--popover))",
                    foreground: "hsl(var(--popover-foreground))",
                },
                card: "hsl(var(--card))",
                // 和モダン配色
                wafuu: {
                    sumi: "hsl(var(--wafuu-sumi))",
                    "sumi-light": "hsl(var(--wafuu-sumi-light))",
                    shu: "hsl(var(--wafuu-shu))",
                    "shu-light": "hsl(var(--wafuu-shu-light))",
                    "shu-fg": "hsl(var(--wafuu-shu-fg))",
                    ai: "hsl(var(--wafuu-ai))",
                    "ai-light": "hsl(var(--wafuu-ai-light))",
                    "ai-fg": "hsl(var(--wafuu-ai-fg))",
                    kin: "hsl(var(--wafuu-kin))",
                    kincha: "hsl(var(--wafuu-kincha))",
                    washi: "hsl(var(--wafuu-washi))",
                    "washi-warm": "hsl(var(--wafuu-washi-warm))",
                },
                // ラム（トイプードル）の毛色
                ram: {
                    fur: "hsl(var(--ram-fur))",
                    "fur-deep": "hsl(var(--ram-fur-deep))",
                    cream: "hsl(var(--ram-cream))",
                    ink: "hsl(var(--ram-ink))",
                },
                // 接続状態・成功状態
                status: {
                    success: "hsl(var(--status-success))",
                    "success-fg": "hsl(var(--status-success-fg))",
                    "success-bg": "hsl(var(--status-success-bg))",
                    "success-border": "hsl(var(--status-success-border))",
                    warning: "hsl(var(--status-warning))",
                    "warning-bg": "hsl(var(--status-warning-bg))",
                    "warning-border": "hsl(var(--status-warning-border))",
                },
                // モーダルの後ろを暗くする幕。light は盤を見せたまま結果を出すシート用
                overlay: {
                    DEFAULT: "hsl(var(--overlay) / 0.7)",
                    light: "hsl(var(--overlay) / 0.3)",
                },
                // 研究ノートの注目局面（悪手・疑問手）
                study: {
                    "ai-1": "hsl(var(--study-ai-1))",
                    "ai-2": "hsl(var(--study-ai-2))",
                    "ai-3": "hsl(var(--study-ai-3))",
                    best: "hsl(var(--study-best))",
                    blunder: "hsl(var(--study-blunder))",
                    "blunder-bg": "hsl(var(--study-blunder-bg))",
                    "blunder-border": "hsl(var(--study-blunder-border))",
                    dubious: "hsl(var(--study-dubious))",
                    "dubious-bg": "hsl(var(--study-dubious-bg))",
                    "dubious-border": "hsl(var(--study-dubious-border))",
                },
                // 将棋盤配色
                shogi: {
                    border: "hsl(var(--shogi-border))",
                    "cell-light": "hsl(var(--shogi-cell-light))",
                    "cell-dark": "hsl(var(--shogi-cell-dark))",
                    "coord-text": "hsl(var(--shogi-coord-text))",
                    "last-move-to": "hsl(var(--shogi-last-move-to))",
                    "last-move-from": "hsl(var(--shogi-last-move-from))",
                    "selected-ring": "hsl(var(--shogi-selected-ring))",
                },
            },
            borderRadius: {
                lg: "calc(var(--radius))",
                md: "calc(var(--radius) - 2px)",
                sm: "calc(var(--radius) - 4px)",
            },
            fontFamily: {
                // 見出し・和の顔（明朝系）
                display: ["var(--font-display)", "serif"],
                // 評価値・秒読み・手数など桁を揃える数値
                mono: ["var(--font-mono)", "ui-monospace", "monospace"],
            },
            // 浮く面の影。ページの流れの中に置く面とボタンなどの部品は Tailwind の shadow-sm / shadow-md を使う。
            boxShadow: {
                // 盤の脇や上に浮かせる欄・小窓・通知（対局画面の脇の欄、動かせる小窓、接続の状態など）
                panel: "0 14px 28px rgba(0, 0, 0, 0.12)",
                // ダイアログ・シート
                modal: "0 24px 70px rgba(0, 0, 0, 0.35)",
                // ポップオーバー・メニュー・ツールチップ
                popover: "0 4px 6px -1px rgba(0, 0, 0, 0.1), 0 2px 4px -2px rgba(0, 0, 0, 0.1)",
                // ドラッグ中の駒
                drag: "0 8px 24px rgba(0, 0, 0, 0.35), 0 4px 8px rgba(0, 0, 0, 0.2)",
                // 点で知らせる印の光
                indicator: "0 0 6px hsl(var(--wafuu-kin) / 0.6)",
            },
            // 走るラムのドット絵（4 コマを横に並べた絵を、1 コマずつ送る）
            keyframes: {
                "ram-run": { to: { transform: "translateX(-100%)" } },
            },
            animation: {
                "ram-run": "ram-run 0.51s steps(6) infinite",
            },
            dropShadow: {
                // 盤と駒台の駒
                piece: "0 2px 4px rgba(0, 0, 0, 0.15)",
            },
            // 画面全体に重なる層の順番。ページ内の重なり（z-10〜40）より上に置く。
            // ポップオーバー類はダイアログや小窓の中からも開くので、それらより上にする。
            zIndex: {
                // 画面の上に出す通知（接続の状態など）。モーダルの幕と本体の下に置く
                notice: "50",
                overlay: modalLevel,
                modal: modalLevel,
                window: "60",
                popover: "70",
                blocking: "90",
                drag: "100",
            },
        },
    },
    plugins: [animate, layoutVariants],
} satisfies Config;

export default preset;
