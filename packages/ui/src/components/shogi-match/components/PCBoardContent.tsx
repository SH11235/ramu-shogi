import type { LastMove, PieceType, Player, Square } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import type { ReactElement, ReactNode } from "react";
import type { ShogiBoardCell, ShogiBoardMoveShadow, ShogiBoardPiece } from "../../shogi-board";
import { ShogiBoard } from "../../shogi-board";
import type { ShogiBoardMark } from "../../shogi-board-arrows";
import { useMoveDisplayNotation } from "../hooks/useMoveNotation";
import type { DisplaySettings, PassRightsSettings, PromotionSelection } from "../types";
import { BoardNote } from "./BoardNote";
import { type HandFrame, HandPiecesDisplay } from "./HandPiecesDisplay";
import type { HandInfo } from "./MobileBoardSection";
import { PassRightsDisplay } from "./PassRightsDisplay";

type Selection = { kind: "square"; square: string } | { kind: "hand"; piece: PieceType };

interface PCBoardContentProps {
    readOnly?: boolean;
    // === 盤面データ ===
    grid: ShogiBoardCell[][];
    flipBoard: boolean;

    // === ハイライト ===
    lastMove?: LastMove;
    selection: Selection | null;
    /** 選んでいる駒の影（マウスを乗せた行き先に出す）。出さないときは省く */
    moveShadow?: ShogiBoardMoveShadow | null;
    promotionSelection: PromotionSelection | null;

    // === 表示設定 ===
    displaySettings: Pick<
        DisplaySettings,
        "highlightLastMove" | "showMoveTargets" | "squareNotation" | "showBoardLabels"
    >;

    // === 編集状態 ===
    /** 親で事前計算: isEditMode && !isMatchRunning */
    isEditModeActive: boolean;
    /** 対局中かどうか（持ち駒表示の制御に使用） */
    isMatchRunning: boolean;
    /** 0枚の駒を隠すか */
    hideEmptyHandPieces: boolean;
    editFromSquare: Square | null;
    candidateNote: string | null;

    // === イベントハンドラ ===
    onCancelSelection?: () => void;
    onSquareSelect: (square: string, shiftKey?: boolean) => void;
    onPromotionChoice: (promote: boolean) => void;
    onHandSelect: (piece: PieceType) => void;

    // === 駒を掴んで動かす操作（編集中と、対局で自分の番の間だけ渡す） ===
    onPiecePointerDown?: (square: string, piece: ShogiBoardPiece, e: React.PointerEvent) => void;
    onHandPiecePointerDown?: (owner: Player, pieceType: PieceType, e: React.PointerEvent) => void;

    // === 編集モード用ハンドラ ===
    onPieceTogglePromote?: (
        square: string,
        piece: ShogiBoardPiece,
        event: React.MouseEvent<HTMLButtonElement>,
    ) => void;
    onIncrementHand?: (owner: Player, piece: PieceType) => void;
    onDecrementHand?: (owner: Player, piece: PieceType) => void;
    /** 駒箱に残っている枚数（持ち駒をまだ増やせるか） */
    getBoxRemaining?: (owner: Player, piece: PieceType) => number;

    // === 持ち駒情報（親で事前計算） ===
    topHand: HandInfo;
    bottomHand: HandInfo;

    // === パス権表示（オプション） ===
    passRightsSettings?: PassRightsSettings;
    passRights?: { sente: number; gote: number };
    turn?: Player;
    /** 持ち駒の欄の大きさ（省略時は "normal"） */
    handSize?: "compact" | "medium" | "normal";
    /**
     * 持ち駒の置き場所。"rows" は盤の上下に横長で、"sides" は盤の左右に縦長で置く
     * （上側の持ち駒は盤の左上、下側の持ち駒は盤の右下。実物の駒台と同じ向き）。
     */
    handPlacement?: "rows" | "sides";
    /** 盤の左右の駒台と間を、駒の枠が入る大きさまで詰める（幅も高さも足りないスマートフォンで、マスを大きく残す）。 */
    tightSides?: boolean;
    /** 持ち駒の駒台の空の段で取る高さの基準（対局画面・研究ノートは "outline"）。見た目は同じ */
    handFrame?: HandFrame;
    /** 盤の上下の段で、持ち駒が無くても先後の印を出す（対局者の帯が無い画面で使う）。 */
    markEmptyHandRows?: boolean;
    /** 盤の下に、上の筋のラベルと同じ高さの余白を空ける（省略時は空ける）。 */
    balanceBottomLabelSpace?: boolean;
    /** ヒントとして盤に示す手（対局画面） */
    hintMove?: { from?: string | null; to: string; side?: Player } | null;
    /** マス目の上に重ねる矢印（研究ノートの候補手）。 */
    arrows?: readonly ShogiBoardMark[];
    /** 盤の上に重ねて出すもの（終局の判子など） */
    boardOverlay?: ReactNode;
    /** 盤の中の矢印キーの使い方。棋譜の手送りが矢印を受ける画面では "keyboardOnly" */
    arrowKeys?: "always" | "keyboardOnly";
}

