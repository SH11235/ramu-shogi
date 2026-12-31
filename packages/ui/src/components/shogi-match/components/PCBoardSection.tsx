/**
 * PC版盤面セクション
 *
 * 将棋盤と持ち駒、対局コントロールを含む中央のセクション
 * 対局進行状態は MatchStateContext から取得
 */

import { t, tRich } from "@shogi/i18n";
import type { ReactElement, ReactNode } from "react";
import { FlipBoardIcon } from "../../line-icons";
import { useMatchSettings } from "../contexts/MatchSettingsContext";
import { useMatchState } from "../contexts/MatchStateContext";
import { useShogiMatchConfig } from "../ShogiMatchContext";
import { remainingPassRights } from "../utils/passRightsSettings";
import { remainingInBox } from "../utils/pieceBox";
import { matchClockSettings } from "../utils/searchLimits";
import { ClockDisplay } from "./ClockDisplay";
import { MatchControls } from "./MatchControls";
import { PCBoardContent } from "./PCBoardContent";
import { PlayerIcon } from "./PlayerIcon";
import { SoundToggle } from "./SoundToggle";

// テキストスタイル用Tailwindクラス定数
const TEXT_CLASSES = {
    mutedSecondary: "text-xs text-wafuu-sumi-light",
    moveCount: "text-center text-sm font-semibold text-wafuu-sumi my-2",
} as const;

/**
 * candidateNote のみ Props として受け取る（その他は Context から取得）
 */
interface PCBoardSectionProps {
    candidateNote: string | null;
    /** 盤上部の対局時計を隠す（観戦/検討モードでは時計をスコアボードに集約するため） */
    hideClock?: boolean;
    /** 手番・反転の行の左に置く操作 */
    statusActions?: ReactNode;
}

