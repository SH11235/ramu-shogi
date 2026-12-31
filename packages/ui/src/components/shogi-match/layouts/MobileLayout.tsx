/**
 * MobileLayout
 *
 * スマホ用レイアウト - Context から状態を取得
 *
 * Context の前提:
 * - MatchSettingsContext: 親で Provider 済み
 * - MatchStateContext: 親で Provider 済み
 * - NavigationContext: 親で Provider 済み
 */

import { cn } from "@shogi/design-system";
import { t, tRich } from "@shogi/i18n";
import type { MouseEvent, ReactElement, ReactNode } from "react";
import { useRef, useState } from "react";
import { KifuKeyboardHelpButton } from "../../KifuKeyboardHelp";
import {
    EvalChartIcon,
    FlipBoardIcon,
    HintIcon,
    ModelFolderIcon,
    SettingsGearIcon,
} from "../../line-icons";
import { MobileReviewActionButton } from "../../mobile-review-action";
import { BottomSheet, focusSheet } from "../components/BottomSheet";
import { ClockDisplay } from "../components/ClockDisplay";
import { CurrentPositionAiHintPanel } from "../components/CurrentPositionAiHintPanel";
import { PausedModeControls, PlayingModeControls } from "../components/GameModeControls";
import { KIFU_NAV_STEP_TEN } from "../components/KifuNavigationToolbar";
import { MobileAnalysisSheet } from "../components/MobileAnalysisSheet";
import { MobileBoardSection } from "../components/MobileBoardSection";
import type { KifuMove } from "../components/MobileKifuBar";
import { MobileKifuBar } from "../components/MobileKifuBar";
import { MobileNavigation } from "../components/MobileNavigation";
import { MobileSettingsActions } from "../components/MobileSettingsActions";
import { MobileSettingsSheet } from "../components/MobileSettingsSheet";
import { PassButton } from "../components/PassButton";
import { PCBoardContent } from "../components/PCBoardContent";
import { SoundToggle } from "../components/SoundToggle";
import { useMatchSettings } from "../contexts/MatchSettingsContext";
import { useMatchState } from "../contexts/MatchStateContext";
import { useNavigation } from "../contexts/NavigationContext";
import { useFitBoardWidth } from "../hooks/useFitBoardWidth";
import { useIsLandscapePhone } from "../hooks/useMediaQuery";
import { MoveList } from "../play/PlayMoveList";
import { useShogiMatchConfig } from "../ShogiMatchContext";
import { formatEval } from "../utils/kifFormat";
import type { ImportKifHandler, ImportSfenHandler } from "../utils/kifuImport";
import { remainingPassRights } from "../utils/passRightsSettings";

// 棋譜を見るだけの画面で、盤の下の行まで最初の画面に入れるために盤を絞るときのマスの下限。
const VIEWER_MIN_CELL_SIZE = 20;
// 低い画面でも、入るかぎり保つマス。罫線の 1px を除いて 26px になる。
const VIEWER_PREFERRED_CELL_SIZE = 27;

export function formatMobileCompactEval(evalCp?: number, evalMate?: number): string {
    return formatEval(evalCp, evalMate) || "-";
}

/**
 * MobileLayout 固有の Props
 *
 * Context では取得できない、MobileLayout 特有の機能用の Props
 */
interface MobileLayoutProps {
    searchInfo?: ReactNode;
    /** 候補手の注釈（盤面表示用） */
    candidateNote: string | null;

    /** 検討モードか（対局中でも棋譜がある状態でもない）。対局準備中も true になる導出値 */
    isReviewMode: boolean;

    /** Aboutダイアログを開く */
    onOpenAbout?: () => void;

    /** SFENインポート時のコールバック */
    onImportSfen?: ImportSfenHandler;

    /** KIFインポート時のコールバック */
    onImportKif?: ImportKifHandler;

    /** 局面が準備完了しているか */
    positionReady?: boolean;
}

/**
 * スマホ用レイアウト
 * 盤面はコンテナ幅に合わせ、低い画面ではページスクロールで操作欄へ到達できる。
 */