/**
 * PC版盤面コンテンツ（Propsベース）
 *
 * 盤面 + 上下の持ち駒 + パス権表示を描画する。
 * ClockDisplay・手数/手番/反転ボタン・MatchControls は含まない。
 * オフライン（PCBoardSection）・オンライン（online-game-view）で共用する。
 */
export function PCBoardContent({
    readOnly,
    grid,
    flipBoard,
    lastMove,
    selection,
    moveShadow,
    promotionSelection,
    displaySettings,
    isEditModeActive,
    isMatchRunning,
    hideEmptyHandPieces,
    editFromSquare,
    candidateNote,
    onCancelSelection,
    onSquareSelect,
    onPromotionChoice,
    onHandSelect,
    onPiecePointerDown,
    onPieceTogglePromote,
    onHandPiecePointerDown,
    onIncrementHand,
    onDecrementHand,
    getBoxRemaining,
    topHand,
    bottomHand,
    passRightsSettings,
    passRights,
    turn,
    hintMove,
    arrows,
    boardOverlay,
    arrowKeys,
    handSize = "normal",
    handPlacement = "rows",
    tightSides = false,
    handFrame = "muted",
    markEmptyHandRows = false,
    balanceBottomLabelSpace = true,
}: PCBoardContentProps): ReactElement {
    const moveNotation = useMoveDisplayNotation();
    const sides = handPlacement === "sides";
    // 縦の駒台は盤と同じ高さの場所に固定する（駒の数で場所が伸び縮みしないように）。上側の駒は上に、
    // 下側の駒は下に（それぞれ持ち主の近くに）寄せる。幅も空のときから同じだけ取る（盤が横に動かないように）。
    // 駒（マスの 0.8 倍）に、駒の枠と欄の余白・枠線でおよそ 20px。編集中も同じ幅にして、編集の出入りで盤を動かさない。
    const sideZoneClass = tightSides
        ? "w-[calc(var(--shogi-cell-size,48px)*0.8+17px)]"
        : "w-[calc(var(--shogi-cell-size,48px)*0.8+20px)]";
    const topHandBlock = (
        <div
            data-zone={`hand-${topHand.owner}`}
            className={sides ? cn("shrink-0 self-stretch", sideZoneClass) : "w-full"}
        >
            <HandPiecesDisplay
                owner={topHand.owner}
                hand={topHand.hand}
                selectedPiece={selection?.kind === "hand" ? selection.piece : null}
                isActive={topHand.isActive}
                onHandSelect={onHandSelect}
                onPiecePointerDown={
                    isEditModeActive || topHand.isActive ? onHandPiecePointerDown : undefined
                }
                isEditMode={isEditModeActive}
                isMatchRunning={isMatchRunning}
                hideEmptyPieces={hideEmptyHandPieces}
                onIncrement={
                    onIncrementHand ? (piece) => onIncrementHand(topHand.owner, piece) : undefined
                }
                onDecrement={
                    onDecrementHand ? (piece) => onDecrementHand(topHand.owner, piece) : undefined
                }
                getBoxRemaining={
                    getBoxRemaining && ((piece) => getBoxRemaining(topHand.owner, piece))
                }
                flipBoard={flipBoard}
                size={handSize}
                isAI={topHand.isAI}
                vertical={sides}
                verticalAlign="start"
                fitsBoardHeight={tightSides}
                frame={handFrame}
                // outline の画面（対局・研究ノート）では、駒を取ったときに盤や操作が動かないよう、空の段も高さを取る。
                reserveHeight={handFrame === "outline"}
                markEmptyRow={markEmptyHandRows}
            />
            {/* パス権表示（上側プレイヤー） */}
            {passRightsSettings?.enabled &&
                (passRightsSettings.senteInitialCount > 0 ||
                    passRightsSettings.goteInitialCount > 0) &&
                passRights && (
                    <div className="flex justify-end mt-1">
                        <PassRightsDisplay
                            remaining={passRights[topHand.owner]}
                            max={
                                topHand.owner === "sente"
                                    ? passRightsSettings.senteInitialCount
                                    : passRightsSettings.goteInitialCount
                            }
                            isActive={turn === topHand.owner}
                            compact
                        />
                    </div>
                )}
        </div>
    );

    const board = (
        <ShogiBoard
            readOnly={readOnly}
            grid={grid}
            selectedSquare={
                isEditModeActive && editFromSquare
                    ? editFromSquare
                    : selection?.kind === "square"
                      ? selection.square
                      : null
            }
            lastMove={
                displaySettings.highlightLastMove && lastMove
                    ? {
                          from: lastMove.from ?? undefined,
                          to: lastMove.to,
                      }
                    : undefined
            }
            promotionSquare={promotionSelection?.to ?? null}
            onCancelSelection={onCancelSelection}
            onSelect={onSquareSelect}
            onPromotionChoice={onPromotionChoice}
            flipBoard={flipBoard}
            balanceBottomLabelSpace={balanceBottomLabelSpace}
            onPiecePointerDown={onPiecePointerDown}
            onPieceTogglePromote={isEditModeActive ? onPieceTogglePromote : undefined}
            isDraggable={onPiecePointerDown !== undefined}
            isEditing={isEditModeActive}
            arrowKeys={arrowKeys}
            squareNotation={displaySettings.squareNotation}
            moveNotation={moveNotation}
            showBoardLabels={displaySettings.showBoardLabels}
            moveShadow={isEditModeActive ? null : moveShadow}
            showMoveTargets={displaySettings.showMoveTargets}
            hintMove={hintMove}
            arrows={arrows}
            overlay={
                <>
                    {boardOverlay}
                    <BoardNote text={candidateNote} />
                </>
            }
        />
    );

    const bottomHandBlock = (
        <div
            data-zone={`hand-${bottomHand.owner}`}
            className={sides ? cn("shrink-0 self-stretch", sideZoneClass) : "w-full"}
        >
            <HandPiecesDisplay
                owner={bottomHand.owner}
                hand={bottomHand.hand}
                selectedPiece={selection?.kind === "hand" ? selection.piece : null}
                isActive={bottomHand.isActive}
                onHandSelect={onHandSelect}
                onPiecePointerDown={
                    isEditModeActive || bottomHand.isActive ? onHandPiecePointerDown : undefined
                }
                isEditMode={isEditModeActive}
                isMatchRunning={isMatchRunning}
                hideEmptyPieces={hideEmptyHandPieces}
                onIncrement={
                    onIncrementHand
                        ? (piece) => onIncrementHand(bottomHand.owner, piece)
                        : undefined
                }
                onDecrement={
                    onDecrementHand
                        ? (piece) => onDecrementHand(bottomHand.owner, piece)
                        : undefined
                }
                getBoxRemaining={
                    getBoxRemaining && ((piece) => getBoxRemaining(bottomHand.owner, piece))
                }
                flipBoard={flipBoard}
                size={handSize}
                isAI={bottomHand.isAI}
                vertical={sides}
                verticalAlign="end"
                fitsBoardHeight={tightSides}
                frame={handFrame}
                reserveHeight={handFrame === "outline"}
                markEmptyRow={markEmptyHandRows}
            />
            {/* パス権表示（下側プレイヤー） */}
            {passRightsSettings?.enabled &&
                (passRightsSettings.senteInitialCount > 0 ||
                    passRightsSettings.goteInitialCount > 0) &&
                passRights && (
                    <div className="flex justify-start mt-1">
                        <PassRightsDisplay
                            remaining={passRights[bottomHand.owner]}
                            max={
                                bottomHand.owner === "sente"
                                    ? passRightsSettings.senteInitialCount
                                    : passRightsSettings.goteInitialCount
                            }
                            isActive={turn === bottomHand.owner}
                            compact
                        />
                    </div>
                )}
        </div>
    );

    if (sides) {
        return (
            <div className="flex flex-col items-center">
                <div className={cn("flex items-stretch", tightSides ? "gap-1" : "gap-2")}>
                    {topHandBlock}
                    {board}
                    {bottomHandBlock}
                </div>
            </div>
        );
    }
    return (
        <>
            {topHandBlock}
            {board}
            {bottomHandBlock}
        </>
    );
}
