export type { EngineOperationNotice } from "./engine/operation-error";
export { EngineOperationError } from "./engine/operation-error";
/**
 * @shogi/app-core パッケージ公開 API
 *
 * 完全に依存なし（純粋なドメインロジック）
 * - game: 局面/棋譜処理
 * - nnue: NNUE 管理
 * - engine: エンジン設定
 */

// ============================================================
// game モジュール
// ============================================================

// game/board
export type {
    BoardState,
    Hands,
    LastMove,
    PassRightsState,
    Piece,
    PieceType,
    Player,
    PositionState,
    Square,
} from "./game/board";

export {
    applyMove,
    applyMoveWithState,
    BOARD_FILES,
    BOARD_RANKS,
    boardFromMoves,
    boardToMatrix,
    canPass,
    cloneBoard,
    createEmptyHands,
    createInitialBoard,
    createInitialPositionState,
    deriveLastMove,
    getAllSquares,
    isPassMove,
    parseMove,
    replayMoves,
} from "./game/board";
// game/csa
export {
    buildBoardFromCsa,
    formatCsaMove,
    formatCsaStartPosition,
    movesToCsa,
    parseCsaMoves,
    parseCsaMovesWithState,
    parseSingleCsaMove,
} from "./game/csa";
// game/csa-error
export type { CsaMoveIssue, CsaParseIssue, CsaStartPositionIssue } from "./game/csa-error";
export { CsaParseError } from "./game/csa-error";
// game/csa-move
export type { IllegalMoveReason } from "./game/csa-move";
export {
    applyCsaMoveStrict,
    illegalMoveReason,
    isCheckmate,
    isKingInCheck,
} from "./game/csa-move";
// game/csa-position
export { buildCsaStartPosition, parseCsaStartPosition } from "./game/csa-position";
// game/csa-record
export type { CsaMoveAnnotation } from "./game/csa-record";
export {
    CSA_MATE_EVAL_THRESHOLD,
    convertCsaPvToUsi,
    formatCsaTextComment,
    parseCsaEvalComment,
    parseCsaGameRecord,
} from "./game/csa-record";
// game/kif-pv
export { parseKifPv } from "./game/kif-pv";
// game/kifu-tree
export type {
    AddMoveOptions,
    KifuEval,
    KifuNode,
    KifuTree,
    MoveSearchStats,
    PreferredPathCache,
} from "./game/kifu-tree";
export {
    addMove,
    addMoves,
    createKifuTree,
    createPreferredPathCache,
    findNodeByPlyInCurrentPath,
    findNodeByPlyInMainLine,
    getBranchInfo,
    getCurrentNode,
    getMainLineMoves,
    getMainLineTotalPly,
    getMovesToCurrent,
    getPathToNode,
    goBack,
    goForward,
    goToEnd,
    goToNode,
    goToPly,
    goToStart,
    hasBranchAtCurrent,
    isRewound,
    mergeKifuEval,
    promoteToMainLine,
    setNodeComment,
    setNodeEval,
    setNodeMultiPvEval,
    shouldReplaceKifuEval,
    switchBranch,
    truncateFromCurrent,
} from "./game/kifu-tree";
// game/legal-moves
export { isLegalMove, listLegalMoves } from "./game/legal-moves";
// game/move-notation
export { canPromoteOnMove, dropNeedsMarker, relativeMoveNotation } from "./game/move-notation";
// game/position-service
export type {
    BoardStateJson,
    PositionService,
    ReplayResult,
    ReplayResultJson,
    ReplayValidation,
    ReplayValidationJson,
} from "./game/position-service";
export {
    boardJsonToPositionState,
    positionStateToBoardJson,
    validatePositionLine,
} from "./game/position-service";
// game/position-service-registry
export {
    getPositionService,
    setPositionServiceFactory,
} from "./game/position-service-registry";
// game/position-sfen
export { positionToSfen } from "./game/position-sfen";
export { repetitionResult } from "./game/repetition";
// game/result
export type { GameResult } from "./game/result";
// game/selfplay-jsonl
export type { SelfplayJsonlLog } from "./game/selfplay-jsonl";
export {
    looksLikeSelfplayJsonl,
    parseSelfplayJsonl,
    SelfplayJsonlParseError,
} from "./game/selfplay-jsonl";
export { formatWesternMove, numericSquare } from "./game/western-move";