export function PCBoardSection({
    candidateNote,
    hideClock,
    statusActions,
}: PCBoardSectionProps): ReactElement {
    // 対局設定を取得
    const { timeSettings, engineSearchLimits } = useMatchSettings();
    const { viewerMode, boardTopContent } = useShogiMatchConfig();

    // 対局進行状態は Context から取得
    const {
        boardSectionRef,
        isDraggingPiece,
        clocks,
        isMatchRunning,
        moves,
        canUndo,
        position,
        sides,
        flipBoard,
        onFlipBoardChange,
        selection,
        moveShadow,
        displaySettings,
        passRightsSettings,
        grid,
        editFromSquare,
        lastMove,
        promotionSelection,
        isEditMode,
        gameMode,
        message,
        isPaused,
        hideEmptyHandPieces,
        getHandInfo,
        handleSquareSelect,
        handlePromotionChoice,
        handleHandSelect,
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
        onOpenImport,
        shouldRenderPassButton,
        canMakePassMove,
        passButtonDisabledReason,
        handlePassMove,
    } = useMatchState();

    const topHandInfo = getHandInfo("top");
    const bottomHandInfo = getHandInfo("bottom");

    return (
        <div className="flex flex-col gap-2 items-center shrink-0">
            <div
                ref={boardSectionRef}
                className="w-[var(--local-board-width,fit-content)] relative flex flex-col gap-2"
            >
                <div
                    className={`flex flex-col gap-2 items-center ${isDraggingPiece ? "touch-none" : ""}`}
                >
                    {/* 時間管理（将棋盤の上）。観戦/検討モードでは非表示。棋譜を見るだけの
                        画面は対局しないので時計（∞）も出さず、代わりの内容があればそれを出す。
                        w-0 min-w-full: 長い内容でも盤より広げず、盤の幅の中で折り返させる。 */}
                    {boardTopContent ? (
                        <div className="w-0 min-w-full">{boardTopContent}</div>
                    ) : (
                        !hideClock &&
                        !viewerMode && (
                            <ClockDisplay
                                clocks={clocks}
                                timeSettings={matchClockSettings(
                                    timeSettings,
                                    sides,
                                    engineSearchLimits,
                                )}
                                isRunning={isMatchRunning}
                            />
                        )
                    )}

                    {/* ステータス行: [手数] [手番] [反転ボタン] */}
                    <div className="flex items-center justify-end w-full gap-4">
                        {statusActions && (
                            <div className="mr-auto flex min-w-0 items-center gap-2">
                                {statusActions}
                            </div>
                        )}
                        {/* 棋譜を見るだけの画面では、手数は棋譜の欄の移動の欄で見せる。移動の欄の手数は
                            読み上げられないので、観戦で手が届いたときの通知のためにここは隠して残す。 */}
                        <output
                            className={
                                viewerMode
                                    ? "sr-only"
                                    : `${TEXT_CLASSES.moveCount} !m-0 whitespace-nowrap`
                            }
                        >
                            {moves.length === 0
                                ? t("match.kifuPanel.initialPositionLabel")
                                : t("match.pcBoard.moveNumberLabel", { count: moves.length })}
                        </output>

                        {/* 手番表示 */}
                        <output
                            className={`${TEXT_CLASSES.mutedSecondary} whitespace-nowrap flex items-center gap-1`}
                        >
                            {tRich("match.pcBoard.turnLabel", {
                                player: () => (
                                    <PlayerIcon
                                        key="player"
                                        side={position.turn}
                                        isAI={
                                            gameMode !== "reviewing" &&
                                            sides[position.turn].role === "engine"
                                        }
                                        size="lg"
                                    />
                                ),
                            })}
                        </output>

                        {/* 反転ボタン */}
                        <button
                            type="button"
                            onClick={() => onFlipBoardChange(!flipBoard)}
                            aria-pressed={flipBoard}
                            className={`flex items-center gap-1 px-2 py-1 rounded-md border border-border cursor-pointer text-sm whitespace-nowrap ${
                                flipBoard ? "bg-wafuu-kin/20" : "bg-card"
                            }`}
                            title={t("match.playControls.flipBoardButton")}
                        >
                            <FlipBoardIcon />
                            <span>{t("match.pcBoard.flipButton")}</span>
                        </button>
                        <SoundToggle />
                    </div>

                    {/* 盤面 + 持ち駒（共通コンポーネント） */}
                    <PCBoardContent
                        readOnly={viewerMode}
                        grid={grid}
                        flipBoard={flipBoard}
                        lastMove={lastMove}
                        selection={selection}
                        moveShadow={moveShadow}
                        promotionSelection={promotionSelection}
                        displaySettings={displaySettings}
                        isEditModeActive={isEditMode && !isMatchRunning}
                        isMatchRunning={isMatchRunning}
                        hideEmptyHandPieces={hideEmptyHandPieces}
                        editFromSquare={editFromSquare}
                        candidateNote={candidateNote}
                        onSquareSelect={(sq, shiftKey) => {
                            void handleSquareSelect(sq, shiftKey);
                        }}
                        onPromotionChoice={handlePromotionChoice}
                        onHandSelect={handleHandSelect}
                        onPiecePointerDown={
                            isEditMode && !isMatchRunning ? handlePiecePointerDown : undefined
                        }
                        onPieceTogglePromote={handlePieceTogglePromote}
                        onHandPiecePointerDown={
                            isEditMode && !isMatchRunning ? handleHandPiecePointerDown : undefined
                        }
                        onIncrementHand={handleIncrementHand}
                        onDecrementHand={handleDecrementHand}
                        getBoxRemaining={(owner, piece) => remainingInBox(position, owner, piece)}
                        topHand={topHandInfo}
                        bottomHand={bottomHandInfo}
                        passRightsSettings={passRightsSettings}
                        passRights={
                            viewerMode || !passRightsSettings
                                ? position.passRights
                                : remainingPassRights(position, passRightsSettings)
                        }
                        turn={position.turn}
                        // 棋譜を見るだけの画面は、盤を画面の高さに収めるため、持ち駒を盤の左右に置く。
                        {...(viewerMode && {
                            handPlacement: "sides" as const,
                            handSize: "medium" as const,
                            handFrame: "outline" as const,
                            balanceBottomLabelSpace: false,
                        })}
                    />

                    {/* 対局コントロール（盤面の下） */}
                    <MatchControls
                        onResetToStartpos={handleResetToStartpos}
                        onStop={pauseAutoPlay}
                        onStart={resumeAutoPlay}
                        onStartReview={handleStartReview}
                        onEnterEditMode={isPaused ? enterEditModeFromPaused : handleEnterEditMode}
                        onResign={handleResign}
                        onUndo={handleUndo}
                        canUndo={canUndo}
                        isMatchRunning={isMatchRunning}
                        gameMode={gameMode}
                        message={message}
                        onOpenImport={onOpenImport}
                        viewerMode={viewerMode}
                        passProps={
                            shouldRenderPassButton
                                ? {
                                      canPass: canMakePassMove,
                                      disabledReason: passButtonDisabledReason,
                                      onPass: handlePassMove,
                                  }
                                : undefined
                        }
                    />
                </div>
            </div>
        </div>
    );
}
