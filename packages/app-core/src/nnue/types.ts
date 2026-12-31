export interface LayerStacksConfig {
    bucketMode: "kingrank9" | "progresskpabs" | "progresskpabsq16";
    progressBuckets?: number;
    /** Raw little-endian f64 progress coefficients, encoded as Base64. */
    progressCoeffBase64?: string;
}

/**
 * NNUE ファイル管理の型定義
 */

/**
 * NNUE フォーマット情報
 */
export interface NnueFormat {
    embeddedRouting?: boolean;
    /** アーキテクチャ文字列（例: "HalfKA1024", "LayerStacks"） */
    architecture: string;

    /** L1 次元（例: 256, 512, 1024, 1536） */
    l1Dimension: number;

    /** L2 次元（例: 8, 32） */
    l2Dimension: number;

    /** L3 次元（例: 32, 96） */
    l3Dimension: number;

    /** 活性化関数（"CReLU" or "SCReLU"） */
    activation: string;

    /** バージョンヘッダ（16進数文字列） */
    versionHeader: string;
}

/**
 * NNUE メタデータ
 */
export interface NnueMeta {
    progressCoefficientsSha256?: string;
    layerStacks?: LayerStacksConfig;
    /**
     * アプリ内識別子（UUID v4）
     * SHA-256 とは別。ID は不変、ハッシュは内容に依存
     */
    id: string;

    /** 表示名（ユーザーが付けた名前 or ファイル名） */
    displayName: string;

    /** 元のファイル名 */
    originalFileName: string;

    /** ファイルサイズ（バイト） */
    size: number;

    /**
     * ファイル内容の SHA-256 ハッシュ
     * - 重複検出
     * - 破損検知
     * - プリセット更新判定
     */
    contentHashSha256: string;

    /** ソース種別 */
    source: "user-uploaded" | "preset" | "url";

    /** ソース URL（source が 'url' or 'preset' の場合） */
    sourceUrl?: string;

    /**
     * プリセットキー（source が 'preset' の場合）
     * manifest.json の presetKey と対応
     * 例: 'suisho5', 'custom-stable', 'custom-latest'
     */
    presetKey?: string;

    /** 登録日時（Unix timestamp） */
    createdAt: number;

    /** 最終使用日時（Unix timestamp） */
    lastUsedAt?: number;

    /** NNUE フォーマット情報（自動検出） */
    format?: NnueFormat;

    // --- 検証情報 ---

    /** エンジンでロード成功したか */
    verified: boolean;

    /** 検証成功した日時（Unix timestamp） */
    verifiedAt?: number;

    /** 検証時のエンジンバージョン（将来の互換性チェック用） */
    verifiedWithEngineVersion?: string;

    // --- ライセンス情報（プリセット配布に必要） ---

    /** ライセンス名（例: 'MIT', 'GPL-3.0', 'Proprietary'） */
    license?: string;

    /** ライセンス全文の URL */
    licenseUrl?: string;

    /** 帰属表示（必要な場合） */
    attribution?: string;

    /** リリース日（プリセットの場合） */
    releasedAt?: string;

    /** この版を載せていた配布一覧の更新日時（`PresetManifest.updatedAt`）。版の新旧を決めるのに使う */
    listedAt?: string;

    /**
     * FV_SCALE 値（NNUE 評価値のスケーリング係数）
     * - undefined: 未設定（エンジン起動時にエラーになる。設定必須）
     * - 1-100: 指定値でエンジンに渡す
     * - 一般的な値: 16（YaneuraOuデフォルト）, 24（水匠5等）
     * - NNUE ファイルの開発者が公開している値を使用すること
     */
    fvScale?: number;
}

/**
 * NNUE ダウンロード進捗
 */
export interface NnueDownloadProgress {
    /** ダウンロード対象の presetKey（プリセットの場合）または UUID */
    targetKey: string;
    /** ダウンロード済みバイト数 */
    loaded: number;
    /** 総バイト数 */
    total: number;
    /** 現在のフェーズ */
    phase: "downloading" | "saving" | "validating";
}

/**
 * プリセット設定（manifest.json の各エントリ）
 */