// ============================================================
// nnue モジュール
// ============================================================

// nnue/constants
export {
    NNUE_DB_NAME,
    NNUE_DB_VERSION,
    NNUE_HEADER_SIZE,
    NNUE_MAX_SIZE_BYTES,
    NNUE_PROGRESS_THROTTLE_MS,
} from "./nnue/constants";
// nnue/errors
export { NnueError } from "./nnue/errors";

export { inspectNnueHeader } from "./nnue/header";
// nnue/in-use
export { createNnueHold, deleteUnusedNnue } from "./nnue/in-use";
// nnue/speed
export type {
    NnueSpeedData,
    NnueSpeedKey,
    NnueSpeedRecord,
    NnueSpeedRow,
} from "./nnue/speed";
export {
    addObservedNnueSpeed,
    EMPTY_NNUE_SPEED_DATA,
    formatNodesPerSecond,
    NNUE_SPEED_MIN_SEARCH_MS,
    NNUE_SPEED_OBSERVED_LIMIT,
    nnueSpeedRows,
    parseNnueSpeedData,
    setNnueSpeedBenchmark,
} from "./nnue/speed";
// nnue/storage
export type {
    NnueStorage,
    NnueStorageCapabilities,
} from "./nnue/storage";
// nnue/types
export type {
    LayerStacksConfig,
    NnueDownloadProgress,
    NnueFormat,
    NnueMeta,
    NnueSelection,
    PresetConfig,
    PresetManifest,
    PresetStatus,
    PresetWithStatus,
    ResolvedNnue,
} from "./nnue/types";
export {
    createDefaultNnueSelection,
    DEFAULT_PRESET_KEY,
    NONE_NNUE_SELECTION,
} from "./nnue/types";
// nnue/usability
export {
    comparePresetVersions,
    findNnueMetaProblem,
    latestPresetMeta,
    NnueMetaProblem,
    requiresLayerStacks,
} from "./nnue/usability";
// nnue/utils
export { formatFileSize, generateNnueId } from "./nnue/utils";

// ============================================================
// book モジュール
// ============================================================

export { positionToBookKey } from "./book/book";
export type { BookTree, BookTreeNode } from "./book/tree";
export { bookKeyFromPositionText } from "./book/tree";
export { applyUsiMoveStrict } from "./book/usi-move";
export { BookSliceError, parseBookSlice } from "./study/book-slice";

// ============================================================
// engine モジュール
// ============================================================

// engine/parallelism
export {
    detectParallelism,
    resolveWorkerCount,
} from "./engine/parallelism";

export {
    encodeProgressCoefficients,
    LayerStacksError,
    PROGRESS_COEFFICIENTS_SIZE,
    validateLayerStacks,
} from "./nnue/layer-stacks";

// ============================================================
// study モジュール（研究ノート）
// ============================================================

