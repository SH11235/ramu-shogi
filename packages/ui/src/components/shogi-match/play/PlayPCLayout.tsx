/**
 * 対局画面（`screen="play"`）の PC レイアウト。
 *
 * 2 列: 盤 | 進み具合ごとの欄（設定 → 棋譜とヒント → 結果）。
 * 棋譜の読み込み・駒を動かす検討・棋譜の解析は置かない（研究ノートで行う）。
 * 盤の位置は、設定 → 対局 → 終局を通して動かさない。幅が足りない画面では、設定中は設定の欄だけを出し、
 * 対局中と終局後は、欄を細くして盤の横に置く（縦に長い窓だけは盤の下）。編集中は、横長なら盤の横、
 * 縦長なら画面の下端に留める。
 *
 * Context の前提: MatchSettings / Analysis / MatchState / Navigation を親で Provider 済み。
 */

import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { CSSProperties, ReactElement, ReactNode } from "react";
import { Button } from "../../button";
import {
    Dialog,
    DialogBody,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from "../../dialog";
import { KIFU_NAV_STEP_TEN, KifuNavigationToolbar } from "../components/KifuNavigationToolbar";
import { PCBoardContent } from "../components/PCBoardContent";
import { useMatchState } from "../contexts/MatchStateContext";
import { useNavigation } from "../contexts/NavigationContext";
import { PLAY_STACKED_QUERY, useMediaQuery } from "../hooks/useMediaQuery";
import { canDragPlayMove } from "../hooks/usePlayMoveDnd";
import { useShogiMatchConfig } from "../ShogiMatchContext";
import { remainingInBox } from "../utils/pieceBox";
import { PlayAdvancedSettings } from "./PlayAdvancedSettings";
import {
    PlayBoardTools,
    PlayMatchActions,
    PlayMessage,
    PlayPositionEditorPanel,
    PlayResumeLaterNote,
    PlayTurnStatus,
    usePlayPhaseFocus,
    usePositionEditorHeading,
} from "./PlayControls";
import { PlayEndStamp } from "./PlayEndStamp";
import { HINT_CANDIDATE_REM, PlayHintCard, usePlayHintMove } from "./PlayHintCard";
import { PlayPCRecord } from "./PlayPCRecord";
import { PlayPlayerBar } from "./PlayPlayerBar";
import { PlayResultCard } from "./PlayResult";
import { PlayResultDialog } from "./PlayResultDialog";
import { PlayResumeRow, PlaySetupPanel } from "./PlaySetupPanel";
import { PLAY_OUTLINE_BUTTON } from "./playStyles";

interface PlayPCLayoutProps {
    matchLayoutClasses: string;
    onOpenAbout: () => void;
    devTools?: ReactNode;
}

export function PlayPCLayout({
    matchLayoutClasses,
    onOpenAbout,
    devTools,
}: PlayPCLayoutProps): ReactElement {
    const { play } = useShogiMatchConfig();
    const editorHeading = usePositionEditorHeading();
    const hintMove = usePlayHintMove();
    const rootRef = usePlayPhaseFocus<HTMLElement>(play?.phase ?? "setup");
    const {
        boardSectionRef,
        isDraggingPiece,
        isMatchRunning,
        sides,
        position,
        flipBoard,
        selection,
        moveShadow,
        displaySettings,
        message,
        onDisplaySettingsChange,
        grid,
        editFromSquare,
        lastMove,
        promotionSelection,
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
    } = useMatchState();
    const { navigationState, navigationHandlers } = useNavigation();

    const phase = play?.phase ?? "setup";
    const isEditing = phase === "editing";
    const inGame = phase === "playing" || phase === "paused" || phase === "finished";
    // 設定中と終局後、研究ノートの作成中は盤を操作できない。フォーカスや読み上げの対象からも外す。
    const boardInert =
        phase === "setup" || phase === "finished" || play?.studyPosition?.creating === true;
    const hasHumanPlayer = sides.sente.role === "human" || sides.gote.role === "human";
    const hasEngine = sides.sente.role === "engine" || sides.gote.role === "engine";

    const stacked = useMediaQuery(PLAY_STACKED_QUERY);
    const isLandscape = useMediaQuery("(orientation: landscape)");
    const isLowWindow = useMediaQuery("(max-height: 799px)");
    // ヒントの候補を 3 件より多く出す設定のときに、欄が高くなる分。終局しても、盤の大きさを変えないよう残す。
    const extraHintRem = hasHumanPlayer
        ? Math.max(0, (play?.hintMultiPv ?? 0) - 3) * HINT_CANDIDATE_REM
        : 0;
    // 高さ 60rem は、最小の盤とその下に積む欄が送らずに収まる高さ。
    const isTallWindow = useMediaQuery(
        `(orientation: portrait) and (min-height: ${60 + extraHintRem}rem)`,
    );
    const editsBesideBoard = isEditing && stacked && isLandscape;
    const editsBelowBoard = isEditing && stacked && !isLandscape;
    // 盤の隣に置く間は、欄を盤の列と同じ高さの箱にし、棋譜の欄に残りの高さを渡す。
    const besideBoard = inGame && !(stacked && isTallWindow);
    const belowBoard = inGame && !besideBoard;
    const narrowPanel = editsBesideBoard || (besideBoard && stacked);
    // 受け口を渡した駒だけを、つかめるように見せる。
    const canDrag =
        isEditing ||
        canDragPlayMove({ isMatchRunning, sides, turn: position.turn, promotionSelection });
    // 縦に積む間は、棋譜の欄をヒントか結果の欄と横に並べる。
    const hasPairedCard = phase === "finished" || hasHumanPlayer;
    const boardColumn = (
        <div
            key="board"
            // 隠すだけにして、対局や編集を始めたときに盤を作り直さない。
            className={cn(
                "shrink-0 flex-col items-center gap-2",
                stacked && phase === "setup" ? "hidden" : "flex",
            )}
        >
            <div ref={boardSectionRef} className="relative flex w-fit flex-col gap-2">
                <div
                    className={`flex flex-col items-center gap-2 ${isDraggingPiece ? "touch-none" : ""}`}
                >
                    {/* 盤の操作（盤の向き・着手音）は右の欄の見出しから離し、対局の段階が変わっても位置を保つ。 */}
                    <div className="flex w-full items-center gap-2">
                        <PlayPlayerBar position="top" enableIconZoom className="min-w-0 flex-1" />
                        <PlayBoardTools size="lg" />
                    </div>

                    <div inert={boardInert} className="contents">
                        <PCBoardContent
                            grid={grid}
                            flipBoard={flipBoard}
                            lastMove={lastMove}
                            selection={selection}
                            moveShadow={moveShadow}
                            promotionSelection={promotionSelection}
                            displaySettings={displaySettings}
                            isEditModeActive={isEditing}
                            isMatchRunning={isMatchRunning}
                            hideEmptyHandPieces={hideEmptyHandPieces || !isEditing}
                            editFromSquare={editFromSquare}
                            candidateNote={null}
                            onSquareSelect={(sq, shiftKey) => {
                                void handleSquareSelect(sq, shiftKey);
                            }}
                            onPromotionChoice={handlePromotionChoice}
                            onHandSelect={handleHandSelect}
                            onPiecePointerDown={canDrag ? handlePiecePointerDown : undefined}
                            onPieceTogglePromote={handlePieceTogglePromote}
                            onHandPiecePointerDown={
                                canDrag ? handleHandPiecePointerDown : undefined
                            }
                            onIncrementHand={handleIncrementHand}
                            onDecrementHand={handleDecrementHand}
                            getBoxRemaining={(owner, piece) =>
                                remainingInBox(position, owner, piece)
                            }
                            // 対局者は帯に出すので、駒台には AI のアイコンを出さない。
                            topHand={{ ...getHandInfo("top"), isAI: false }}
                            bottomHand={{ ...getHandInfo("bottom"), isAI: false }}
                            handFrame="outline"
                            hintMove={hintMove}
                            boardOverlay={<PlayEndStamp />}
                            handSize="medium"
                            // 横に余裕があるので、持ち駒は盤の左右に縦に置く（盤の上下を詰めて 1 画面に収める）。
                            handPlacement="sides"
                            // パス権の残りは、対局者の帯に言葉で出す（盤のそばの ● は出さない）。
                            passRightsSettings={undefined}
                            passRights={position.passRights}
                            turn={position.turn}
                        />
                    </div>

                    {/* 上の帯と右端（時計の位置）を揃えるため、盤の操作と同じ幅を空けておく。 */}
                    <div className="flex w-full items-center gap-2">
                        <PlayPlayerBar
                            position="bottom"
                            enableIconZoom
                            className="min-w-0 flex-1"
                        />
                        <div aria-hidden="true" inert className="invisible">
                            <PlayBoardTools size="lg" />
                        </div>
                    </div>

                    {/* 盤の下。操作の有無で列の高さが変わらないよう、高さを確保する。 */}
                    <div className="flex min-h-10 w-full flex-col items-center gap-2">
                        <PlayMatchActions />
                        {/* 設定の欄に置くと、あとから出たときに設定の行が動く。 */}
                        {phase === "setup" && !stacked && play?.resumable && (
                            <PlayResumeRow record={play.resumable} className="w-full" />
                        )}
                        {phase === "finished" && (
                            <KifuNavigationToolbar
                                currentPly={navigationState.currentPly}
                                totalPly={navigationState.totalPly}
                                onBack={navigationHandlers.goBack}
                                onForward={() => navigationHandlers.goForward()}
                                onToStart={navigationHandlers.goToStart}
                                onToEnd={navigationHandlers.goToEnd}
                                onBackTen={() => navigationHandlers.goBackBy(KIFU_NAV_STEP_TEN)}
                                onForwardTen={() =>
                                    navigationHandlers.goForwardBy(KIFU_NAV_STEP_TEN)
                                }
                                canGoForward={navigationState.canGoForward}
                                size="large"
                            />
                        )}
                        {/* 設定中と編集中の知らせは、右の欄の決める操作のそばに出す。 */}
                        {phase === "finished" && <PlayMessage />}
                    </div>
                </div>
            </div>
        </div>
    );
    const panelColumn = (
        <div
            key="panel"
            className={cn(
                "relative shrink-0",
                besideBoard && "self-stretch",
                narrowPanel
                    ? "w-[300px]"
                    : belowBoard
                      ? "w-full max-w-3xl"
                      : "w-full max-w-[var(--panel-width)] min-[1000px]:w-[var(--panel-width)]",
            )}
        >
            <div
                className={cn(
                    "flex flex-col gap-4 pt-1",
                    besideBoard && isLowWindow && "gap-2.5",
                    // 送れる箱は端で切れるので、フォーカスの枠の分だけ左右へ広げる。
                    besideBoard && "absolute inset-y-0 -inset-x-1 overflow-y-auto px-1",
                )}
            >
                {phase === "finished" && <PlayResultDialog variant="center" />}
                {phase === "setup" && (
                    <PlaySetupPanel
                        // 盤を隣に置けない低い窓では、スマホと同じ詰めた並びにして 1 画面に収める。
                        rows={stacked && isLowWindow}
                        boardVisible={!stacked}
                        renderAdvancedSettings={({
                            trigger,
                            open,
                            onOpenChange,
                            startButton,
                            startNote,
                        }) => (
                            <Dialog open={open} onOpenChange={onOpenChange}>
                                <DialogTrigger asChild>{trigger}</DialogTrigger>
                                <DialogContent
                                    className="max-h-[calc(100dvh-32px)] w-[min(460px,calc(100%-24px))]"
                                    hasDescription
                                >
                                    <DialogHeader>
                                        <DialogTitle>
                                            {t("match.playLayout.advancedSettingsButton")}
                                        </DialogTitle>
                                        <DialogDescription>
                                            {t("match.playLayout.advancedSettingsDescription")}
                                        </DialogDescription>
                                    </DialogHeader>
                                    <DialogBody>
                                        <PlayAdvancedSettings
                                            onDisplaySettingsChange={onDisplaySettingsChange}
                                            onOpenAbout={onOpenAbout}
                                            devTools={devTools}
                                        />
                                    </DialogBody>
                                    {startNote}
                                    <DialogFooter className="flex-row justify-end [&>:last-child]:flex-1 sm:[&>:last-child]:flex-none">
                                        <DialogClose asChild>
                                            <Button
                                                type="button"
                                                variant="outline"
                                                className={PLAY_OUTLINE_BUTTON}
                                            >
                                                {t("common.closeButton")}
                                            </Button>
                                        </DialogClose>
                                        {startButton}
                                    </DialogFooter>
                                </DialogContent>
                            </Dialog>
                        )}
                    />
                )}
                {isEditing && !editsBelowBoard && <PlayPositionEditorPanel />}
                {(phase === "playing" || phase === "paused") && (
                    <div className="flex flex-col">
                        <h1 data-play-heading tabIndex={-1} className="sr-only">
                            {t("match.playLayout.inProgressHeading")}
                        </h1>
                        <PlayTurnStatus plies="lastMove" className="min-h-9 text-lg" />
                        {/* 知らせ（指せない手など）は手番のそばに出す。高さを確保して下を動かさない。 */}
                        <div className="flex min-h-5 items-center text-left [&>p]:text-left">
                            {message ? <PlayMessage /> : <PlayResumeLaterNote />}
                        </div>
                    </div>
                )}
                {inGame && (
                    <div
                        className={cn(
                            belowBoard ? "grid gap-4" : "contents",
                            hasPairedCard && "grid-cols-2",
                        )}
                    >
                        {/* 結果はダイアログを閉じてからこの欄に出す（同じ結果を 2 か所に並べない）。開いている間も
                場所は取っておき、閉じたときに下の棋譜の欄を動かさない。 */}
                        {phase === "finished" && (
                            <PlayResultCard
                                className={cn("shrink-0", play?.resultDialogOpen && "invisible")}
                            />
                        )}
                        {phase !== "finished" && hasHumanPlayer && (
                            <PlayHintCard collapsible={isLowWindow} className="min-w-0" />
                        )}
                        <PlayPCRecord
                            phase={phase}
                            hasEngine={hasEngine}
                            className={
                                belowBoard ? "h-[calc(252px+var(--extra-hint))] min-w-0" : "flex-1"
                            }
                        />
                    </div>
                )}
            </div>
        </div>
    );
    return (
        <section
            ref={rootRef}
            style={{ "--extra-hint": `${extraHintRem}rem` } as CSSProperties}
            // 盤は画面の高さと幅に合わせる（低い画面で縦にはみ出さず、高い画面で小さく残らないように）。
            // 盤の列の幅はマスの 10.6 倍 + 87px（持ち駒・枠・座標もマスに比例して大きくなる）。欄を横に
            // 並べるときは、さらに列の間 56px・欄 400px（1700px 以上は 460px）・左右の余白 32px と、
            // 縦のスクロールバー 15px を引く。
            // 幅 1000px 未満でも、対局中・終局後と横長の編集では欄 300px を盤の横に置き（列の間 24px）、縦長の編集では
            // 下端に留める帯の分、縦長の対局では下に積む欄の分だけ盤を低くする。
            className={`${matchLayoutClasses} ${
                narrowPanel
                    ? "[--shogi-cell-size:clamp(26px,min(calc((100dvh-300px)/9),calc((100vw-458px)/10.6)),72px)]"
                    : editsBelowBoard
                      ? "[--shogi-cell-size:clamp(34px,min(calc((100dvh-440px)/9),calc((100vw-250px)/9)),72px)]"
                      : belowBoard
                        ? "[--shogi-cell-size:clamp(34px,min(calc((100dvh-650px-var(--extra-hint))/9),calc((100vw-250px)/9)),72px)]"
                        : "[--shogi-cell-size:clamp(34px,min(calc((100dvh-300px)/9),calc((100vw-250px)/9)),72px)]"
            } min-[1000px]:[--shogi-cell-size:clamp(34px,min(calc((100dvh-300px)/9),calc((100vw-590px)/10.6)),72px)] min-[1700px]:[--panel-width:460px] min-[1700px]:[--shogi-cell-size:clamp(34px,min(calc((100dvh-300px)/9),calc((100vw-650px)/10.6)),72px)]`}
        >
            {/* overflow を付けると、設定の開始ボタンを画面の下端に留める sticky が効かなくなる。 */}
            <div className={cn("w-full", phase !== "setup" && "overflow-x-auto")}>
                <div
                    className={cn(
                        "mx-auto flex px-4 py-2",
                        narrowPanel
                            ? "w-max items-start gap-6"
                            : "w-full flex-col items-center gap-6 min-[1000px]:w-max min-[1000px]:flex-row min-[1000px]:items-start min-[1000px]:gap-14",
                    )}
                >
                    {boardColumn}
                    {panelColumn}
                </div>
            </div>
            {editsBelowBoard && (
                <>
                    <h1 data-play-heading tabIndex={-1} className="sr-only">
                        {editorHeading}
                    </h1>
                    <PlayPositionEditorPanel layout="bar" className="mx-auto w-full max-w-md" />
                </>
            )}
        </section>
    );
}
