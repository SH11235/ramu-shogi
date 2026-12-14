/**
 * 対局画面（`screen="play"`）の PC レイアウト。
 *
 * 2 列: 盤 | 進み具合ごとの欄（設定 → 棋譜とヒント → 結果）。
 * 棋譜の読み込み・駒を動かす検討・棋譜の解析は置かない（研究ノートで行う）。
 * 盤の位置は、設定 → 対局 → 終局を通して動かさない。
 *
 * Context の前提: MatchSettings / Analysis / MatchState / Navigation を親で Provider 済み。
 */

import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { ReactElement, ReactNode } from "react";
import { Button } from "../../button";
import { cardVariants } from "../../card";
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from "../../dialog";
import { SECTION_TITLE_CLASS } from "../../heading-styles";
import { KIFU_NAV_STEP_TEN, KifuNavigationToolbar } from "../components/KifuNavigationToolbar";
import { PCBoardContent } from "../components/PCBoardContent";
import { useMatchState } from "../contexts/MatchStateContext";
import { useNavigation } from "../contexts/NavigationContext";
import { useMediaQuery } from "../hooks/useMediaQuery";
import { useShogiMatchConfig } from "../ShogiMatchContext";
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
import { PlayKifuReading } from "./PlayEngineReading";
import { PlayHintCard, usePlayHintMove } from "./PlayHintCard";
import { PlayMoveList } from "./PlayMoveList";
import { PlayPlayerBar } from "./PlayPlayerBar";
import { PlayResultCard } from "./PlayResult";
import { PlayResultDialog } from "./PlayResultDialog";
import { PlaySetupPanel } from "./PlaySetupPanel";
import { PLAY_OUTLINE_BUTTON } from "./playStyles";

interface PlayPCLayoutProps {
    matchLayoutClasses: string;
    candidateNote: string | null;
    devTools?: ReactNode;
}

