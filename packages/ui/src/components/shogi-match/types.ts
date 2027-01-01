import type { EngineSearchLimit } from "@shogi/app-controller";
import type { PieceType, Player, Square } from "@shogi/app-core";
import type { SoundVoice } from "../../hooks/useShogiSound";

// Re-export types from app-controller for convenience
export type { EngineOption, EngineSearchLimit, SideSetting } from "@shogi/app-controller";

/** 対局用スレッド数（0=自動） */
export type EngineThreadSettings = { sente: number; gote: number };

/** 対局で AI が 1 手に読む量（先後別） */
export type EngineSearchLimits = Record<Player, EngineSearchLimit>;

/**
 * 成り判定の結果を表す型
 * - 'none': 成れない（成り手が存在しない）
 * - 'optional': 任意成り（基本移動と成り移動の両方が合法）
 * - 'forced': 強制成り（成り移動のみ合法）
 */
export type PromotionDecision = "none" | "optional" | "forced";

/**
 * 成り選択ダイアログの状態を表す型
 */
export type PromotionSelection = {
    from: Square;
    to: Square;
};

/**
 * マス内座標表示の形式
 * - 'none': 非表示
 * - 'sfen': SFEN形式 (例: 5e)
 * - 'japanese': 日本式 (例: ５五)
 */
export type SquareNotation = "none" | "sfen" | "japanese";

/**
 * 盤面表示設定
 */
export interface DisplaySettings {
    /** 未設定なら使用言語に合わせる。 */
    moveNotation?: import("./moveDisplayNotation").MoveNotationPreference;
    /** マス内座標表示形式 */
    squareNotation: SquareNotation;
    /** 盤外ラベル（筋・段）表示 */
    showBoardLabels: boolean;
    /** 最終手ハイライト */
    highlightLastMove: boolean;
    /** 駒を選んだときに、行き先のマスへ印を出す */
    showMoveTargets: boolean;
    /** 棋譜パネルに評価値を表示 */
    showKifuEval: boolean;
    /** 対局エンジンの探索情報を表示（旧レイアウトの、画面の下の帯） */
    showSearchInfo: boolean;
    /** 対局画面で AI の読み（考え中の深さ・局面数と、手ごとの読み）を表示 */
    showEngineReading: boolean;
    /** PC 対局の棋譜一覧に、手ごとの深さと局面数の列を追加する */
    showKifuSearch: boolean;
    /** マウスホイールで棋譜をナビゲート */
    enableWheelNavigation: boolean;
    /** 研究ノートの盤に候補手の矢印を出すか */
    showCandidateArrows: boolean;
    /** 矢印を出す候補手の数（上から） */
    candidateArrowCount: 1 | 2 | 3;
    /**
     * 研究ノートの盤で、悪手・疑問手に印を付け、指すべきだった手を矢印で示すか（解析を入れている間は、
     * 候補手の矢印に替わる）
     */
    showMoveVerdict: boolean;
    /** サウンドフィードバック */
    enableSound: boolean;
    /** CPU 戦の着手音（人どうしの対局では常に通常の駒音） */
    cpuSoundVoice: SoundVoice;
}

/** デフォルト表示設定 */
export const DEFAULT_DISPLAY_SETTINGS: DisplaySettings = {
    squareNotation: "none",
    showBoardLabels: true,
    highlightLastMove: true,
    showMoveTargets: true,
    showKifuEval: false,
    showSearchInfo: false,
    showEngineReading: true,
    showKifuSearch: false,
    enableWheelNavigation: true,
    showCandidateArrows: true,
    candidateArrowCount: 2,
    showMoveVerdict: true,
    enableSound: true,
    cpuSoundVoice: "dog",
};

/**
 * 解析設定
 */
export interface AnalysisSettings {
    /** 並列解析のワーカー数（0=自動検出） */
    parallelWorkers: number;
    /** 一括解析時の1手あたり解析時間(ms) */
    batchAnalysisTimeMs: number;
    /** 一括解析時の探索深さ */
    batchAnalysisDepth: number;
    /** 候補手数（MultiPV）、デフォルト: 1 */
    multiPv: number;
    /** 全体の解析で、1 局面の探索に使うスレッド数（同時に解析する局面ごと）。 */
    batchAnalysisThreads: number;
    /** 研究ノートの 1 局面の読み（読む・パス）で読む候補手の数。 */
    deepMultiPv: number;
    /**
     * 研究ノートで使うスレッド数（0=自動）。全体の解析・読む・詰み探索とも、合わせてこの数までに収める。
     */
    studyThreads: number;
}

