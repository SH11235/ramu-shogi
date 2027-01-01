/**
 * @shogi/ui パッケージ公開 API
 *
 * 共通UIコンポーネント
 */

// ============================================================
// Hooks
// ============================================================

export { useIsMobile, useViewerColumns } from "./components/shogi-match/hooks/useMediaQuery";
export { useDevMode } from "./hooks/useDevMode";
export { useRoomConnection } from "./hooks/useRoomConnection";

// ============================================================
// Components
// ============================================================

export {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "./components/alert-dialog";
export { Button } from "./components/button";
export { ChoiceGroup } from "./components/choice-group";
export { ConnectionLostNotice } from "./components/connection-lost-notice";
export {
    Dialog,
    DialogClose,
    DialogContent,
    DialogHeader,
    DialogTitle,
} from "./components/dialog";
export { EngineControlPanel } from "./components/engine-control-panel";
export { PAGE_TITLE_CLASS, SECTION_TITLE_CLASS } from "./components/heading-styles";
export { Input } from "./components/input";
export { ListFrame } from "./components/list-frame";
export {
    ListPageButton,
    ListRow,
    ListRows,
    ListRowText,
    listRowTargetClassName,
} from "./components/list-row";
export { NativeSelect } from "./components/native-select";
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
export { Progress } from "./components/progress";
export type {
    RshogiGameBrowserSearch,
    RshogiReadGameLists,
} from "./components/rshogi-csa-game-browser";
export { RshogiCsaGameBrowser } from "./components/rshogi-csa-game-browser";
export { RshogiCsaLiveViewer } from "./components/rshogi-csa-live-viewer";
export { formatRshogiTimeControl } from "./components/rshogi-csa-time-control";
export { RshogiCsaViewer } from "./components/rshogi-csa-viewer";
export type { PlayFromPosition } from "./components/rshogi-play-from-position";
export { ShogiMatch } from "./components/shogi-match";
export { StoredBoardPatternProvider } from "./components/shogi-match/hooks/useBoardPattern";
export type { EditedStart } from "./components/shogi-match/hooks/usePlayScreen";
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
export { StudyPositionEditor } from "./components/study-workspace/StudyPositionEditor";
export {
    applyOptimisticStudyOps,
    createStudyWriteProgress,
    reconcileSavedStudyDocument,
    submitStudyWrite,
} from "./components/study-workspace/studyEditState";
export { downloadBlobFile, downloadTextFile } from "./components/study-workspace/studyFile";
export type { StudyKifuSource } from "./components/study-workspace/studyImport";
export {
    findStudyEntryNodeId,
    normalizeStoredStudyOpenView,
    resolveStudyOpenView,
} from "./components/study-workspace/studyOpenView";
export type { StudyApplyOpsOptions } from "./components/study-workspace/useStudyAnalysis";
export { Switch } from "./components/switch";

// ============================================================
// Providers
// ============================================================

export { NnueProvider } from "./providers/NnueContext";
export type { UsageEvents, UsageTracker } from "./providers/UsageContext";