export function PlayPCLayout({
    matchLayoutClasses,
    candidateNote,
    devTools,
}: PlayPCLayoutProps): ReactElement {
    const { play } = useShogiMatchConfig();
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
    // 設定中と終局後は盤を操作できない。フォーカスや読み上げの対象からも外す。
    const boardInert = phase === "setup" || phase === "finished";
    const hasHumanPlayer = sides.sente.role === "human" || sides.gote.role === "human";
    const hasEngine = sides.sente.role === "engine" || sides.gote.role === "engine";

    const stacked = useMediaQuery("(width < 1000px)");
    const boardColumn = (
        <div key="board" className="flex shrink-0 flex-col items-center gap-2">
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
                            candidateNote={candidateNote}
                            onSquareSelect={(sq, shiftKey) => {
                                void handleSquareSelect(sq, shiftKey);
                            }}
                            onPromotionChoice={handlePromotionChoice}
                            onHandSelect={handleHandSelect}
                            onPiecePointerDown={handlePiecePointerDown}
                            onPieceTogglePromote={handlePieceTogglePromote}
                            onHandPiecePointerDown={handleHandPiecePointerDown}
                            onIncrementHand={handleIncrementHand}
                            onDecrementHand={handleDecrementHand}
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
                        {phase !== "playing" && phase !== "paused" && <PlayMessage />}
                    </div>
                </div>
            </div>
        </div>
    );
    const panelColumn = (
        <div
            key="panel"
            className={cn(
                "flex w-full max-w-[var(--panel-width)] flex-col gap-4 pt-1 min-[1000px]:w-[var(--panel-width)]",
                isEditing && !stacked ? "min-w-0" : "shrink-0",
            )}
        >
            {phase === "finished" && <PlayResultDialog variant="center" />}
            {phase === "setup" && (
                <PlaySetupPanel
                    renderAdvancedSettings={(trigger) => (
                        <Dialog>
                            <DialogTrigger asChild>{trigger}</DialogTrigger>
                            <DialogContent
                                className="max-h-[calc(100dvh-32px)] w-[min(440px,calc(100%-24px))] overflow-y-auto"
                                hasDescription
                            >
                                <div className="flex flex-col gap-4">
                                    <DialogHeader>
                                        <DialogTitle>
                                            {t("match.playLayout.advancedSettingsButton")}
                                        </DialogTitle>
                                        <DialogDescription>
                                            {t("match.playLayout.advancedSettingsDescription")}
                                        </DialogDescription>
                                    </DialogHeader>
                                    <PlayAdvancedSettings
                                        onDisplaySettingsChange={onDisplaySettingsChange}
                                        devTools={devTools}
                                    />
                                    <DialogClose asChild>
                                        <Button
                                            type="button"
                                            variant="outline"
                                            className={`self-end ${PLAY_OUTLINE_BUTTON}`}
                                        >
                                            {t("common.closeButton")}
                                        </Button>
                                    </DialogClose>
                                </div>
                            </DialogContent>
                        </Dialog>
                    )}
                />
            )}
            {isEditing && <PlayPositionEditorPanel />}
            {phase === "finished" && <PlayResultCard />}
            {(phase === "playing" || phase === "paused") && (
                <div className="flex flex-col">
                    <h1 data-play-heading tabIndex={-1} className="sr-only">
                        {t("match.playLayout.inProgressHeading")}
                    </h1>
                    <PlayTurnStatus plies="lastMove" className="min-h-9 text-lg" />
                    {/* 知らせ（指せない手など）は手番のそばに出す。高さを確保して下を動かさない。 */}
                    <div className="min-h-5 text-left [&>p]:text-left">
                        <PlayMessage />
                    </div>
                </div>
            )}
            {(phase === "playing" || phase === "paused") && hasHumanPlayer && <PlayHintCard />}
            {inGame && (
                <section
                    aria-label={t("match.playLayout.recordLabel")}
                    // 欄の下端を盤の列の下端に揃える。338px は、この欄より上に積む欄（手番・ヒントなど）と
                    // 下の余白の分。終局後は、ヒントの代わりに出す結果の欄が約 45px 高いので引く
                    // （それらの欄の高さを変えたら、この値も見直す）。AI の読みの欄を足しても、
                    // 縮むのは棋譜の一覧だけにする。
                    className={cn(
                        "flex min-h-0 flex-col gap-2",
                        cardVariants({ variant: "washi" }),
                        "p-4",
                        phase === "finished"
                            ? "max-h-[max(182px,calc(100dvh-383px))]"
                            : "max-h-[max(182px,calc(100dvh-338px))]",
                    )}
                >
                    <h2 className={SECTION_TITLE_CLASS}>{t("match.playLayout.recordLabel")}</h2>
                    {hasEngine && displaySettings.showEngineReading && (
                        <PlayKifuReading className="shrink-0" />
                    )}
                    <PlayMoveList
                        selectable={phase === "finished"}
                        upToCurrent={phase !== "finished"}
                        showSearch={hasEngine && displaySettings.showEngineReading}
                        className="min-h-[5.5rem] flex-1"
                    />
                </section>
            )}
        </div>
    );
    return (
        <section
            ref={rootRef}
            // 盤は画面の高さと幅に合わせる（低い画面で縦にはみ出さず、高い画面で小さく残らないように）。
            // 盤の列の幅はマスの 10.6 倍 + 87px（持ち駒・枠・座標もマスに比例して大きくなる）。欄を横に
            // 並べるときは、さらに列の間 56px・欄 400px（1700px 以上は 460px）・左右の余白 32px と、
            // 縦のスクロールバー 15px を引く。幅 1000px 未満では欄を横に置けないので、盤の下に回す。
            className={`${matchLayoutClasses} [--shogi-cell-size:clamp(34px,min(calc((100dvh-300px)/9),calc((100vw-250px)/9)),72px)] min-[1000px]:[--shogi-cell-size:clamp(34px,min(calc((100dvh-300px)/9),calc((100vw-590px)/10.6)),72px)] min-[1700px]:[--panel-width:460px] min-[1700px]:[--shogi-cell-size:clamp(34px,min(calc((100dvh-300px)/9),calc((100vw-650px)/10.6)),72px)]`}
        >
            {/* overflow を付けると、設定の開始ボタンを画面の下端に留める sticky が効かなくなる。 */}
            <div className={cn("w-full", phase !== "setup" && "overflow-x-auto")}>
                {/* 編集中は駒台の ± で左右が広がる。盤の大きさを保ち、足りない幅だけ右の欄を縮める。 */}
                <div
                    className={cn(
                        "mx-auto flex w-full flex-col items-center gap-6 px-4 py-2 min-[1000px]:w-max min-[1000px]:flex-row min-[1000px]:items-start min-[1000px]:gap-14",
                        isEditing && !stacked && "max-w-full",
                    )}
                >
                    {stacked && phase === "setup"
                        ? [panelColumn, boardColumn]
                        : [boardColumn, panelColumn]}
                </div>
            </div>
        </section>
    );
}