/**
 * 保存してある解析の設定を、足りない項目を既定値で補って読む。研究ノートと対局画面で同じ値を見るため、
 * 両方ともこれを通す。
 */
export function normalizeAnalysisSettings(
    stored: Partial<AnalysisSettings> | null | undefined,
): AnalysisSettings {
    return {
        ...DEFAULT_ANALYSIS_SETTINGS,
        ...stored,
        // 研究ノートのスレッド数を 1 つにまとめる前は、1 局面の読みのスレッド数として持っていた。
        studyThreads: normalizeThreadSetting(
            stored?.studyThreads ??
                (stored as { deepAnalysisThreads?: unknown } | null | undefined)
                    ?.deepAnalysisThreads,
        ),
        // 候補手の数を全体の解析と分ける前の設定では、1 局面の読みは max(候補手の数, 3) 本読んでいた。
        deepMultiPv: Math.max(
            1,
            stored?.deepMultiPv ??
                Math.max(stored?.multiPv ?? 1, DEFAULT_ANALYSIS_SETTINGS.deepMultiPv),
        ),
    };
}

/** 保存してあったスレッド数を読む。数でなければ自動（0）。 */
function normalizeThreadSetting(value: unknown): number {
    return typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : 0;
}

/** デフォルト解析設定 */
export const DEFAULT_ANALYSIS_SETTINGS: AnalysisSettings = {
    parallelWorkers: 0, // 0 = 自動検出
    batchAnalysisTimeMs: 1000,
    batchAnalysisDepth: 15,
    multiPv: 1,
    batchAnalysisThreads: 1,
    deepMultiPv: 3,
    studyThreads: 0,
};

export interface AnalysisSnapshotEntryDraft {
    ply: number;
    evalCp: number | null;
    evalMate: number | null;
    depth: number | null;
    pv: string[] | null;
    multiPv: Array<{
        multipv: number;
        evalCp?: number;
        evalMate?: number;
        depth?: number;
        pv?: string[];
    }> | null;
}

export interface AnalysisSnapshotDraft {
    startSfen: string;
    lineMoves: string[];
    analysisSettings: AnalysisSettings;
    entries: AnalysisSnapshotEntryDraft[];
}

/**
 * パス権設定
 */
export interface PassRightsSettings {
    /** パス権ルールが有効かどうか */
    enabled: boolean;
    /** 先手がパスできる回数 */
    senteInitialCount: number;
    /** 後手がパスできる回数 */
    goteInitialCount: number;
}

/** デフォルトパス権設定 */
export const DEFAULT_PASS_RIGHTS_SETTINGS: PassRightsSettings = {
    enabled: false,
    senteInitialCount: 2,
    goteInitialCount: 2,
};

/**
 * ゲームモード
 * - 'editing': 盤面編集モード（駒の配置・削除）
 * - 'playing': 対局モード（手番に従って指し手を進める）
 * - 'paused': 対局一時停止モード（棋譜を保持したまま停止）
 * - 'reviewing': 検討モード（自由に分岐を作成）
 */
export type GameMode = "editing" | "playing" | "paused" | "reviewing";

/**
 * 解析状態を表す型
 * - 'none': 解析していない
 * - 'by-ply': 通常解析（plyで評価値を保存）
 * - 'by-node-id': 分岐解析（ノードIDで評価値を保存）
 * - 'error': 解析エラー
 */
export type AnalyzingState =
    | { type: "none" }
    | { type: "by-ply"; ply: number }
    | { type: "by-node-id"; nodeId: string; ply: number }
    | { type: "error"; ply: number; message: string };

/** 解析していない状態の定数 */
export const ANALYZING_STATE_NONE: AnalyzingState = { type: "none" };

/**
 * メッセージの種類
 * - 'error': エラーメッセージ（赤）
 * - 'warning': 警告メッセージ（オレンジ）
 * - 'success': 成功メッセージ（緑）
 */
type MessageType = "error" | "warning" | "success";

/**
 * 表示メッセージ
 */
export interface Message {
    text: string;
    type: MessageType;
    /** しばらくしたら消す知らせ。`illegalMove` は選んでいた駒の選択も外す。 */
    code?: "illegalMove" | "passRefused";
    /** 選んだ AI を用意できなかった知らせ。対局の設定では、内蔵の簡易 AI で始める操作を添える。 */
    aiUnavailable?: boolean;
}

/**
 * 選択中の駒・マス（対局中や検討モード用）
 * - 'square': 盤上のマスを選択
 * - 'hand': 持ち駒を選択
 */
export type Selection = { kind: "square"; square: string } | { kind: "hand"; piece: PieceType };
