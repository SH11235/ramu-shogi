/**
 * shogi-board chunk に入れるファイル（`packages/ui/src/components/` からの相対パス）。盤（ShogiBoard）と、
 * 盤が使う駒・座標・局面変換の小さな util。トップページの詰将棋が、shogi-match chunk を読まずに使う。
 * ここのファイルが実行時に import してよいのは、この一覧のファイルと SHOGI_BOARD_ALLOWED_SHARED_MODULES、
 * SHOGI_BOARD_ALLOWED_PACKAGES だけ（shogi-board-chunk.test.ts で確かめる）。
 */
export const SHOGI_BOARD_MODULES = [
    "board-appearance.tsx",
    "promotion-choice.tsx",
    "shogi-board.tsx",
    "shogi-board-arrows.tsx",
    "paw-stamp.tsx",
    // 盤の模様の保存と Provider。アプリの root（AppProviders）が読むので、shogi-match chunk に入れない
    "shogi-match/hooks/useBoardPattern.tsx",
    // 指し手の表記。トップページの詰将棋が、答えの手順を文字で出すのに使う
    "shogi-match/hooks/useMoveNotation.ts",
    "shogi-match/moveDisplayNotation.ts",
    "../notation/moveDisplay.ts",
    "shogi-match/utils/boardUtils.ts",
    "shogi-match/utils/constants.ts",
    "shogi-match/utils/coordinateFormat.ts",
    "shogi-match/utils/positionUtils.ts",
];

/**
 * shogi-board chunk の外にあるが、import してよいファイル。vite.config.ts で shogi-match より前に
 * 小さな専用 chunk へ分けていて、react のほかに何も読まない（shogi-match chunk を引き込まない）。
 */
export const SHOGI_BOARD_ALLOWED_SHARED_MODULES = ["shogi-match/hooks/useLocalStorage.ts"];

/** `@shogi/i18n` は起動時 (main.tsx) に読み込み済みなので、盤から引いても chunk は増えない */
export const SHOGI_BOARD_ALLOWED_PACKAGES = [
    "@shogi/app-core",
    "@shogi/design-system",
    "@shogi/i18n",
    "react",
];

/**
 * 対局画面とオンライン対局の部屋などが共に使う、対局画面の部品（`packages/ui/src/components/` からの相対
 * パス）。shogi-match と同じ名前にすると、部屋が使う小さな部品が対局画面の本体の chunk に統合され、
 * 部屋を開くだけで本体（~450KB）を読み込む。
 */
export const MATCH_SHARED_MODULES = [
    "shogi-match/components/AiHintPanel.tsx",
    "shogi-match/components/MatchNnueDownloadDialog.tsx",
    "shogi-match/components/MobileBoardSection.tsx",
    "shogi-match/components/MoveNotationSelect.tsx",
    "shogi-match/components/PassRightsDisplay.tsx",
    "shogi-match/components/PCBoardContent.tsx",
    "shogi-match/components/PvPreviewDialog.tsx",
    "shogi-match/components/TabHeader.tsx",
    "shogi-match/constants.ts",
    "shogi-match/displaySettingsFields.ts",
    "shogi-match/hooks/useEnginePool.ts",
    "shogi-match/hooks/useMatchNnueDownload.ts",
    "shogi-match/hooks/useMoveExecution.ts",
    "shogi-match/hooks/useMoveShadow.ts",
    "shogi-match/hooks/useNnueManager.ts",
    "shogi-match/hooks/useNnueMigration.ts",
    "shogi-match/hooks/useNnueValidation.ts",
    "shogi-match/utils/legalMoveCache.ts",
    "shogi-match/utils/moveShadow.ts",
    "shogi-match/utils/nnueSelectionUtils.ts",
    "shogi-match/utils/pieceBox.ts",
    "shogi-match/utils/promotionLogic.ts",
    "shogi-match/utils/threadOptions.ts",
];

/**
 * 研究ノートの一覧や定跡ビューワーも使う、研究ノートの部品（`packages/ui/src/components/` からの相対パス）。
 * study-workspace と同じ名前にすると、研究ノートの本体の chunk に統合され、一覧や `/book` を開くだけで
 * 本体（~330KB）を読み込む。
 */
export const STUDY_SHARED_MODULES = [
    "study-workspace/StudyImportForm.tsx",
    "study-workspace/studyReadingProgress.ts",
    "study-workspace/studyView.ts",
];
