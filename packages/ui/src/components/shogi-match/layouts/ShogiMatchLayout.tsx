/**
 * ShogiMatchLayout
 *
 * レイアウト・ダイアログの統括コンポーネント
 * - 共通ダイアログ（DragGhost, EngineRestartingOverlay等）
 * - Mobile/PC のProvider階層と条件分岐
 * - Aboutボタン
 */

import { t } from "@shogi/i18n";
import type { ReactElement } from "react";
import { convertPvToDisplay } from "../../../notation/moveDisplay";
import { AboutDialog } from "../../AboutDialog";
import { EngineRestartingOverlay } from "../../nnue/EngineRestartingOverlay";
import { NnueLibraryDialog } from "../../nnue-library/NnueLibraryDialog";

import { EngineLogsPanel } from "../components/EngineLogsPanel";
import { GameResultDialog } from "../components/GameResultDialog";
import { MoveDetailWindow } from "../components/MoveDetailWindow";
import { PvPreviewDialog } from "../components/PvPreviewDialog";
import { AnalysisProvider } from "../contexts/AnalysisContext";
import { DetailPanelHostProvider } from "../contexts/DetailPanelHostContext";
import { MatchSettingsProvider } from "../contexts/MatchSettingsContext";
import { MatchStateProvider } from "../contexts/MatchStateContext";
import { NavigationProvider } from "../contexts/NavigationContext";
import { DragGhost } from "../dnd/DragGhost";
import type { PieceDndController as DndController } from "../dnd/usePieceDnd";
import { useMoveDisplayNotation } from "../hooks/useMoveNotation";
import { PlayMobileLayout } from "../play/PlayMobileLayout";
import { PlayPCLayout } from "../play/PlayPCLayout";
import { useShogiMatchConfig } from "../ShogiMatchContext";
import type {
    AnalysisProps,
    BoardHandlersProps,
    BoardStateProps,
    DialogStateProps,
    MatchSettingsProps,
    MobileSpecificProps,
    NavigationProps,
    PCSpecificProps,
} from "../types/layoutProps";
import { MobileLayout } from "./MobileLayout";
import { PCLayout } from "./PCLayout";

interface ShogiMatchLayoutProps {
    // Props グループ
    matchSettings: MatchSettingsProps;
    boardState: BoardStateProps;
    dialogState: DialogStateProps;
    analysisProps: AnalysisProps;
    navigationProps: NavigationProps;
    boardHandlers: BoardHandlersProps;
    pcSpecificProps: PCSpecificProps;
    mobileSpecificProps: MobileSpecificProps;

    // デバイス
    isMobile: boolean;

    // DnD
    dndController: DndController;
    isEditMode: boolean;

    // エンジン再起動
    isEngineRestarting: boolean;

    // 対局状態
    isMatchRunning: boolean;
    isPaused: boolean;
}

/**
 * レイアウト・ダイアログの統括コンポーネント
 */
