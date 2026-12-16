/**
 * @shogi/ui パッケージ公開 API
 *
 * 共通UIコンポーネント
 */

// ============================================================
// Hooks
// ============================================================

export { useIsMobile } from "./components/shogi-match/hooks/useMediaQuery";
export { useDevMode } from "./hooks/useDevMode";
export { useRoomConnection } from "./hooks/useRoomConnection";

// ============================================================
// Components
// ============================================================

export { ConnectionLostNotice } from "./components/connection-lost-notice";
export { EngineControlPanel } from "./components/engine-control-panel";
export { NnueLibrary } from "./components/nnue-library/NnueLibrary";
export { NnueLibraryDialog } from "./components/nnue-library/NnueLibraryDialog";
export type { NnueAccountFile, NnueAccountStore } from "./components/nnue-library/types";
export { OnlineGameView } from "./components/online-game-view";
export type {
    AnalysisMoveResult,
    OnlineAnalysis,
} from "./components/online-game-view/onlineAnalysis";
export {
    onlineStartSfenProblem,
    PositionPresetSelector,
} from "./components/PositionPresetSelector";
export type { RshogiGameBrowserSearch } from "./components/rshogi-csa-game-browser";
export { RshogiCsaGameBrowser } from "./components/rshogi-csa-game-browser";
export { RshogiCsaLiveViewer } from "./components/rshogi-csa-live-viewer";
export { formatRshogiTimeControl } from "./components/rshogi-csa-time-control";
export { RshogiCsaViewer } from "./components/rshogi-csa-viewer";
export type { PlayFromPosition } from "./components/rshogi-play-from-position";
export { ShogiMatch } from "./components/shogi-match";
export { StoredBoardPatternProvider } from "./components/shogi-match/hooks/useBoardPattern";
export type { EngineOption } from "./components/shogi-match/types";
export type { KifEnding } from "./components/shogi-match/utils/kifFormat";
export { formatEval, formatUsiMateScore } from "./components/shogi-match/utils/kifFormat";
export { StaticBoardView } from "./components/static-board-view";
// study-workspace（研究ノートの画面）
export type {
    StudyCommentDraft,
    StudyWorkspaceProps,
    StudyWorkspaceViewState,
} from "./components/study-workspace";
export { StudyWorkspace } from "./components/study-workspace";
export {
    applyOptimisticStudyOps,
    createStudyWriteProgress,
} from "./components/study-workspace/studyEditState";
export { downloadTextFile } from "./components/study-workspace/studyFile";
export type { StudyKifuSource } from "./components/study-workspace/studyImport";
export {
    findStudyEntryNodeId,
    normalizeStoredStudyOpenView,
    resolveStudyOpenView,
} from "./components/study-workspace/studyOpenView";
export type { StudyApplyOpsOptions } from "./components/study-workspace/useStudyAnalysis";

// ============================================================
// Providers
// ============================================================

export { NnueProvider } from "./providers/NnueContext";
export type { UsageEvents, UsageTracker } from "./providers/UsageContext";
