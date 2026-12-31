import type { LastMove, PieceType, Player, PositionState, Square } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import type { ReactElement, ReactNode, RefObject } from "react";
import type { ShogiBoardCell, ShogiBoardMoveShadow, ShogiBoardPiece } from "../../shogi-board";
import { ShogiBoard } from "../../shogi-board";
import type { ShogiBoardMark } from "../../shogi-board-arrows";
import { useMobileCellSize } from "../hooks/useMobileCellSize";
import { useMoveDisplayNotation } from "../hooks/useMoveNotation";
import type { DisplaySettings, PassRightsSettings, PromotionSelection } from "../types";
import { remainingInBox } from "../utils/pieceBox";
import { BoardNote } from "./BoardNote";
import { type HandFrame, HandPiecesDisplay } from "./HandPiecesDisplay";
import { PassRightsDisplay } from "./PassRightsDisplay";

type Selection = { kind: "square"; square: string } | { kind: "hand"; piece: PieceType };

export type HandInfo = {
    owner: Player;
    hand: PositionState["hands"]["sente"] | PositionState["hands"]["gote"];
    isActive: boolean;
    isAI: boolean;
};

interface MobileBoardSectionProps {
    readOnly?: boolean;
    // === 盤面データ（変更頻度: 低） ===
    grid: ShogiBoardCell[][];
    position: PositionState;
    flipBoard: boolean;

    // === ハイライト（変更頻度: 中） ===
    lastMove?: LastMove;
    selection: Selection | null;
    /** 選んでいる駒の影（マウスを乗せた行き先に出す）。出さないときは省く */
    moveShadow?: ShogiBoardMoveShadow | null;
    promotionSelection: PromotionSelection | null;

    // === 表示設定（変更頻度: 低） ===
    displaySettings: Pick<
        DisplaySettings,
        "highlightLastMove" | "showMoveTargets" | "squareNotation" | "showBoardLabels"
    >;

    // === 編集状態 ===
    // 親で事前計算: isEditMode && !isMatchRunning
    isEditModeActive: boolean;
    /** 対局中かどうか（持ち駒表示の制御に使用） */
    isMatchRunning: boolean;
    /** 0枚の駒を隠すか（対局中・一時停止時に使用） */
    hideEmptyHandPieces: boolean;
    editFromSquare: Square | null;
    candidateNote: string | null;

    // === イベントハンドラ（メモ化必須） ===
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

    // === 持ち駒情報（親で事前計算） ===
    topHand: HandInfo;
    bottomHand: HandInfo;

    // === Ref / その他 ===
    boardSectionRef: RefObject<HTMLDivElement | null>;
    isDraggingPiece: boolean;

    // === パス権表示（オプション） ===
    /** パス権設定 */
    passRightsSettings?: PassRightsSettings;
    /** 現在のパス権状態 */
    passRights?: { sente: number; gote: number };
    /** 現在の手番 */
    turn?: Player;
    /** ヒントとして盤に示す手（対局画面） */
    hintMove?: { from?: string | null; to: string; side?: Player } | null;
    /** マス目の上に重ねる矢印（研究ノートの候補手）。 */
    arrows?: readonly ShogiBoardMark[];
    /** 盤の上に重ねて出すもの（終局の判子など） */
    boardOverlay?: ReactNode;
    /** 盤の中の矢印キーの使い方。棋譜の手送りが矢印を受ける画面では "keyboardOnly" */
    arrowKeys?: "always" | "keyboardOnly";
    /** 親の幅から決めるときのマスの下限（px）。親の幅がこれより狭いと盤ははみ出す。 */
    minCellSize?: number;
    /** 持ち駒の駒台の空の段で取る高さの基準（対局画面・研究ノートは "outline"）。見た目は同じ */
    handFrame?: HandFrame;
    /**
     * 盤と持ち駒の間を詰める (盤の下の見えない筋の行を出さず、持ち駒の段を駒のある段の高さにする)。
     * 盤の下の操作を上へ寄せたい画面 (棋譜を見るだけの画面) で使う。
     */
    compactVertical?: boolean;
    /** 盤の下に、上の筋のラベルと同じ高さの余白を空ける（省略時は `compactVertical` でなければ空ける）。 */
    balanceBottomLabelSpace?: boolean;
}

/**
 * モバイル用盤面セクション
 * useMobileCellSize()を内部で呼び、CSS変数を設定
 */
export function MobileBoardSection({
    readOnly,
    grid,
    position,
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
    topHand,
    bottomHand,
    boardSectionRef,
    isDraggingPiece,
    passRightsSettings,
    passRights,
    turn,
    hintMove,
    arrows,
    boardOverlay,
    arrowKeys,
    minCellSize,
    handFrame = "muted",
    compactVertical = false,
    balanceBottomLabelSpace = !compactVertical,
}: MobileBoardSectionProps): ReactElement {
    const moveNotation = useMoveDisplayNotation();
    const cellSize = useMobileCellSize(boardSectionRef, minCellSize);
    // 持っていない駒を出さないとき、持ち駒が 1 枚も無い段は中身が無くなる。駒を取った・打ったときに
    // 盤が上下に動かないよう、空の段も高さを取る。
    const reserveHandHeight =
        (hideEmptyHandPieces || handFrame === "outline") && (compactVertical ? "fit" : true);

    return (
        <div
            ref={boardSectionRef}
            className={cn(
                "relative flex w-fit max-w-full flex-col",
                !compactVertical && "gap-1",
                isDraggingPiece && "touch-none",
            )}
            style={
                {
                    "--shogi-cell-size": `${cellSize}px`,
                } as React.CSSProperties
            }
        >
            {/* 上側の持ち駒 */}
            <div data-zone={`hand-${topHand.owner}`}>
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
                        onIncrementHand
                            ? (piece) => onIncrementHand(topHand.owner, piece)
                            : undefined
                    }
                    onDecrement={
                        onDecrementHand
                            ? (piece) => onDecrementHand(topHand.owner, piece)
                            : undefined
                    }
                    getBoxRemaining={(piece) => remainingInBox(position, topHand.owner, piece)}
                    flipBoard={flipBoard}
                    size="medium"
                    isAI={topHand.isAI}
                    frame={handFrame}
                    reserveHeight={reserveHandHeight}
                />
                {/* パス権表示（上側プレイヤー） */}
                {passRightsSettings?.enabled &&
                    (passRightsSettings.senteInitialCount > 0 ||
                        passRightsSettings.goteInitialCount > 0) &&
                    passRights && (
                        <div className="flex justify-end mt-0.5">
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

            {/* 盤面 */}
            <ShogiBoard
                readOnly={readOnly}
                balanceBottomLabelSpace={balanceBottomLabelSpace}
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

            {/* 下側の持ち駒 */}
            <div data-zone={`hand-${bottomHand.owner}`}>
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
                    getBoxRemaining={(piece) => remainingInBox(position, bottomHand.owner, piece)}
                    flipBoard={flipBoard}
                    size="medium"
                    isAI={bottomHand.isAI}
                    frame={handFrame}
                    reserveHeight={reserveHandHeight}
                />
                {/* パス権表示（下側プレイヤー） */}
                {passRightsSettings?.enabled &&
                    (passRightsSettings.senteInitialCount > 0 ||
                        passRightsSettings.goteInitialCount > 0) &&
                    passRights && (
                        <div className="flex justify-start mt-0.5">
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
        </div>
    );
}
