/**
 * 対局画面（`screen="play"`）のスマホレイアウト。
 *
 * 進み具合ごとに縦に並べる:
 * - 設定: 設定の欄だけ（盤は出さない。設定と対局開始を 1 画面に収める）
 * - 局面編集: 盤 → 編集の欄（横に倒したスマホでは、盤の右に編集の欄）
 * - 対局中: 相手の帯 → 盤 → 自分の帯（入る画面だけ） → 操作
 * - 終局後: 盤 → 棋譜の送り → 結果の欄
 *
 * Context の前提: MatchSettings / Analysis / MatchState / Navigation を親で Provider 済み。
 */

import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { ReactElement, ReactNode } from "react";
import { useState } from "react";
import { BottomSheet } from "../components/BottomSheet";
import { KIFU_NAV_STEP_TEN } from "../components/KifuNavigationToolbar";
import { MobileBoardSection } from "../components/MobileBoardSection";
import { MobileNavigation } from "../components/MobileNavigation";
import { PCBoardContent } from "../components/PCBoardContent";
import { useMatchState } from "../contexts/MatchStateContext";
import { useNavigation } from "../contexts/NavigationContext";
import { useIsLandscapePhone, useMediaQuery } from "../hooks/useMediaQuery";
import { useShogiMatchConfig } from "../ShogiMatchContext";
import { remainingInBox } from "../utils/pieceBox";
import { PlayAdvancedSettings } from "./PlayAdvancedSettings";
import {
    PlayBoardTools,
    PlayMatchActions,
    PlayMessage,
    PlayPositionEditorPanel,
    PlayTurnStatus,
    usePlayPhaseFocus,
} from "./PlayControls";
import { PlayEndStamp } from "./PlayEndStamp";
import { PlayKifuSheetButton, PlayKifuStrip } from "./PlayEngineReading";
import { PlayHintButton, PlayHintLine, usePlayHintMove } from "./PlayHintCard";
import { PlayLastMoveButton } from "./PlayLastMove";
import { PlayMyStatus, PlayPlayerBar, useHasMyStatus } from "./PlayPlayerBar";
import { PlayResultCard, PlayResultHeadline } from "./PlayResult";
import { PlayResultDialog } from "./PlayResultDialog";
import { PlaySetupPanel } from "./PlaySetupPanel";
import {
    editingScreenHeight,
    fitsMyBarBelowBoard,
    useStableBoardMaxWidth,
} from "./useStableBoardMaxWidth";

interface PlayMobileLayoutProps {
    onOpenAbout: () => void;
    devTools?: ReactNode;
}

