/**
 * shogi-match コンポーネントで使用する定数
 */

/** デフォルト秒読み時間（ミリ秒） */
export const DEFAULT_BYOYOMI_MS = 10_000;

/** ログ履歴の最大保持件数 */
export const DEFAULT_MAX_LOGS = 80;

/** ツールチップ表示遅延（ミリ秒） */
export const TOOLTIP_DELAY_DURATION_MS = 120;

/**
 * レイアウト用Tailwindクラス（CSS変数はクラスで設定）
 *
 * 棋譜の一覧の高さ（--kifu-panel-max-h）は、ウィンドウの高さから、一覧より上にあるもの（ページの
 * ヘッダー、タブ、評価値グラフ、棋譜の操作の行）と下の余白の分（約 430px）を引く。長い棋譜でも
 * ページ全体が縦にスクロールしないようにする。
 */
export const MATCH_LAYOUT_CLASSES =
    "flex flex-col gap-2 items-center py-2 [--kifu-panel-max-h:min(60vh,max(0px,calc(100dvh-430px)))] [--kifu-panel-branch-max-h:calc(var(--kifu-panel-max-h)-40px)] [--shogi-cell-size:44px]";

/**
 * 棋譜を見る画面（再生・観戦・公開棋譜）の PC の並びの class。盤と棋譜の一覧の高さを、画面の高さから
 * 決める。`--viewer-outside-height` は、この並びの外側（上の帯など）が縦に使う高さで、置く側が変えられる。
 * 引く数は、盤の上の行（対局者・手番）と余白、一覧の上のグラフ・見出し・手送りの高さ。
 */
const VIEWER_LAYOUT_BASE =
    "flex flex-col gap-2 items-center py-2 [--viewer-rest:calc(100dvh-var(--viewer-outside-height,41px))] [--kifu-panel-branch-max-h:calc(var(--kifu-panel-max-h)-40px)]";
export const VIEWER_LAYOUT_CLASSES = `${VIEWER_LAYOUT_BASE} [--shogi-cell-size:clamp(34px,calc((var(--viewer-rest)-188px)/9),44px)] [--kifu-panel-max-h:max(80px,calc(var(--viewer-rest)-349px))]`;
/** 盤の上にスコアボードを出す観戦の並び。 */
export const VIEWER_SCOREBOARD_LAYOUT_CLASSES = `${VIEWER_LAYOUT_BASE} [--shogi-cell-size:clamp(34px,calc((var(--viewer-rest)-244px)/9),44px)] [--kifu-panel-max-h:max(80px,calc(var(--viewer-rest)-467px))]`;

/** localStorage マイグレーション用の旧キー */
export const LEGACY_STORAGE_KEYS = {
    senteNnueId: "shogi:senteNnueId",
    goteNnueId: "shogi:goteNnueId",
    analysisNnueId: "shogi:analysisNnueId",
    matchNnueId: "shogi:matchNnueId",
} as const;

/** 対局・解析のスレッド数（先後ごと、0 は自動）を残す localStorage のキー */
export const ENGINE_THREADS_STORAGE_KEY = "shogi-match-engine-threads";
