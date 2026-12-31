/**
 * MatchSettingsContext 型定義
 *
 * 対局設定コンテキストの型を定義
 */

import type { NnueMeta, NnueSelection, PresetWithStatus } from "@shogi/app-core";
import type { ClockSettings } from "../hooks/useClockManager";
import type {
    EngineOption,
    EngineSearchLimits,
    EngineThreadSettings,
    PassRightsSettings,
    SideSetting,
} from "../types";

/**
 * 対局設定コンテキスト値
 *
 * 変更頻度: 低（対局開始前に設定、対局中はロック）
 *
 * 責務:
 * - 対局者設定（先手/後手の人間/エンジン）
 * - 時間設定（持ち時間、秒読み等）
 * - パス権設定
 * - NNUE評価関数の選択
 */
export interface MatchSettingsContextValue {
    // 対局設定
    sides: { sente: SideSetting; gote: SideSetting };
    onSidesChange: (sides: { sente: SideSetting; gote: SideSetting }) => void;
    timeSettings: ClockSettings;
    onTimeSettingsChange: (settings: ClockSettings) => void;
    passRightsSettings: PassRightsSettings;
    onPassRightsSettingsChange: (settings: PassRightsSettings) => void;
    settingsLocked: boolean;
    /** パス権の設定を変えられないか。指しかけの対局の残りの回数と食い違わないよう、一時停止中も変えさせない */
    passRightsLocked: boolean;
    /** 開発者モード */
    isDevMode: boolean;
    /** 対局用スレッド数（0=自動） */
    engineThreads: EngineThreadSettings;
    onEngineThreadsChange: (threads: EngineThreadSettings) => void;
    /** 対局で AI が 1 手に読む量（時計どおり・ノード数・深さ） */
    engineSearchLimits: EngineSearchLimits;
    onEngineSearchLimitsChange: (limits: EngineSearchLimits) => void;

    // NNUE関連
    senteNnueSelection: NnueSelection;
    onSenteNnueSelectionChange: (selection: NnueSelection) => void;
    goteNnueSelection: NnueSelection;
    onGoteNnueSelectionChange: (selection: NnueSelection) => void;

    // NNUE一覧
    nnueList: NnueMeta[];
    presets: PresetWithStatus[];
    /** 配布 AI の一覧を取得している間（取得できなかったのか、まだなのかを見分ける） */
    isPresetsLoading?: boolean;
    internalEngineId: string;

    // エンジン選択（複数エンジン対応）
    engineOptions?: EngineOption[];

    // 解析エンジン選択
    analysisEngineId?: string;
    onAnalysisEngineIdChange?: (id: string) => void;

    // エンジン管理パネル制御
    onOpenEngineManager?: () => void;

    // 起動中エンジン設定パネル制御
    onOpenEngineSettings?: (side: "sente" | "gote" | "analysis") => boolean;

    // ダイアログ制御
    onOpenNnueManager: () => void;
    onOpenDisplaySettings: () => void;
}