export function MobileLayout({
    searchInfo,
    candidateNote,
    isReviewMode,
    onOpenAbout,
    onImportSfen,
    onImportKif,
    positionReady = true,
}: MobileLayoutProps): ReactElement {
    // Context から状態を取得
    const matchState = useMatchState();
    const matchSettings = useMatchSettings();
    const navigation = useNavigation();
    // 棋譜を見るだけの画面（棋譜ビューア・観戦）では、対局を始める・棋譜を読み込む・
    // 局面を編集する・{t("match.playControls.resetPositionButton")}操作を出さない。
    const { viewerMode, reviewLoading, reviewEmptyNote, mobileHeaderContent, mobileReviewActions } =
        useShogiMatchConfig();

    // MatchStateContext から取得
    const {
        grid,
        position,
        flipBoard,
        onFlipBoardChange,
        lastMove,
        selection,
        moveShadow,
        promotionSelection,
        isEditMode,
        isMatchRunning,
        gameMode,
        editFromSquare,
        moves,
        displaySettings,
        onDisplaySettingsChange,
        passRightsSettings,
        clocks,
        message,
        getHandInfo,
        boardSectionRef,
        isDraggingPiece,
        handleSquareSelect,
        handlePromotionChoice,
        handleHandSelect,
        handlePiecePointerDown,
        handlePieceTogglePromote,
        handleHandPiecePointerDown,
        handleIncrementHand,
        handleDecrementHand,
        handleResetToStartpos,
        pauseAutoPlay,
        resumeAutoPlay,
        enterEditModeFromPaused,
        handleResign,
        handleUndo,
        shouldRenderPassButton,
        canMakePassMove,
        passButtonDisabledReason,
        handlePassMove,
        sides,
    } = matchState;

    // MatchSettingsContext から取得
    const {
        onSidesChange,
        analysisEngineId,
        onAnalysisEngineIdChange,
        timeSettings,
        onTimeSettingsChange,
        senteNnueSelection,
        onSenteNnueSelectionChange,
        goteNnueSelection,
        onGoteNnueSelectionChange,
        nnueList,
        presets,
        isPresetsLoading,
        internalEngineId,
        engineOptions,
        isDevMode,
        engineThreads,
        onEngineThreadsChange,
        settingsLocked,
        onOpenEngineManager,
        onOpenEngineSettings,
        onOpenNnueManager,
        onPassRightsSettingsChange,
        passRightsLocked,
    } = matchSettings;

    // NavigationContext から取得
    const {
        navigationState,
        navigationHandlers,
        kifMoves: fullKifMoves,
        displayEvalHistory,
        positionHistory,
        handleAddPvAsBranch,
        handlePreviewPv,
        handlePlySelect,
    } = navigation;

    const { currentPly, totalPly, isOnMainLine } = navigationState;
    const { goBack, goForward, goToStart, goToEnd, goBackBy, goForwardBy } = navigationHandlers;
    const goBackTen = () => goBackBy(KIFU_NAV_STEP_TEN);
    const goForwardTen = () =>
        goForwardBy(KIFU_NAV_STEP_TEN, navigation.selectedBranchNodeId ?? undefined);

    // 待った可否の計算
    const canUndo =
        moves.length > 0 &&
        !(sides.sente.role === "engine" && sides.gote.role === "engine") &&
        sides[position.turn].role === "human";

    // 評価値の取得
    const evalCp = displayEvalHistory[currentPly]?.evalCp ?? undefined;
    const evalMate = displayEvalHistory[currentPly]?.evalMate ?? undefined;

    // KifuMove 形式に変換（MobileKifuBar 用）
    const kifMoves: KifuMove[] | undefined =
        fullKifMoves && fullKifMoves.length > 0
            ? fullKifMoves.map((m) => ({ ply: m.ply, displayText: m.displayText }))
            : undefined;

    // 盤面反転のハンドラ
    const handleFlipBoard = () => {
        onFlipBoardChange(!flipBoard);
    };
    const isLandscapePhone = useIsLandscapePhone();
    // 横に倒したスマホで棋譜を見るときは、左に盤、右に棋譜と操作を置く。
    const landscapeViewer = viewerMode && isLandscapePhone;
    // 設定BottomSheetの状態
    const [isSettingsOpen, setIsSettingsOpen] = useState(false);
    // 開くボタンは画面の状態によって別の場所にあるので、押されたものを覚えておく。
    const settingsOpener = useRef<HTMLButtonElement>(null);
    const openSettings = (event: MouseEvent<HTMLButtonElement>) => {
        settingsOpener.current = event.currentTarget;
        setIsSettingsOpen(true);
    };
    const [isAiHintOpen, setIsAiHintOpen] = useState(false);

    // 「{t("match.mobileAnalysis.title")}」シートの状態。指し手を押しただけでは開かない（評価値の行のボタンから開く）。
    const [isAnalysisSheetOpen, setIsAnalysisSheetOpen] = useState(false);
    const analysisSheetTrigger = useRef<HTMLButtonElement>(null);
    const [mainElement, setMainElement] = useState<HTMLElement | null>(null);
    const [reviewControls, setReviewControls] = useState<HTMLDivElement | null>(null);
    const fitBoardMaxWidth = useFitBoardWidth({
        enabled: viewerMode && !landscapeViewer,
        board: mainElement,
        bottom: reviewControls,
        minCellSize: VIEWER_MIN_CELL_SIZE,
        preferredCellSize: VIEWER_PREFERRED_CELL_SIZE,
    });
    // いま見ている手と、その手が指された後の局面（シートの読み筋用）。
    // ply は 1 始まり、positionHistory は「その手が指された後の局面」を 0 始まりで持つ。
    const currentMove = fullKifMoves?.find((m) => m.ply === currentPly) ?? null;
    const currentMovePosition = currentPly > 0 ? (positionHistory?.[currentPly - 1] ?? null) : null;

    // 持ち駒情報を事前計算
    const topHand = getHandInfo("top");
    const bottomHand = getHandInfo("bottom");

    // 編集モード判定を事前計算（MobileBoardSectionに渡す）
    const isEditModeActive = isEditMode && !isMatchRunning;
    // 持っていない駒を出すのは、局面編集で駒台から駒を足すときだけ。
    const hideEmptyHandPieces = !isEditModeActive;
    // 検討の並び（手送りの行を出す）か。手送りの行には手送りだけを置き、設定・AI はほかの行に置く。
    const showsReviewNavigation = isReviewMode && (totalPly > 0 || viewerMode);
    // FAB表示条件: 検討モードで棋譜がある場合と編集モードではインライン表示するため非表示
    // （棋譜を見るだけの画面は 0 手の棋譜でも検討モードの並びで出すので、同じく非表示）
    const shouldShowFloatingSettings = !showsReviewNavigation && !isEditModeActive;

    // ヘッダー中央の「手数・反転・サウンド」。
    const headerControls = (
        <>
            {/* 棋譜を見るだけの画面では、手数は手送りの行の「現在/全体」だけで示す。 */}
            {!viewerMode && (
                <span className="hidden min-[360px]:inline shrink-0 whitespace-nowrap text-xs text-wafuu-sumi-light tabular-nums">
                    {moves.length === 0
                        ? t("match.mobileLayout.initialPositionLabel")
                        : t("match.mobileLayout.moveCountLabel", { count: moves.length })}
                </span>
            )}
            <button
                type="button"
                onClick={handleFlipBoard}
                aria-pressed={flipBoard}
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border text-wafuu-sumi transition-colors hover:bg-wafuu-washi-warm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    flipBoard ? "bg-wafuu-kin/20" : "bg-card"
                }`}
                title={t("match.playControls.flipBoardButton")}
                aria-label={t("match.playControls.flipBoardButton")}
            >
                <FlipBoardIcon className="h-[18px] w-[18px]" />
            </button>
            <SoundToggle />
            {/* 時計を並べる画面では、この行に余裕が無いので評価値の行に置く。 */}
            {showsReviewNavigation && viewerMode && (
                <MobileSettingsActions variant="header" onSettingsClick={openSettings} />
            )}
        </>
    );

    // 盤の下の操作（グラフ・この画面の主な操作・設定など）。横に倒したスマホでは右の列に置く。
    const reviewActionButtons = (
        <>
            <MobileReviewActionButton
                onClick={() => setIsAnalysisSheetOpen(true)}
                ref={analysisSheetTrigger}
                aria-haspopup="dialog"
                icon={<EvalChartIcon className="h-5 w-5" />}
                label={t("match.mobileAnalysis.buttonLabel")}
            />
            {/* 棋譜を見るだけの画面では、解析（ヒント）は出さない。 */}
            {!viewerMode && (
                <MobileReviewActionButton
                    onClick={() => setIsAiHintOpen(true)}
                    icon={<HintIcon className="h-5 w-5" />}
                    label={t("match.mobileLayout.hintLabel")}
                />
            )}
            {mobileReviewActions}
            {/* 指で操作する端末ではキーが使えないので出さない。 */}
            {viewerMode && (
                <KifuKeyboardHelpButton className="size-11 [@media(pointer:coarse)]:hidden" />
            )}
            {!viewerMode && onOpenNnueManager && (
                <MobileReviewActionButton
                    onClick={onOpenNnueManager}
                    aria-label={t("match.mobileSettingsActions.openModelLabel")}
                    icon={<ModelFolderIcon className="h-5 w-5" />}
                    label={t("match.mobileLayout.modelLabel")}
                />
            )}
            {!viewerMode && (
                <MobileReviewActionButton
                    onClick={openSettings}
                    aria-label={t("match.mobileSettingsActions.openMatchSettingsLabel")}
                    icon={<SettingsGearIcon className="h-5 w-5" />}
                    label={t("match.mobileSettingsActions.settingsButton")}
                />
            )}
        </>
    );
    // 棋譜の欄に、指し手の代わりに出すもの。
    const emptyRecordNote = reviewLoading
        ? t("viewer.record.loadingMessage")
        : totalPly === 0
          ? (reviewEmptyNote ?? undefined)
          : undefined;
    const reviewNavigation = (className?: string) => (
        <MobileNavigation
            currentPly={currentPly}
            totalPly={totalPly}
            onBack={goBack}
            onForward={goForward}
            onToStart={goToStart}
            onToEnd={goToEnd}
            onBackTen={goBackTen}
            onForwardTen={goForwardTen}
            canGoForward={navigationState.canGoForward}
            className={className}
            center={reviewLoading ? <span>{"\u00a0"}</span> : undefined}
        />
    );
    const sheets = (
        <>
            {/* 設定BottomSheet */}
            <BottomSheet
                open={isSettingsOpen}
                onOpenChange={setIsSettingsOpen}
                // 先頭の選択欄へ移すと、指で開いたときも選んでいるように枠が付く。
                onOpenAutoFocus={focusSheet}
                onCloseAutoFocus={(event) => {
                    event.preventDefault();
                    settingsOpener.current?.focus();
                }}
                title={t("match.mobileSettingsActions.settingsButton")}
                height={viewerMode ? "auto" : "full"}
                className="gap-0"
            >
                <MobileSettingsSheet
                    sides={sides}
                    onSidesChange={onSidesChange}
                    analysisEngineId={analysisEngineId}
                    onAnalysisEngineIdChange={onAnalysisEngineIdChange}
                    timeSettings={timeSettings}
                    onTimeSettingsChange={onTimeSettingsChange}
                    internalEngineId={internalEngineId}
                    engineOptions={engineOptions}
                    nnueList={nnueList}
                    presets={presets}
                    isPresetsLoading={isPresetsLoading}
                    senteNnueSelection={senteNnueSelection}
                    onSenteNnueSelectionChange={onSenteNnueSelectionChange}
                    goteNnueSelection={goteNnueSelection}
                    onGoteNnueSelectionChange={onGoteNnueSelectionChange}
                    settingsLocked={settingsLocked}
                    isDevMode={isDevMode}
                    engineThreads={engineThreads}
                    onEngineThreadsChange={onEngineThreadsChange}
                    onOpenEngineManager={onOpenEngineManager}
                    onOpenEngineSettings={onOpenEngineSettings}
                    passRightsSettings={passRightsSettings}
                    onPassRightsSettingsChange={onPassRightsSettingsChange}
                    passRightsLocked={passRightsLocked}
                    isMatchRunning={isMatchRunning}
                    onStartMatch={
                        viewerMode
                            ? undefined
                            : () => {
                                  resumeAutoPlay();
                                  setIsSettingsOpen(false);
                              }
                    }
                    onStopMatch={pauseAutoPlay}
                    onResetToStartpos={
                        viewerMode
                            ? undefined
                            : () => {
                                  handleResetToStartpos();
                                  setIsSettingsOpen(false);
                              }
                    }
                    displaySettings={displaySettings}
                    onDisplaySettingsChange={onDisplaySettingsChange}
                    onOpenAbout={onOpenAbout}
                    onImportSfen={viewerMode ? undefined : onImportSfen}
                    onImportKif={viewerMode ? undefined : onImportKif}
                    positionReady={positionReady}
                    viewerMode={viewerMode}
                />
            </BottomSheet>

            <BottomSheet
                open={isAiHintOpen}
                onOpenChange={setIsAiHintOpen}
                title={t("match.aiHint.heading")}
                height="auto"
            >
                <CurrentPositionAiHintPanel title={t("match.aiHint.heading")} />
            </BottomSheet>

            {/* {t("match.mobileAnalysis.title")}（検討モード用） */}
            <MobileAnalysisSheet
                open={isReviewMode && isAnalysisSheetOpen}
                onOpenChange={setIsAnalysisSheetOpen}
                onCloseAutoFocus={(event) => {
                    if (analysisSheetTrigger.current) {
                        event.preventDefault();
                        analysisSheetTrigger.current.focus();
                    }
                }}
                evalHistory={displayEvalHistory}
                currentPly={currentPly}
                totalPly={totalPly}
                move={currentMove}
                position={currentMovePosition}
                onPlySelect={handlePlySelect}
                onBack={goBack}
                onForward={goForward}
                onToStart={goToStart}
                onToEnd={goToEnd}
                onBackTen={goBackTen}
                onForwardTen={goForwardTen}
                onAddBranch={viewerMode ? undefined : handleAddPvAsBranch}
                onPreview={handlePreviewPv}
                isOnMainLine={isOnMainLine}
            />
        </>
    );

    if (landscapeViewer) {
        return (
            // 対局の画面と同じ並び。盤は画面の高さに合わせ、狭い画面では右の列に 270px を残す。
            <div className="flex min-h-[calc(100svh-53px)] w-full min-w-0 items-stretch justify-center gap-3 bg-background pt-1 pb-[max(env(safe-area-inset-bottom),8px)] pl-[max(env(safe-area-inset-left),8px)] pr-[max(env(safe-area-inset-right),8px)] text-wafuu-sumi [--shogi-cell-size:clamp(26px,min(calc((100svh-84px)/9),calc((100vw-385px)/10.6)),52px)]">
                <main ref={boardSectionRef} className="relative w-fit shrink-0 self-start">
                    <PCBoardContent
                        readOnly
                        grid={grid}
                        flipBoard={flipBoard}
                        lastMove={lastMove}
                        selection={selection}
                        promotionSelection={promotionSelection}
                        displaySettings={displaySettings}
                        isEditModeActive={false}
                        isMatchRunning={isMatchRunning}
                        hideEmptyHandPieces
                        editFromSquare={null}
                        candidateNote={candidateNote}
                        onSquareSelect={handleSquareSelect}
                        onPromotionChoice={handlePromotionChoice}
                        onHandSelect={handleHandSelect}
                        topHand={topHand}
                        bottomHand={bottomHand}
                        passRightsSettings={passRightsSettings}
                        passRights={position.passRights}
                        turn={position.turn}
                        handSize="medium"
                        handPlacement="sides"
                        handFrame="outline"
                        balanceBottomLabelSpace={false}
                    />
                </main>
                {/* 上下を盤と揃え、高さの残りは棋譜の一覧だけが受け取る。 */}
                <div className="flex min-w-0 max-w-md flex-1 flex-col gap-1">
                    {/* 対局者名に 230px を取れない幅では、操作を次の行へ送る。 */}
                    <header className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1">
                        <div className="min-w-0 flex-1 basis-[230px]">{mobileHeaderContent}</div>
                        <div className="ml-auto flex shrink-0 items-center gap-1">
                            {headerControls}
                        </div>
                    </header>
                    {message?.type === "error" && (
                        <p role="alert" className="text-sm text-destructive">
                            {message.text}
                        </p>
                    )}
                    {emptyRecordNote ? (
                        <div className="min-h-14 flex-1 basis-0 px-1 py-2 text-sm text-wafuu-sumi-light">
                            {emptyRecordNote}
                        </div>
                    ) : (
                        <MoveList
                            kifMoves={fullKifMoves ?? []}
                            currentPly={currentPly}
                            onPlySelect={handlePlySelect}
                            showEval={displayEvalHistory.some(
                                (entry) => entry.evalCp != null || entry.evalMate != null,
                            )}
                            className="min-h-14 flex-1 basis-0"
                        />
                    )}
                    <div className="flex h-11 shrink-0 items-stretch gap-1">
                        {reviewActionButtons}
                    </div>
                    {reviewNavigation(
                        "flex-nowrap [&>button]:min-w-0 [&>button]:max-w-10 [&>button]:flex-1",
                    )}
                </div>
                {sheets}
            </div>
        );
    }

    return (
        <div className="relative flex flex-col gap-1 w-full min-w-0 px-2 pb-[env(safe-area-inset-bottom)] bg-background text-wafuu-sumi">
            {/* === ヘッダー: クロック + 手数 + 反転ボタンを1行に統合 === */}
            <header className={cn("flex-shrink-0", viewerMode ? "pt-0.5" : "pt-1")}>
                {viewerMode ? (
                    // 棋譜を見るだけの画面は対局しないので、時計（∞）は出さない。
                    // 左に対局者名などを小さく出し、上に別の行を取らない（盤を最初の画面に収める）。
                    <div className="flex items-center gap-2">
                        <div className="min-w-0 flex-1">{mobileHeaderContent}</div>
                        <div className="flex shrink-0 items-center gap-1">{headerControls}</div>
                    </div>
                ) : (
                    <ClockDisplay
                        clocks={clocks}
                        timeSettings={timeSettings}
                        isRunning={isMatchRunning}
                        className="[&>div]:gap-0.5 [&>div]:px-0 [&_.font-mono]:text-xs"
                        centerContent={headerControls}
                    />
                )}
            </header>

            {/* === 盤面セクション: 固定サイズ、縮小しない === */}
            {/* 棋譜を見るだけの画面は、盤の下の行（評価値・主な操作・移動）まで最初の画面に収める。
                盤の幅の上限は、測るまでは 85svh - 222px（低い画面ではマス 27px の幅）、測った後は盤の上端と下の行の高さから
                useFitBoardWidth が決める（盤の上に案内や時計の行がある画面でも収まるように）。 */}
            <main
                ref={setMainElement}
                className={cn(
                    "flex-shrink-0 relative flex justify-center",
                    viewerMode &&
                        "mx-auto w-full max-w-[max(276px,calc(85vh-222px))] supports-[height:1svh]:max-w-[max(276px,calc(85svh-222px))]",
                )}
                style={fitBoardMaxWidth === null ? undefined : { maxWidth: fitBoardMaxWidth }}
            >
                <MobileBoardSection
                    readOnly={viewerMode}
                    grid={grid}
                    position={position}
                    flipBoard={flipBoard}
                    lastMove={lastMove}
                    selection={selection}
                    moveShadow={moveShadow}
                    promotionSelection={promotionSelection}
                    displaySettings={displaySettings}
                    isEditModeActive={isEditModeActive}
                    isMatchRunning={isMatchRunning}
                    hideEmptyHandPieces={hideEmptyHandPieces}
                    editFromSquare={editFromSquare}
                    candidateNote={candidateNote}
                    onSquareSelect={handleSquareSelect}
                    onPromotionChoice={handlePromotionChoice}
                    onHandSelect={handleHandSelect}
                    onPiecePointerDown={isEditMode ? handlePiecePointerDown : undefined}
                    onPieceTogglePromote={isEditMode ? handlePieceTogglePromote : undefined}
                    onHandPiecePointerDown={isEditMode ? handleHandPiecePointerDown : undefined}
                    onIncrementHand={handleIncrementHand}
                    onDecrementHand={handleDecrementHand}
                    topHand={topHand}
                    bottomHand={bottomHand}
                    boardSectionRef={boardSectionRef}
                    isDraggingPiece={isDraggingPiece}
                    passRightsSettings={passRightsSettings}
                    passRights={
                        viewerMode || !passRightsSettings
                            ? position.passRights
                            : remainingPassRights(position, passRightsSettings)
                    }
                    turn={position.turn}
                    minCellSize={viewerMode ? VIEWER_MIN_CELL_SIZE : undefined}
                    compactVertical={viewerMode}
                />
            </main>

            {/* === 対局・検討・編集の操作 === */}
            <footer className="flex-1 flex flex-col min-h-0 pb-[env(safe-area-inset-bottom)]">
                {gameMode === "playing" ? (
                    /* 対局モード: 1行棋譜 + パス権 + 停止・投了・待ったボタン */
                    <div className="flex flex-col gap-1 flex-shrink-0">
                        {kifMoves && kifMoves.length > 0 && (
                            <MobileKifuBar moves={kifMoves} currentPly={currentPly} />
                        )}
                        {/* メッセージ表示（高さを常に確保してレイアウトシフトを防ぐ） */}
                        <div
                            className={`text-sm text-center px-2 min-h-[1.25rem] ${
                                message
                                    ? message.type === "error"
                                        ? "text-destructive"
                                        : message.type === "warning"
                                          ? "text-status-warning"
                                          : "text-status-success"
                                    : ""
                            }`}
                        >
                            {message?.text}
                        </div>
                        <div className="flex justify-center gap-2 py-1">
                            <PlayingModeControls
                                onStop={pauseAutoPlay}
                                onResign={handleResign}
                                onUndo={handleUndo}
                                canUndo={canUndo}
                            />
                            {/* パスボタン（パス機能有効時のみ） */}
                            {shouldRenderPassButton && position.passRights && (
                                <PassButton
                                    canPass={canMakePassMove}
                                    disabledReason={passButtonDisabledReason}
                                    onPass={handlePassMove}
                                    compact
                                />
                            )}
                            <button
                                type="button"
                                onClick={() => setIsAiHintOpen(true)}
                                className="rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-muted active:scale-95 transition-all"
                            >
                                {t("match.mobileLayout.hintButton")}
                            </button>
                        </div>
                    </div>
                ) : gameMode === "paused" ? (
                    /* 一時停止モード: 1行棋譜 + 対局再開・局面編集・投了ボタン */
                    <div className="flex flex-col gap-1 flex-shrink-0">
                        {kifMoves && kifMoves.length > 0 && (
                            <MobileKifuBar
                                moves={kifMoves}
                                currentPly={currentPly}
                                onPlySelect={handlePlySelect}
                                arrowNavigation
                            />
                        )}
                        <div className="flex justify-center gap-2 py-1">
                            <PausedModeControls
                                onResume={resumeAutoPlay}
                                onEnterEditMode={enterEditModeFromPaused}
                                onResign={handleResign}
                            />
                            <button
                                type="button"
                                onClick={() => setIsAiHintOpen(true)}
                                className="rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-muted active:scale-95 transition-all"
                            >
                                {t("match.mobileLayout.hintButton")}
                            </button>
                        </div>
                    </div>
                ) : isReviewMode && totalPly === 0 && !viewerMode ? (
                    /* 対局準備モード: 開始ボタンのみ（棋譜がまだない状態） */
                    <div className="flex justify-center gap-2 py-2 flex-shrink-0">
                        <button
                            type="button"
                            onClick={resumeAutoPlay}
                            className="px-8 py-3 bg-primary text-primary-foreground rounded-lg font-medium shadow-md active:scale-95 transition-transform"
                        >
                            {t("match.matchSettings.startMatchButton")}
                        </button>
                    </div>
                ) : isReviewMode ? (
                    /* 検討モード: 評価値 + ナビゲーション + 詳細ボタン（コンパクト） */
                    <div className="flex flex-col gap-1 flex-shrink-0">
                        {/* 棋譜を見るだけの画面では、1 手目が届いたときに下の行が動かないよう、
                            0 手でも帯の高さを取っておく。 */}
                        {(kifMoves || viewerMode) && (
                            <MobileKifuBar
                                moves={kifMoves ?? []}
                                currentPly={currentPly}
                                onPlySelect={handlePlySelect}
                                arrowNavigation
                                emptyLabel={emptyRecordNote}
                                className={viewerMode ? "h-8" : undefined}
                            />
                        )}
                        {/* 評価値と操作の行、手送りの行。操作の行は手送りの行と同じ幅に揃える
                            （幅 0 から親の幅まで伸ばし、行の中身で親を広げない）。評価値の欄は幅を
                            固定し、手を送って桁が変わっても操作のボタンが動かないようにする。 */}
                        <div
                            ref={setReviewControls}
                            className={cn(
                                "mx-auto flex w-fit flex-col",
                                viewerMode ? "gap-1" : "gap-1.5",
                            )}
                        >
                            <div className="flex h-11 w-0 min-w-full items-stretch gap-1">
                                <div className="flex w-[4.5rem] shrink-0 flex-col justify-center leading-tight">
                                    {tRich("match.mobileLayout.evaluationLabel", {
                                        evaluation: formatMobileCompactEval(evalCp, evalMate),
                                        label: (chunks) => (
                                            <span
                                                key="label"
                                                className="text-xs text-wafuu-sumi-light"
                                            >
                                                {chunks}
                                            </span>
                                        ),
                                        value: (chunks) => (
                                            <span
                                                key="value"
                                                className="truncate font-mono text-sm font-medium tabular-nums"
                                            >
                                                {chunks}
                                            </span>
                                        ),
                                    })}
                                </div>
                                {reviewActionButtons}
                            </div>
                            {reviewNavigation()}
                        </div>
                    </div>
                ) : viewerMode ? null : (
                    /* 編集モード: 対局開始 + {t("match.playControls.resetPositionButton")} + 設定ボタン */
                    <div className="flex flex-col gap-1.5 flex-shrink-0">
                        <div className="flex flex-col gap-0.5 text-center text-wafuu-sumi-light">
                            <div className="text-sm">
                                {t("match.mobileLayout.editInstructions")}
                            </div>
                            <div className="text-xs opacity-80">
                                {t("match.mobileLayout.editShortcuts")}
                            </div>
                        </div>
                        <div className="flex items-center justify-center gap-2 py-2">
                            <button
                                type="button"
                                onClick={resumeAutoPlay}
                                className="px-4 py-2 bg-primary text-primary-foreground rounded-lg text-sm font-medium shadow-md active:scale-95 transition-all"
                            >
                                {t("match.matchSettings.startMatchButton")}
                            </button>
                            <button
                                type="button"
                                onClick={handleResetToStartpos}
                                className="px-4 py-2 border border-border rounded-lg text-sm font-medium hover:bg-muted active:scale-95 transition-all"
                            >
                                {t("match.playControls.resetPositionButton")}
                            </button>
                            {/* 設定・NNUE管理ボタン */}
                            <MobileSettingsActions
                                variant="navigation"
                                onSettingsClick={openSettings}
                                onNnueManagerClick={onOpenNnueManager}
                            />
                        </div>
                    </div>
                )}
                {gameMode !== "playing" && message?.type === "error" && (
                    <p role="alert" className="text-center text-sm text-destructive">
                        {message.text}
                    </p>
                )}
            </footer>

            {/* 棋譜を見るだけの画面には AI の読みが無いので、空の段を取らない。 */}
            {!viewerMode && displaySettings.showSearchInfo && (
                <div className="min-h-10 w-full">{searchInfo}</div>
            )}

            {/* 検討・編集以外の設定操作も通常フローに置き、盤や停止ボタンを覆わない。 */}
            {shouldShowFloatingSettings && (
                <div className="flex justify-end gap-2 py-4">
                    <MobileSettingsActions
                        variant="fab"
                        onSettingsClick={openSettings}
                        onNnueManagerClick={onOpenNnueManager}
                    />
                </div>
            )}

            {sheets}
        </div>
    );
}