// study/analysis
export type {
    StudyAnalysisCollector,
    StudyAnalysisCompletion,
    StudyAnalysisInfo,
    StudyLayerRef,
    StudyLayerSpecInput,
} from "./study/analysis";
export {
    buildStudyLayerDisplay,
    buildStudyLayerRefFromNnue,
    buildStudyLayerSpec,
    createStudyAnalysisCollector,
    createStudyLayerRef,
    STUDY_ALTERNATIVE_PV_LENGTH,
} from "./study/analysis";
export type { BookScore, StudyBookReading, StudyBookRecords } from "./study/book-export";
export { createStudyBookExport, studyBookScore } from "./study/book-export";
// study/copy
export type {
    StudyCopyOptions,
    StudyCopyRange,
    StudyCopySelection,
    StudyCopySummary,
} from "./study/copy";
export { copyStudyDocument, StudyCopyError, summarizeStudyCopy } from "./study/copy";
// study/doc-diff
export { diffStudyDocuments } from "./study/doc-diff";
// study/errors
export type { StudyErrorIssue, StudyIssueCarrier, StudyStorageOperation } from "./study/errors";
export {
    createStudyIssueError,
    STUDY_API_RATE_LIMITED,
    studyErrorIssue,
} from "./study/errors";
// study/highlights
export type { StudyHighlight, StudyHighlightKind } from "./study/highlights";
export {
    computeStudyHighlights,
    judgeStudyDrop,
    STUDY_WIN_RATE_MODEL,
    studyScoreToSenteWinRate,
} from "./study/highlights";
// study/ids
export {
    canonicalJSON,
    normalizeStudyStartSfen,
    studyChildNodeId,
    studyHash,
    studyLayerId,
    studyOriginKey,
    studyRootNodeId,
} from "./study/ids";
// study/import
export type { StudyImportAnnotation } from "./study/import";
export {
    clampStudyTitle,
    createStudyDocumentFromCsa,
    createStudyDocumentFromKifuTree,
    createStudyDocumentFromMoves,
    generateStudyId,
} from "./study/import";
// study/opening
export type { StudyOpening } from "./study/opening";
// study/ops
export {
    applyStudyOp,
    applyStudyOps,
    buildStudyLayerSpecV2,
    compareStudyAnalysisPriority,
    isStudyUsiMove,
    legacyStudyMode,
    mergeStudyComments,
    STUDY_DEEP_DEPTH,
    STUDY_DEEP_TIME_MS,
    StudyOpError,
    sanitizeStudyPv,
    studyAiKey,
    studyConversionDisplay,
    studyDocumentToOps,
    studyLegacyRequest,
    toStudyLayersV2,
    toStudyLayerV2,
} from "./study/ops";
// study/pass
export {
    applyMoveAllowingStudyPass,
    applyStudyMoveWithState,
    isStudyPassMove,
    STUDY_MAX_PASSES_PER_SIDE,
    STUDY_PASS_MOVE,
    studyLineFitsPassLimit,
    studyPassRightsForLine,
} from "./study/pass";
// study/preview
export {
    createStudyPreviewCache,
    type StudyPreview,
    summarizeStudyPreview,
} from "./study/preview";
// study/score
export {
    isStudyResultUnset,
    isStudyScoreUnset,
    kifuEvalToStudyScore,
    legacyEvalToStudyScore,
    STUDY_LEGACY_MATE_WITHOUT_PLY,
    studyScoreToKifuEval,
    studyScoreToLegacyEval,
} from "./study/score";
// study/selfplay-import
export type {
    SelfplayClock,
    SelfplayEndReason,
    SelfplayOptionsDiff,
    SelfplaySearchSetting,
    SelfplayTimeControl,
} from "./study/selfplay-import";
export {
    createStudyDocumentFromSelfplayGame,
    parseSelfplayEvent,
    parseSelfplayOptionsDiff,
    parseSelfplaySearchSettings,
    parseSelfplayTimeControl,
    SELFPLAY_END_REASON_LABELS,
    selfplayTerminationReason,
} from "./study/selfplay-import";
// study/sfen
export { parseStudySfen } from "./study/sfen";
// study/sha256
export { sha256Hex, utf8Encode } from "./study/sha256";
// study/tree-convert
export type { StudyNodeIdIndex } from "./study/tree-convert";
export {
    buildStudyNodeIdIndex,
    diffKifuTreeToStudyOps,
    kifuTreeToStudyTree,
    studyDocumentToKifuTree,
    studyResultToKifuEvals,
} from "./study/tree-convert";
// study/types
export type {
    StudyAnalysisRequest,
    StudyAnalysisResult,
    StudyCandidate,
    StudyDocument,
    StudyEngineKind,
    StudyExecution,
    StudyLayer,
    StudyLayerDisplay,
    StudyLayerSpec,
    StudyLayerSpecV1,
    StudyLayerSpecV2,
    StudyLayerStacksSpec,
    StudyLimitName,
    StudyMeta,
    StudyNode,
    StudyOp,
    StudyOrigin,
    StudyOriginKind,
    StudyPlayer,
    StudyRules,
    StudyScore,
    StudySource,
    StudyTree,
} from "./study/types";
export { STANDARD_STUDY_RULES, STUDY_HIRATE_SFEN, STUDY_LIMITS } from "./study/types";
// study/validation
export {
    applyStudyOpsStrict,
    assertStudyAnalysisResult,
    assertStudyLayerDisplay,
    assertStudyLayerSpec,
    assertStudySource,
    isBoundedStudyJson,
    isStudyStartSfen,
    isStudyUuid,
    StudyLimitError,
    validateStudyDocument,
} from "./study/validation";