export function PlayMobileLayout({ onOpenAbout, devTools }: PlayMobileLayoutProps): ReactElement {
    const { play } = useShogiMatchConfig();
    const {
        grid,
        position,
        flipBoard,
        lastMove,
        selection,
        moveShadow,
        promotionSelection,
        isMatchRunning,
        editFromSquare,
        displaySettings,
        onDisplaySettingsChange,
        getHandInfo,
        boardSectionRef,
        isDraggingPiece,
        message,
        handleSquareSelect,
        handlePromotionChoice,
        handleHandSelect,
        handlePiecePointerDown,
        handlePieceTogglePromote,
        handleHandPiecePointerDown,
        handleIncrementHand,
        handleDecrementHand,
        sides,
    } = useMatchState();
    const { navigationState, navigationHandlers } = useNavigation();
    const [isAdvancedOpen, setIsAdvancedOpen] = useState(false);
    const compactResult = useMediaQuery("(max-height: 600px)");
    const hintMove = usePlayHintMove();
    const rootRef = usePlayPhaseFocus<HTMLDivElement>(play?.phase ?? "setup");

    const phase = play?.phase ?? "setup";
    const isEditing = phase === "editing";
    const inGame = phase === "playing" || phase === "paused" || phase === "finished";
    // 自分 対 AI では盤の下があなたなので、手番の行には時間だけを出す。AI 同士・人同士では
    // 盤の下の対局者が誰かも分かるよう、アイコンと名前を添える。
    const isVsAi = (sides.sente.role === "human") !== (sides.gote.role === "human");
    const hasEngine = sides.sente.role === "engine" || sides.gote.role === "engine";
    const showReading = hasEngine && displaySettings.showEngineReading;

    const editsBesideBoard = useIsLandscapePhone() && isEditing;
    const { maxWidth: boardMaxWidth, spareHeight } = useStableBoardMaxWidth(
        isEditing ? editingScreenHeight : undefined,
    );
    // 自分の帯は、盤を縮めずに盤の下へ入る背の高い画面だけ出す。入らない画面では、時間を操作の帯の右に出す。
    const hasMyStatus = useHasMyStatus(!isVsAi);
    const showMyBar =
        (phase === "playing" || phase === "paused") &&
        fitsMyBarBelowBoard(spareHeight) &&
        hasMyStatus;

    const board = (
        // 設定中と終局後は盤を操作できない。フォーカスや読み上げの対象からも外す。
        <div
            inert={phase === "setup" || phase === "finished"}
            // 盤は幅だけでなく高さにも合わせる（横向きなどの低い画面で、盤が画面に入らないのを避ける）。
            // 対局中・終局後の盤の欄（持ち駒を含む）の高さは、幅に約 118px を足したもの。上下の帯・操作・余白
            // と合わせて画面に収まるよう、幅の上限を `useStableBoardMaxWidth` で決める（開いたときに測って固定し、
            // スクロールでブラウザのバーが出入りしても盤の大きさを変えない）。下限の 267px はマス 26px の盤の幅で、
            // ブラウザのバー込みで高さ 553px の端末（iPhone SE など）でも縦にはみ出さない大きさ。
            // CSS の上限は、測れない環境での代わり。
            // 設定中は隠すだけにして、対局を始めたときに盤を作り直さない。
            className={`relative mx-auto w-full ${isEditing ? "max-w-[max(267px,calc(100svh-283px))]" : "max-w-[max(267px,calc(100svh-339px))] [@media(max-height:600px)]:max-w-[max(267px,calc(100svh-307px))]"} justify-center ${phase === "setup" ? "hidden" : "flex"}`}
            style={{ maxWidth: boardMaxWidth }}
        >
            <MobileBoardSection
                grid={grid}
                position={position}
                flipBoard={flipBoard}
                lastMove={lastMove}
                selection={selection}
                moveShadow={moveShadow}
                promotionSelection={promotionSelection}
                displaySettings={displaySettings}
                isEditModeActive={isEditing}
                isMatchRunning={isMatchRunning}
                hideEmptyHandPieces={!isEditing}
                editFromSquare={editFromSquare}
                candidateNote={null}
                onSquareSelect={handleSquareSelect}
                onPromotionChoice={handlePromotionChoice}
                onHandSelect={handleHandSelect}
                onPiecePointerDown={isEditing ? handlePiecePointerDown : undefined}
                onPieceTogglePromote={isEditing ? handlePieceTogglePromote : undefined}
                onHandPiecePointerDown={isEditing ? handleHandPiecePointerDown : undefined}
                onIncrementHand={handleIncrementHand}
                onDecrementHand={handleDecrementHand}
                // 対局者は帯に出すので、駒台には AI のアイコンを出さない。
                topHand={{ ...getHandInfo("top"), isAI: false }}
                bottomHand={{ ...getHandInfo("bottom"), isAI: false }}
                handFrame="outline"
                hintMove={hintMove}
                boardOverlay={<PlayEndStamp />}
                boardSectionRef={boardSectionRef}
                isDraggingPiece={isDraggingPiece}
                // パス権の残りは、対局者の帯・パスのボタンに言葉で出す（盤のそばの ● は出さない）。
                passRightsSettings={undefined}
                passRights={position.passRights}
                turn={position.turn}
                minCellSize={26}
                // 編集の帯の分、盤の下の見えない筋の行を詰めて盤を広く取る。
                balanceBottomLabelSpace={!isEditing}
            />
        </div>
    );

    if (editsBesideBoard) {
        return (
            <div
                ref={rootRef}
                // 盤は画面の高さに合わせ、狭い画面では右の欄に 270px を残す。盤の列の幅はマスの 10.6 倍 + 87px。
                className="flex w-full min-w-0 items-start justify-center gap-3 bg-background pb-[max(env(safe-area-inset-bottom),8px)] pl-[max(env(safe-area-inset-left),8px)] pr-[max(env(safe-area-inset-right),8px)] text-wafuu-sumi [--shogi-cell-size:clamp(26px,min(calc((100svh-84px)/9),calc((100vw-385px)/10.6)),52px)]"
            >
                <h1 data-play-heading tabIndex={-1} className="sr-only">
                    {t("match.playControls.editPositionButton")}
                </h1>
                <div
                    ref={boardSectionRef}
                    className={cn("relative w-fit shrink-0", isDraggingPiece && "touch-none")}
                >
                    <PCBoardContent
                        grid={grid}
                        flipBoard={flipBoard}
                        lastMove={lastMove}
                        selection={selection}
                        promotionSelection={promotionSelection}
                        displaySettings={displaySettings}
                        isEditModeActive
                        isMatchRunning={isMatchRunning}
                        hideEmptyHandPieces={false}
                        editFromSquare={editFromSquare}
                        candidateNote={null}
                        onSquareSelect={handleSquareSelect}
                        onPromotionChoice={handlePromotionChoice}
                        onHandSelect={handleHandSelect}
                        onPiecePointerDown={handlePiecePointerDown}
                        onPieceTogglePromote={handlePieceTogglePromote}
                        onHandPiecePointerDown={handleHandPiecePointerDown}
                        onIncrementHand={handleIncrementHand}
                        onDecrementHand={handleDecrementHand}
                        getBoxRemaining={(owner, piece) => remainingInBox(position, owner, piece)}
                        topHand={{ ...getHandInfo("top"), isAI: false }}
                        bottomHand={{ ...getHandInfo("bottom"), isAI: false }}
                        handSize="medium"
                        handPlacement="sides"
                        handFrame="outline"
                        balanceBottomLabelSpace={false}
                    />
                </div>
                <PlayPositionEditorPanel layout="column" className="max-w-xs flex-1" />
            </div>
        );
    }

    return (
        <div
            ref={rootRef}
            // 画面の高さいっぱいを使う（背の高い端末でも、対局の操作が親指の届く下端に来るように）。
            // 盤と同じく、ブラウザのバーが出ているときの高さ（svh）で測る。dvh だと、バーを畳んだときに
            // 欄だけが伸びて、盤と下の操作の間が空く。
            className="relative flex min-h-[calc(100svh-53px)] w-full min-w-0 flex-col gap-1 bg-background px-2 pb-[max(env(safe-area-inset-bottom),8px)] text-wafuu-sumi"
        >
            {/* 盤の上: 段階ごとの内容。盤そのものは、どの段階でも下の 1 か所に置く
                （段階が変わっても盤を作り直さない）。 */}
            {phase === "setup" && (
                <PlaySetupPanel
                    rows
                    renderAdvancedSettings={(trigger) => (
                        <BottomSheet
                            open={isAdvancedOpen}
                            onOpenChange={setIsAdvancedOpen}
                            title={t("match.playLayout.advancedSettingsButton")}
                            height="full"
                            // 高さの低い画面では、共通のダイアログの上限（85vh）を外して画面いっぱいまで使う。
                            className="max-h-none"
                            trigger={trigger}
                            autoFocus
                        >
                            <PlayAdvancedSettings
                                onDisplaySettingsChange={onDisplaySettingsChange}
                                onOpenAbout={onOpenAbout}
                                devTools={devTools}
                            />
                        </BottomSheet>
                    )}
                    className="flex-1 px-2 pt-3 [@media(max-height:640px)]:pt-1"
                />
            )}
            {/* 局面編集では、盤と持ち駒を広く取るため見出しと盤の横の操作（盤の向き・着手音）を出さない。
                見出しは段階が変わったときのフォーカスの行き先として、読み上げにだけ残す。 */}
            {isEditing && (
                <h1 data-play-heading tabIndex={-1} className="sr-only">
                    {t("match.playControls.editPositionButton")}
                </h1>
            )}
            {inGame && (
                <>
                    {phase !== "finished" && (
                        <h1 data-play-heading tabIndex={-1} className="sr-only">
                            {t("match.playLayout.inProgressHeading")}
                        </h1>
                    )}
                    {/* 相手の帯と、盤の横の操作（盤の向き・着手音）。対局中は棋譜の帯を出さない（直前の手は手番の行の
                        札に出し、押すと棋譜を開く。縦を詰めて、盤と操作を 1 画面に収める）。 */}
                    {/* 高さは帯（アイコン 32px）に合わせて固定し、結果の行に替わっても盤を動かさない。 */}
                    <div className="flex min-h-10 items-center gap-1">
                        {/* 終局後は、相手の帯の場所に結果を出す（最初に目が行く所）。 */}
                        {phase === "finished" ? (
                            // シートを出している間は隠し、同じ結果を 2 か所に並べない。
                            <PlayResultHeadline
                                className={cn(
                                    "min-w-0 flex-1 px-1",
                                    play?.resultDialogOpen && "invisible",
                                )}
                            />
                        ) : (
                            <PlayPlayerBar position="top" className="min-w-0 flex-1" />
                        )}
                        <PlayBoardTools />
                    </div>
                </>
            )}

            {board}
            {showMyBar && (
                <div className="flex min-h-10 items-center">
                    <PlayPlayerBar position="bottom" className="min-w-0 flex-1" />
                </div>
            )}

            {/* 盤の下: 段階ごとの内容。 */}
            {/* 編集の操作と知らせは、画面の下端に留める。 */}
            {isEditing && <PlayPositionEditorPanel layout="bar" className="px-2" />}
            {phase === "finished" && (
                <>
                    <div
                        className={`mt-auto flex flex-col gap-1 bg-background ${compactResult ? "" : "pb-1"}`}
                    >
                        {!compactResult && (
                            <PlayKifuStrip showReading={showReading} className="h-8" />
                        )}
                        <MobileNavigation
                            currentPly={navigationState.currentPly}
                            totalPly={navigationState.totalPly}
                            onBack={navigationHandlers.goBack}
                            onForward={() => navigationHandlers.goForward()}
                            onToStart={navigationHandlers.goToStart}
                            onToEnd={navigationHandlers.goToEnd}
                            onBackTen={() => navigationHandlers.goBackBy(KIFU_NAV_STEP_TEN)}
                            onForwardTen={() => navigationHandlers.goForwardBy(KIFU_NAV_STEP_TEN)}
                            canGoForward={navigationState.canGoForward}
                            center={<PlayKifuSheetButton showReading={showReading} withCopy />}
                        />
                        <PlayResultCard singleRow hideSummary />
                    </div>
                    <PlayMessage />
                    <PlayResultDialog variant="sheet" />
                </>
            )}
            {(phase === "playing" || phase === "paused") && (
                // 手番（知らせ・ヒントがあればそれ）と操作。画面の下端に留めて、盤が上へ送られても
                // 押せるようにする。高さは固定して、盤を動かさない。
                <div className="sticky bottom-0 z-10 mt-auto flex flex-col gap-1 bg-background pb-1">
                    <div className="flex min-h-8 items-center gap-2 px-1">
                        <div className="flex min-w-0 flex-1 items-center">
                            {message ? (
                                <PlayMessage className="text-left" />
                            ) : (
                                // 直前の手は左端の決まった幅の枠に置き、時計の有無・手の長さで札と手番の文の
                                // 位置を動かさない。知らせ・ヒントの間は、行の左側をそれに譲る。
                                <PlayHintLine
                                    className="flex min-w-0 flex-1 items-center gap-2"
                                    fallback={
                                        <>
                                            <PlayLastMoveButton showSearch={showReading} />
                                            <PlayTurnStatus plies="none" />
                                        </>
                                    }
                                />
                            )}
                        </div>
                        {!showMyBar && <PlayMyStatus withPlayer={!isVsAi} />}
                    </div>
                    <PlayMatchActions
                        compact
                        extra={
                            phase === "playing" &&
                            (sides.sente.role === "human" || sides.gote.role === "human") ? (
                                <PlayHintButton className="flex-1 px-2" />
                            ) : null
                        }
                    />
                </div>
            )}
        </div>
    );
}