export function ShogiMatchLayout({
    // グループ化されたprops
    matchSettings,
    boardState,
    dialogState,
    analysisProps,
    navigationProps,
    boardHandlers,
    pcSpecificProps,
    mobileSpecificProps,
    // 個別props
    isMobile,
    dndController,
    isEditMode,
    isEngineRestarting,
    isMatchRunning,
    isPaused,
}: ShogiMatchLayoutProps): ReactElement {
    const { viewerMode, play, aiIconUrl } = useShogiMatchConfig();
    const moveNotation = useMoveDisplayNotation();
    // 対局専用の画面（screen="play"）。レイアウトごと差し替える（終局の表示・読み筋のウィンドウも持たない）。
    const isPlayScreen = play !== null;
    // グループ化されたpropsを展開: 対局設定
    const {
        sides,
        handleSidesChange,
        analysisEngineId,
        setAnalysisEngineId,
        timeSettings,
        setTimeSettings,
        passRightsSettings,
        handlePassRightsSettingsChange,
        settingsLocked,
        senteNnueSelection,
        handleSenteNnueSelectionChange,
        goteNnueSelection,
        handleGoteNnueSelectionChange,
        nnueList,
        presets,
        isPresetsLoading,
        internalEngineId,
        engineOptions,
        onOpenEngineManager,
        onOpenEngineSettings,
        setIsDisplaySettingsOpen,
        setIsPassRightsSettingsOpen,
    } = matchSettings;

    const analysisEngine =
        engineOptions?.find((engine) => engine.id === analysisEngineId) ?? engineOptions?.[0];
    const nativeBatchParallelism = analysisEngine?.batch?.maxParallel;

    // グループ化されたpropsを展開: 盤面状態
    const {
        position,
        clocks,
        grid,
        gameMode,
        message,
        selection,
        moveShadow,
        promotionSelection,
        lastMove,
        moves,
        editFromSquare,
        flipBoard,
        displaySettings,
        setDisplaySettings,
        onFlipBoardChange,
    } = boardState;

    // グループ化されたpropsを展開: ダイアログ状態
    const {
        gameResult,
        showResultDialog,
        setShowResultDialog,
        pvPreview,
        setPvPreview,
        isNnueManagerOpen,
        openNnueManager,
        closeNnueManager,
        nnueManagerOpenReason,
        clearNnueManagerOpenReason,
        manifestUrl,
        onRequestNnueFilePath,
        nnueAccount,
        selectedMoveDetail,
        setSelectedMoveDetailPly,
        isAboutOpen,
        setIsAboutOpen,
    } = dialogState;

    // グループ化されたpropsを展開: 解析機能
    const {
        analysisSettings,
        setAnalysisSettings,
        analysisNnueSelection,
        setAnalysisNnueSelection,
        isNnueListLoading,
        presetConfigs,
        isAnalyzing,
        analyzingState,
        batchAnalysis,
        handleAnalyzePly,
        handleAnalyzeHintPly,
        handleStartBatchAnalysis,
        handleCancelBatchAnalysis,
        handleAnalyzeNode,
        handleAnalyzeBranch,
        handleStartTreeBatchAnalysis,
    } = analysisProps;

    // グループ化されたpropsを展開: ナビゲーション・棋譜
    const {
        navigationState,
        navigationHandlers,
        kifMoves,
        evalHistory,
        displayEvalHistory,
        positionHistory,
        kifuTree,
        selectedBranchNodeId,
        setSelectedBranchNodeId,
        branchMarkers,
        analysisMarkers,
        lastAddedBranchInfo,
        setLastAddedBranchInfo,
        handleAddPvAsBranch,
        handlePreviewPv,
        kifuViewMode,
        setKifuViewMode,
        handlePlySelect,
        handleCopyKif,
        handleMoveDetailSelect,
    } = navigationProps;

    // グループ化されたpropsを展開: 盤面操作ハンドラー
    const {
        hideEmptyHandPieces,
        getHandInfo,
        handleSquareSelect,
        handlePromotionChoice,
        handleHandSelect,
        applyUsiMove,
        handleHandPiecePointerDown,
        handlePiecePointerDown,
        handlePieceTogglePromote,
        handleIncrementHand,
        handleDecrementHand,
        handleResetToStartpos,
        pauseAutoPlay,
        resumeAutoPlay,
        handleStartReview,
        handleEnterEditMode,
        enterEditModeFromPaused,
        handleResign,
        handleUndo,
        setIsImportDialogOpen,
        shouldRenderPassButton,
        canMakePassMove,
        passButtonDisabledReason,
        handlePassMove,
        shouldShowPassConfirm,
        isDraggingPiece,
        boardSectionRef,
    } = boardHandlers;

    // グループ化されたpropsを展開: PC専用
    const {
        matchLayoutClasses,
        candidateNote,
        isImportDialogOpen,
        importSfen,
        importKif,
        positionReady,
        isDevMode,
        eventLogs,
        errorLogs,
        engineErrorDetails,
        retryEngine,
        isRetrying,
        isDisplaySettingsOpen,
        onDisplaySettingsOpenChange,
        isPassRightsSettingsOpen,
        onPassRightsSettingsOpenChange,
        reviewMode,
        reviewLeftContent,
        reviewPrimaryAction,
        reviewSecondaryActions,
        reviewTopContent,
    } = pcSpecificProps;

    // グループ化されたpropsを展開: Mobile専用
    const { isReviewMode, onOpenAbout, onImportSfen, onImportKif } = mobileSpecificProps;

    const playDevTools = isDevMode && (
        <EngineLogsPanel
            eventLogs={eventLogs}
            errorLogs={errorLogs}
            engineErrorDetails={engineErrorDetails}
            onRetry={retryEngine}
            isRetrying={isRetrying}
        />
    );

    return (
        <DetailPanelHostProvider>
            {/* DnD ゴースト */}
            <DragGhost
                ref={dndController.ghostRef as React.RefObject<HTMLDivElement>}
                dndState={dndController.state}
                ownerOrientation={flipBoard ? "gote" : "sente"}
            />

            <EngineRestartingOverlay visible={isEngineRestarting} />

            {/* 勝敗表示ダイアログ（対局画面は、次の操作つきの専用の表示を自分で出す） */}
            {!isPlayScreen && (
                <GameResultDialog
                    result={gameResult}
                    open={showResultDialog}
                    onClose={() => setShowResultDialog(false)}
                />
            )}

            {/* PVプレビューダイアログ */}
            {pvPreview && (
                <PvPreviewDialog
                    onClose={() => setPvPreview(null)}
                    pv={pvPreview.pv}
                    startPosition={pvPreview.startPosition}
                    ply={pvPreview.ply}
                    evalCp={pvPreview.evalCp}
                    evalMate={pvPreview.evalMate}
                    squareNotation={displaySettings.squareNotation}
                    moveNotation={moveNotation}
                    firstMoveLabel={
                        convertPvToDisplay(
                            pvPreview.pv.slice(0, 1),
                            pvPreview.startPosition,
                            moveNotation,
                            moves[pvPreview.ply - 1],
                        )[0]?.displayText
                    }
                    showBoardLabels={displaySettings.showBoardLabels}
                    flipBoard={flipBoard}
                />
            )}

            {/* AI（評価関数）の一覧 */}
            <NnueLibraryDialog
                open={isNnueManagerOpen}
                onOpenChange={(open) => {
                    if (open) {
                        openNnueManager();
                    } else {
                        closeNnueManager();
                    }
                }}
                manifestUrl={manifestUrl}
                fallbackIconUrl={aiIconUrl}
                onRequestFilePath={onRequestNnueFilePath}
                account={nnueAccount}
                openReason={nnueManagerOpenReason ?? undefined}
                onClearOpenReason={clearNnueManagerOpenReason}
                isMatchActive={isMatchRunning || isPaused}
            />

            {/* 手の詳細ウィンドウ（ドラッグ移動可能） */}
            {selectedMoveDetail && !isPlayScreen && (
                <MoveDetailWindow
                    move={selectedMoveDetail.move}
                    position={selectedMoveDetail.position}
                    // 棋譜を見るだけの画面では、解析も変化の追加もさせない（読み筋の再生は残す）。
                    onAddBranch={viewerMode ? undefined : handleAddPvAsBranch}
                    onPreview={handlePreviewPv}
                    onAnalyze={viewerMode ? undefined : handleAnalyzePly}
                    isAnalyzing={isAnalyzing}
                    analyzingPly={
                        analyzingState.type !== "none" && analyzingState.type !== "error"
                            ? analyzingState.ply
                            : undefined
                    }
                    analysisError={
                        analyzingState.type === "error"
                            ? {
                                  ply: analyzingState.ply,
                                  message: analyzingState.message,
                              }
                            : undefined
                    }
                    analysisNnueSelection={analysisNnueSelection}
                    onAnalysisNnueSelectionChange={setAnalysisNnueSelection}
                    nnueList={nnueList}
                    isNnueListLoading={isNnueListLoading}
                    presets={presetConfigs}
                    kifuTree={kifuTree}
                    showSearchInfo={displaySettings.showSearchInfo}
                    onClose={() => setSelectedMoveDetailPly(null)}
                    isOnMainLine={navigationState.isOnMainLine}
                />
            )}

            {/* モバイル時はMobileLayout、PC時は3列レイアウト */}
            {isMobile ? (
                <MatchSettingsProvider
                    sides={sides}
                    onSidesChange={handleSidesChange}
                    analysisEngineId={analysisEngineId}
                    onAnalysisEngineIdChange={setAnalysisEngineId}
                    timeSettings={timeSettings}
                    onTimeSettingsChange={setTimeSettings}
                    passRightsSettings={passRightsSettings}
                    onPassRightsSettingsChange={handlePassRightsSettingsChange}
                    settingsLocked={settingsLocked}
                    isDevMode={matchSettings.isDevMode}
                    engineThreads={matchSettings.engineThreads}
                    onEngineThreadsChange={matchSettings.setEngineThreads}
                    engineSearchLimits={matchSettings.engineSearchLimits}
                    onEngineSearchLimitsChange={matchSettings.setEngineSearchLimits}
                    senteNnueSelection={senteNnueSelection}
                    onSenteNnueSelectionChange={handleSenteNnueSelectionChange}
                    goteNnueSelection={goteNnueSelection}
                    onGoteNnueSelectionChange={handleGoteNnueSelectionChange}
                    nnueList={nnueList}
                    presets={presets}
                    isPresetsLoading={isPresetsLoading}
                    internalEngineId={internalEngineId}
                    engineOptions={engineOptions}
                    onOpenEngineManager={onOpenEngineManager}
                    onOpenEngineSettings={onOpenEngineSettings}
                    onOpenNnueManager={openNnueManager}
                    onOpenDisplaySettings={() => setIsDisplaySettingsOpen(true)}
                    onOpenPassRightsSettings={() => setIsPassRightsSettingsOpen(true)}
                >
                    <AnalysisProvider
                        analysisSettings={analysisSettings}
                        nativeBatchParallelism={nativeBatchParallelism}
                        onAnalysisSettingsChange={setAnalysisSettings}
                        analysisNnueSelection={analysisNnueSelection}
                        onAnalysisNnueSelectionChange={setAnalysisNnueSelection}
                        nnueList={nnueList}
                        isNnueListLoading={isNnueListLoading}
                        presetConfigs={presetConfigs}
                        isAnalyzing={isAnalyzing}
                        analyzingState={analyzingState}
                        batchAnalysis={batchAnalysis}
                        handleAnalyzePly={handleAnalyzePly}
                        handleAnalyzeHintPly={handleAnalyzeHintPly}
                        handleStartBatchAnalysis={handleStartBatchAnalysis}
                        handleCancelBatchAnalysis={handleCancelBatchAnalysis}
                        handleAnalyzeNode={handleAnalyzeNode}
                        handleAnalyzeBranch={handleAnalyzeBranch}
                        handleStartTreeBatchAnalysis={handleStartTreeBatchAnalysis}
                    >
                        <MatchStateProvider
                            position={position}
                            clocks={clocks}
                            grid={grid}
                            isMatchRunning={isMatchRunning}
                            isPaused={isPaused}
                            isEditMode={isEditMode}
                            gameMode={gameMode}
                            message={message}
                            selection={selection}
                            moveShadow={moveShadow}
                            promotionSelection={promotionSelection}
                            lastMove={lastMove}
                            flipBoard={flipBoard}
                            onFlipBoardChange={onFlipBoardChange}
                            displaySettings={displaySettings}
                            onDisplaySettingsChange={setDisplaySettings}
                            passRightsSettings={passRightsSettings}
                            sides={sides}
                            moves={moves}
                            editFromSquare={editFromSquare}
                            hideEmptyHandPieces={hideEmptyHandPieces}
                            getHandInfo={getHandInfo}
                            handleSquareSelect={handleSquareSelect}
                            handlePromotionChoice={handlePromotionChoice}
                            handleHandSelect={handleHandSelect}
                            applyUsiMove={applyUsiMove}
                            handleHandPiecePointerDown={handleHandPiecePointerDown}
                            handlePiecePointerDown={handlePiecePointerDown}
                            handlePieceTogglePromote={handlePieceTogglePromote}
                            handleIncrementHand={handleIncrementHand}
                            handleDecrementHand={handleDecrementHand}
                            handleResetToStartpos={handleResetToStartpos}
                            pauseAutoPlay={pauseAutoPlay}
                            resumeAutoPlay={resumeAutoPlay}
                            handleStartReview={handleStartReview}
                            handleEnterEditMode={handleEnterEditMode}
                            enterEditModeFromPaused={enterEditModeFromPaused}
                            handleResign={handleResign}
                            handleUndo={handleUndo}
                            onOpenImport={() => setIsImportDialogOpen(true)}
                            shouldRenderPassButton={shouldRenderPassButton}
                            canMakePassMove={canMakePassMove}
                            passButtonDisabledReason={passButtonDisabledReason}
                            handlePassMove={handlePassMove}
                            shouldShowPassConfirm={shouldShowPassConfirm}
                            isDraggingPiece={isDraggingPiece}
                            boardSectionRef={boardSectionRef}
                        >
                            <NavigationProvider
                                navigationState={navigationState}
                                navigationHandlers={navigationHandlers}
                                kifMoves={kifMoves}
                                evalHistory={evalHistory}
                                displayEvalHistory={displayEvalHistory}
                                positionHistory={positionHistory}
                                kifuTree={kifuTree}
                                selectedBranchNodeId={selectedBranchNodeId}
                                onSelectedBranchChange={setSelectedBranchNodeId}
                                branchMarkers={branchMarkers}
                                analysisMarkers={analysisMarkers}
                                lastAddedBranchInfo={lastAddedBranchInfo}
                                onLastAddedBranchHandled={() => setLastAddedBranchInfo(null)}
                                handleAddPvAsBranch={handleAddPvAsBranch}
                                handlePreviewPv={handlePreviewPv}
                                kifuViewMode={kifuViewMode}
                                onViewModeChange={setKifuViewMode}
                                handlePlySelect={handlePlySelect}
                                handleCopyKif={handleCopyKif}
                                handleMoveDetailSelect={handleMoveDetailSelect}
                                isMatchRunning={isMatchRunning}
                            >
                                {isPlayScreen ? (
                                    <PlayMobileLayout
                                        onOpenAbout={() => setIsAboutOpen(true)}
                                        devTools={playDevTools}
                                    />
                                ) : (
                                    <MobileLayout
                                        searchInfo={mobileSpecificProps.searchInfo}
                                        candidateNote={candidateNote}
                                        isReviewMode={isReviewMode}
                                        onOpenAbout={onOpenAbout}
                                        onImportSfen={onImportSfen}
                                        onImportKif={onImportKif}
                                        positionReady={positionReady}
                                    />
                                )}
                            </NavigationProvider>
                        </MatchStateProvider>
                    </AnalysisProvider>
                </MatchSettingsProvider>
            ) : (
                <MatchSettingsProvider
                    sides={sides}
                    onSidesChange={handleSidesChange}
                    analysisEngineId={analysisEngineId}
                    onAnalysisEngineIdChange={setAnalysisEngineId}
                    timeSettings={timeSettings}
                    onTimeSettingsChange={setTimeSettings}
                    passRightsSettings={passRightsSettings}
                    onPassRightsSettingsChange={handlePassRightsSettingsChange}
                    settingsLocked={settingsLocked}
                    isDevMode={matchSettings.isDevMode}
                    engineThreads={matchSettings.engineThreads}
                    onEngineThreadsChange={matchSettings.setEngineThreads}
                    engineSearchLimits={matchSettings.engineSearchLimits}
                    onEngineSearchLimitsChange={matchSettings.setEngineSearchLimits}
                    senteNnueSelection={senteNnueSelection}
                    onSenteNnueSelectionChange={handleSenteNnueSelectionChange}
                    goteNnueSelection={goteNnueSelection}
                    onGoteNnueSelectionChange={handleGoteNnueSelectionChange}
                    nnueList={nnueList}
                    presets={presets}
                    isPresetsLoading={isPresetsLoading}
                    internalEngineId={internalEngineId}
                    engineOptions={engineOptions}
                    onOpenEngineManager={onOpenEngineManager}
                    onOpenEngineSettings={onOpenEngineSettings}
                    onOpenNnueManager={openNnueManager}
                    onOpenDisplaySettings={() => setIsDisplaySettingsOpen(true)}
                    onOpenPassRightsSettings={() => setIsPassRightsSettingsOpen(true)}
                >
                    <AnalysisProvider
                        analysisSettings={analysisSettings}
                        nativeBatchParallelism={nativeBatchParallelism}
                        onAnalysisSettingsChange={setAnalysisSettings}
                        analysisNnueSelection={analysisNnueSelection}
                        onAnalysisNnueSelectionChange={setAnalysisNnueSelection}
                        nnueList={nnueList}
                        isNnueListLoading={isNnueListLoading}
                        presetConfigs={presetConfigs}
                        isAnalyzing={isAnalyzing}
                        analyzingState={analyzingState}
                        batchAnalysis={batchAnalysis}
                        handleAnalyzePly={handleAnalyzePly}
                        handleAnalyzeHintPly={handleAnalyzeHintPly}
                        handleStartBatchAnalysis={handleStartBatchAnalysis}
                        handleCancelBatchAnalysis={handleCancelBatchAnalysis}
                        handleAnalyzeNode={handleAnalyzeNode}
                        handleAnalyzeBranch={handleAnalyzeBranch}
                        handleStartTreeBatchAnalysis={handleStartTreeBatchAnalysis}
                    >
                        <MatchStateProvider
                            position={position}
                            clocks={clocks}
                            grid={grid}
                            isMatchRunning={isMatchRunning}
                            isPaused={isPaused}
                            isEditMode={isEditMode}
                            gameMode={gameMode}
                            message={message}
                            selection={selection}
                            moveShadow={moveShadow}
                            promotionSelection={promotionSelection}
                            lastMove={lastMove}
                            flipBoard={flipBoard}
                            onFlipBoardChange={onFlipBoardChange}
                            displaySettings={displaySettings}
                            onDisplaySettingsChange={setDisplaySettings}
                            passRightsSettings={passRightsSettings}
                            sides={sides}
                            moves={moves}
                            editFromSquare={editFromSquare}
                            hideEmptyHandPieces={hideEmptyHandPieces}
                            getHandInfo={getHandInfo}
                            handleSquareSelect={handleSquareSelect}
                            handlePromotionChoice={handlePromotionChoice}
                            handleHandSelect={handleHandSelect}
                            applyUsiMove={applyUsiMove}
                            handleHandPiecePointerDown={handleHandPiecePointerDown}
                            handlePiecePointerDown={handlePiecePointerDown}
                            handlePieceTogglePromote={handlePieceTogglePromote}
                            handleIncrementHand={handleIncrementHand}
                            handleDecrementHand={handleDecrementHand}
                            handleResetToStartpos={handleResetToStartpos}
                            pauseAutoPlay={pauseAutoPlay}
                            resumeAutoPlay={resumeAutoPlay}
                            handleStartReview={handleStartReview}
                            handleEnterEditMode={handleEnterEditMode}
                            enterEditModeFromPaused={enterEditModeFromPaused}
                            handleResign={handleResign}
                            handleUndo={handleUndo}
                            onOpenImport={() => setIsImportDialogOpen(true)}
                            shouldRenderPassButton={shouldRenderPassButton}
                            canMakePassMove={canMakePassMove}
                            passButtonDisabledReason={passButtonDisabledReason}
                            handlePassMove={handlePassMove}
                            shouldShowPassConfirm={shouldShowPassConfirm}
                            isDraggingPiece={isDraggingPiece}
                            boardSectionRef={boardSectionRef}
                        >
                            <NavigationProvider
                                navigationState={navigationState}
                                navigationHandlers={navigationHandlers}
                                kifMoves={kifMoves}
                                evalHistory={evalHistory}
                                displayEvalHistory={displayEvalHistory}
                                positionHistory={positionHistory}
                                kifuTree={kifuTree}
                                selectedBranchNodeId={selectedBranchNodeId}
                                onSelectedBranchChange={setSelectedBranchNodeId}
                                branchMarkers={branchMarkers}
                                analysisMarkers={analysisMarkers}
                                lastAddedBranchInfo={lastAddedBranchInfo}
                                onLastAddedBranchHandled={() => setLastAddedBranchInfo(null)}
                                handleAddPvAsBranch={handleAddPvAsBranch}
                                handlePreviewPv={handlePreviewPv}
                                kifuViewMode={kifuViewMode}
                                onViewModeChange={setKifuViewMode}
                                handlePlySelect={handlePlySelect}
                                handleCopyKif={handleCopyKif}
                                handleMoveDetailSelect={handleMoveDetailSelect}
                                openDetailPly={selectedMoveDetail?.move.ply ?? null}
                                isMatchRunning={isMatchRunning}
                            >
                                {isPlayScreen ? (
                                    <PlayPCLayout
                                        matchLayoutClasses={matchLayoutClasses}
                                        onOpenAbout={() => setIsAboutOpen(true)}
                                        devTools={playDevTools}
                                    />
                                ) : (
                                    <PCLayout
                                        matchLayoutClasses={matchLayoutClasses}
                                        candidateNote={candidateNote}
                                        isImportDialogOpen={isImportDialogOpen}
                                        onImportDialogOpenChange={setIsImportDialogOpen}
                                        importSfen={importSfen}
                                        importKif={importKif}
                                        positionReady={positionReady}
                                        isDevMode={isDevMode}
                                        eventLogs={eventLogs}
                                        errorLogs={errorLogs}
                                        engineErrorDetails={engineErrorDetails}
                                        retryEngine={retryEngine}
                                        isRetrying={isRetrying}
                                        isDisplaySettingsOpen={isDisplaySettingsOpen}
                                        onDisplaySettingsOpenChange={onDisplaySettingsOpenChange}
                                        isPassRightsSettingsOpen={isPassRightsSettingsOpen}
                                        onPassRightsSettingsOpenChange={
                                            onPassRightsSettingsOpenChange
                                        }
                                        handlePassRightsSettingsChange={
                                            handlePassRightsSettingsChange
                                        }
                                        reviewMode={reviewMode}
                                        reviewLeftContent={reviewLeftContent}
                                        reviewPrimaryAction={reviewPrimaryAction}
                                        reviewSecondaryActions={reviewSecondaryActions}
                                        reviewTopContent={reviewTopContent}
                                        onOpenAbout={() => setIsAboutOpen(true)}
                                    />
                                )}
                            </NavigationProvider>
                        </MatchStateProvider>
                    </AnalysisProvider>
                </MatchSettingsProvider>
            )}

            {/* 画面右下固定のAboutリンク（PC版のみ）。/play では設定や操作に重なるので、詳細設定の中に、
                棋譜を見る画面では対局情報の下に置く */}
            {!isMobile && !isPlayScreen && !reviewMode && (
                <button
                    type="button"
                    onClick={() => setIsAboutOpen(true)}
                    className="fixed bottom-2 right-2 z-40 px-2 py-1 text-xs text-wafuu-sumi-light hover:text-wafuu-sumi hover:underline transition-colors"
                >
                    {t("match.matchLayout.aboutButton")}
                </button>
            )}

            <AboutDialog open={isAboutOpen} onOpenChange={setIsAboutOpen} />
        </DetailPanelHostProvider>
    );
}