export interface PresetConfig {
    /** AI 選択時に表示する用途の短い案内。 */
    usageLabel?: string;
    /** AI アイコンの URL。未指定の場合はアプリの共通アイコンを使用する。 */
    iconUrl?: string;
    progressCoefficients?: { url: string; size: number; sha256: string };
    layerStacks?: LayerStacksConfig;
    /** プリセット識別キー */
    presetKey: string;
    /** 表示名 */
    displayName: string;
    /** 説明 */
    description: string;
    /**
     * 表示言語 (`en`・`zh-CN`・`zh-TW`) ごとの用途の案内と説明。無い言語・無い項目は
     * `usageLabel`・`description` (日本語) を使う。
     */
    localized?: Readonly<Record<string, { usageLabel?: string; description?: string }>>;
    /** ダウンロード URL */
    url: string;
    /** ファイルサイズ（バイト） */
    size: number;
    /** SHA-256 ハッシュ */
    sha256: string;
    /** ライセンス名 */
    license: string;
    /** ライセンス URL */
    licenseUrl?: string;
    /** リリース日 */
    releasedAt: string;
    /** 載っていた配布一覧の更新日時（一覧を読んだときに `PresetManifest.updatedAt` から写す） */
    listedAt?: string;
    /** フォーマット情報 */
    format?: Partial<NnueFormat>;
    /**
     * 推奨 FV_SCALE 値（必須）
     *
     * エンジン起動時に FV_SCALE として設定される。
     * NNUE ファイルの開発者が公開している値を使用すること。
     * 一般的な値: 16（YaneuraOu デフォルト）, 24（水匠5等）
     */
    recommendedFvScale: number;
}

/**
 * プリセット manifest
 */
export interface PresetManifest {
    /** manifest バージョン */
    version: number;
    /** 更新日時（ISO 8601） */
    updatedAt: string;
    /** プリセット一覧 */
    presets: PresetConfig[];
}

/**
 * プリセットの状態
 */
export type PresetStatus = "latest" | "update-available" | "not-downloaded";

/**
 * プリセットとその状態
 */
export interface PresetWithStatus {
    config: PresetConfig;
    status: PresetStatus;
    /** ローカルに存在する場合の NnueMeta（複数バージョンがあり得る） */
    localMetas: NnueMeta[];
}

/**
 * NNUE 選択状態
 *
 * プリセット指定とカスタムNNUE指定を区別するための型。
 * - presetKey が設定されている場合: プリセットを使用（遅延ダウンロード対応）
 * - presetKey が null で nnueId が設定されている場合: カスタムNNUEを使用
 * - 両方 null の場合: NNUEなし（駒得評価）
 */
export interface NnueSelection {
    /** プリセットキー（優先、これが設定されていればプリセット使用） */
    presetKey: string | null;
    /** カスタムNNUEのID（presetKeyがnullの場合に使用） */
    nnueId: string | null;
}

/**
 * デフォルトプリセットキー（フォールバック値）
 *
 * UI層で環境変数等により上書きされる場合がある。
 * 実際のデフォルト決定ロジックは各アプリケーション（Web/Desktop）で行う。
 */
export const DEFAULT_PRESET_KEY = "ramu";

/**
 * デフォルトのNNUE選択を生成
 * @param presetKey プリセットキー（省略時はDEFAULT_PRESET_KEY）
 */
export function createDefaultNnueSelection(presetKey: string = DEFAULT_PRESET_KEY): NnueSelection {
    return {
        presetKey,
        nnueId: null,
    };
}

/** NNUEなし（駒得評価）の選択 */
export const NONE_NNUE_SELECTION: NnueSelection = {
    presetKey: null,
    nnueId: null,
};

/**
 * 解決済み NNUE 情報
 *
 * resolveNnue の戻り値として使用。
 * NnueSelection を解決し、実際に使用する nnueId と設定値を含む。
 */
export interface ResolvedNnue {
    layerStacks?: LayerStacksConfig;
    /** NNUE の ID（IndexedDB キーまたはファイルシステム ID） */
    nnueId: string;
    /** FV_SCALE 値（必須: エンジンの自動判定に頼らず明示的に指定） */
    fvScale: number;
}
