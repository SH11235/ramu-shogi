import type { PieceType } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { CSSProperties, KeyboardEvent, ReactElement, ReactNode } from "react";
import { useRef, useState } from "react";
import { type BoardPattern, useBoardPatternContext } from "./board-appearance";
import { type ShogiBoardArrow, ShogiBoardArrows } from "./shogi-board-arrows";
import type { SquareNotation } from "./shogi-match/types";
import { getPieceImagePath, isPromotable, PIECE_LABELS } from "./shogi-match/utils/constants";
import { formatSquare, getBoardLabels } from "./shogi-match/utils/coordinateFormat";

type ShogiBoardOwner = "sente" | "gote";

/**
 * `--shogi-cell-size` を指定しないときのマスの大きさ（px）。Tailwind のクラスは文字列のまま書く必要が
 * あるので、`var(--shogi-cell-size,48px)` の 48 は各所に直接書く（apps/web の shogi-cell-size.test.ts で値をそろえる）。
 */
export const DEFAULT_SHOGI_CELL_SIZE = 48;

/**
 * 影を出すマスに付けるクラス。疑似要素に、盤のルートで渡した駒の画像（CSS 変数）を敷き、
 * `:hover` のときだけ半透明で見せる。
 */
const MOVE_SHADOW_CLASS =
    "after:pointer-events-none after:absolute after:inset-[5%] after:bg-contain after:bg-center after:bg-no-repeat after:opacity-0 after:content-[''] after:[background-image:var(--shogi-move-shadow-image)] [@media(hover:hover)]:hover:after:opacity-45";

export interface ShogiBoardPiece {
    owner: ShogiBoardOwner;
    type: PieceType;
    promoted?: boolean;
}

export interface ShogiBoardCell {
    id: string;
    piece: ShogiBoardPiece | null;
}

/** 選んでいる駒の「影」。マウスを乗せた行き先のマスに、この駒を半透明で出す。 */
export interface ShogiBoardMoveShadow {
    /** 影として出す駒（いま選んでいる駒） */
    piece: ShogiBoardPiece;
    /** 影を出すマス（合法な行き先） */
    targets: ReadonlySet<string>;
}

interface ShogiBoardProps {
    grid: ShogiBoardCell[][];
    readOnly?: boolean;
    selectedSquare?: string | null;
    lastMove?: { from?: string | null; to?: string | null };
    promotionSquare?: string | null;
    onCancelSelection?: () => void;
    onSelect?: (square: string, shiftKey?: boolean) => void;
    onPromotionChoice?: (promote: boolean) => void;
    /** 盤面を反転表示するか（後手視点）。駒の向きと筋・段の表示だけを変え、grid の並びは呼び出し側が反転して渡す */
    flipBoard?: boolean;
    /** 駒の PointerDown イベント（DnD 用） */
    onPiecePointerDown?: (
        square: string,
        piece: ShogiBoardPiece,
        event: React.PointerEvent,
    ) => void;
    /** 盤上の成/不成トグル（編集モード用） */
    onPieceTogglePromote?: (
        square: string,
        piece: ShogiBoardPiece,
        event: React.MouseEvent<HTMLButtonElement>,
    ) => void;
    /** ドラッグ操作を有効にするか（trueの場合、タッチスクロールを防止） */
    isDraggable?: boolean;
    /** マス内座標表示形式 */
    squareNotation?: SquareNotation;
    /** 盤外ラベル（筋・段）を表示するか */
    showBoardLabels?: boolean;
    reserveBoardLabelSpace?: boolean;
    /**
     * 上の筋のラベルと同じ高さを盤の下にも空け、盤を上下の中央に置く。下にすぐ駒台を置いて高さを
     * 詰めたい画面では false にする。
     */
    balanceBottomLabelSpace?: boolean;
    /**
     * 選んでいる駒の影。行き先のマスにマウスを乗せたときだけ、CSS の `:hover` で出す
     * （マウスの動きを JavaScript で追わないので、動かしても再描画は起きない）。
     * ホバーできない端末（タッチ）では出ない。
     */
    moveShadow?: ShogiBoardMoveShadow | null;
    /** ヒントとして示す手（動かす駒のマスと行き先。打つ手は行き先だけ）。枠で示す。 */
    hintMove?: { from?: string | null; to: string; side?: ShogiBoardOwner } | null;
    /** マス目の上に重ねる矢印（候補手など）。 */
    arrows?: readonly ShogiBoardArrow[];
    /** 盤の上に重ねて出すもの（終局の判子など）。盤の枠いっぱいの位置の基準で置く */
    overlay?: ReactNode;
    /** マス目の模様。省略時は BoardPatternProvider の値（アプリの設定） */
    pattern?: BoardPattern;
}

/**
 * 将棋盤コンポーネント
 */
export function ShogiBoard({
    grid,
    readOnly = false,
    selectedSquare,
    lastMove,
    promotionSquare,
    onCancelSelection,
    onSelect,
    onPromotionChoice,
    flipBoard = false,
    onPiecePointerDown,
    onPieceTogglePromote,
    isDraggable = false,
    squareNotation = "none",
    showBoardLabels = false,
    reserveBoardLabelSpace = true,
    balanceBottomLabelSpace = true,
    moveShadow = null,
    hintMove = null,
    arrows,
    overlay,
    pattern,
}: ShogiBoardProps): ReactElement {
    const contextPattern = useBoardPatternContext();
    const boardPattern = pattern ?? contextPattern;
    const lastPointerTypeRef = useRef<"mouse" | "touch" | "pen" | null>(null);
    const { files, ranks } = getBoardLabels(flipBoard);
    const hasLabelSpace = reserveBoardLabelSpace || showBoardLabels;

    // 成り選択が出ている間は、次に押すのは成・不成なので影は出さない
    const shadow = moveShadow && !promotionSquare ? moveShadow : null;
    const shadowStyle = shadow
        ? ({
              "--shogi-move-shadow-image": `url("${getPieceImagePath(
                  shadow.piece.owner,
                  shadow.piece.type,
                  shadow.piece.promoted,
              )}")`,
          } as CSSProperties)
        : undefined;
    // 盤上の駒と同じ規則で、相手側の駒は逆さにする
    const isShadowUpsideDown = shadow
        ? flipBoard
            ? shadow.piece.owner === "sente"
            : shadow.piece.owner === "gote"
        : false;

    const boardRef = useRef<HTMLDivElement>(null);
    const [focusedSquare, setFocusedSquare] = useState<string>();
    const tabStop = focusedSquare ?? grid[0]?.[0]?.id;

    function focusSquare(id: string) {
        boardRef.current?.querySelector<HTMLButtonElement>(`[data-square="${id}"]`)?.focus();
    }

    function moveFocus(event: KeyboardEvent<HTMLButtonElement>, row: number, column: number) {
        if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        switch (event.key) {
            case "ArrowUp":
                row--;
                break;
            case "ArrowDown":
                row++;
                break;
            case "ArrowLeft":
                column--;
                break;
            case "ArrowRight":
                column++;
                break;
            default:
                return;
        }
        event.preventDefault();
        event.stopPropagation();
        const target = grid[row]?.[column];
        if (target) focusSquare(target.id);
    }
    function cancelOnEscape(event: KeyboardEvent<HTMLButtonElement>) {
        if (event.key !== "Escape") return;
        if (onCancelSelection) {
            onCancelSelection();
        } else if (
            selectedSquare &&
            (promotionSquare || selectedSquare === event.currentTarget.dataset.square)
        ) {
            // 対局中は成り選択を開いたまま元のマスを選ぶと、着手せずに選択を解除する。
            onSelect?.(selectedSquare, false);
        } else {
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        if (promotionSquare && !event.currentTarget.dataset.square) {
            focusSquare(selectedSquare ?? promotionSquare);
        }
    }

    return (
        <div
            ref={boardRef}
            data-board-cancels-escape={onCancelSelection ? "" : undefined}
            className="relative inline-block"
            style={shadowStyle}
        >
            {/* 盤外ラベル: 筋（上） */}
            <div
                className={cn(
                    "grid grid-cols-9 py-0.5 text-center text-[11px] font-semibold text-muted-foreground ml-[1.25em] mr-[1.25em]",
                    showBoardLabels ? "visible" : "invisible",
                    !hasLabelSpace && "hidden",
                )}
            >
                {files.map((label) => (
                    <span key={label}>{label}</span>
                ))}
            </div>
            <div className={cn("flex", !hasLabelSpace && "justify-center")}>
                {/* 左パディング - 右ラベルと対称のスペース確保 */}
                <div
                    className={cn(
                        "px-0.5 flex flex-col justify-around text-[11px]",
                        !hasLabelSpace && "hidden",
                    )}
                    aria-hidden="true"
                >
                    {ranks.map((label) => (
                        <span key={`left-${label}`} className="invisible">
                            {label}
                        </span>
                    ))}
                </div>
                {/* 角は直角にする。丸めると、隅のマスの駒が角で欠ける。外周は outline を足して内側の線より太く見せる。
                    列の幅は --shogi-cell-size を上限にし、置き場が狭ければ 9 列そろって縮める。マスは列の幅に合わせる
                    （マスの幅を固定すると、縮んだ列より広いマスが隣の列に重なり、隣のマスの地が縦の線を隠す）。 */}
                <div className="relative grid min-w-0 grid-cols-[repeat(9,minmax(0,var(--shogi-cell-size,48px)))] border-l border-t border-shogi-border outline outline-1 outline-shogi-border">
                    {grid.map((row, rowIndex) =>
                        row.map((cell, columnIndex) => {
                            const isSelected = selectedSquare === cell.id;
                            const isLastMoveTo = cell.id === lastMove?.to;
                            const isLastMoveFrom =
                                cell.id === lastMove?.from && lastMove?.from !== null;
                            const isPromotionSquare = promotionSquare === cell.id;
                            const canPromoteHere =
                                !readOnly &&
                                cell.piece &&
                                !cell.piece.promoted &&
                                isPromotable(cell.piece.type);
                            const isShadowTarget = shadow?.targets.has(cell.id) ?? false;
                            const isHintTo = hintMove?.to === cell.id;
                            const isHintFrom = hintMove?.from === cell.id;

                            // 背景色: ハイライト時は上書き、通常時は設定の模様（市松 / 無地）
                            const isHighlighted = isLastMoveTo || isLastMoveFrom || isSelected;
                            const baseTone =
                                boardPattern === "plain" || (rowIndex + columnIndex) % 2 === 0
                                    ? "bg-shogi-cell-light"
                                    : "bg-shogi-cell-dark";

                            return (
                                <div
                                    key={cell.id}
                                    className="relative aspect-square w-full border-b border-r border-shogi-border"
                                >
                                    {(isHintTo || isHintFrom) && (
                                        <span
                                            aria-hidden
                                            data-hint={isHintTo ? "to" : "from"}
                                            className={cn(
                                                "pointer-events-none absolute inset-0 z-10 rounded-sm",
                                                // 色は指す側の色（先手 = 朱、後手 = 藍）。
                                                hintMove?.side === "sente"
                                                    ? isHintTo
                                                        ? "bg-wafuu-shu/20 ring-[3px] ring-inset ring-wafuu-shu"
                                                        : "border-2 border-dashed border-wafuu-shu"
                                                    : isHintTo
                                                      ? "bg-wafuu-ai/25 ring-[3px] ring-inset ring-wafuu-ai"
                                                      : "border-2 border-dashed border-wafuu-ai",
                                            )}
                                        />
                                    )}
                                    <button
                                        type="button"
                                        disabled={readOnly}
                                        data-square={cell.id}
                                        tabIndex={cell.id === tabStop ? 0 : -1}
                                        onFocus={() => setFocusedSquare(cell.id)}
                                        data-move-shadow={isShadowTarget ? "" : undefined}
                                        onPointerDown={(e) => {
                                            lastPointerTypeRef.current = e.pointerType;
                                            if (cell.piece && onPiecePointerDown) {
                                                // タッチ操作時のみpreventDefault（マウスクリックのフォーカス処理は維持）
                                                if (e.pointerType === "touch") {
                                                    e.preventDefault();
                                                }
                                                onPiecePointerDown(cell.id, cell.piece, e);
                                            }
                                        }}
                                        onDoubleClick={(e) => {
                                            if (cell.piece && onPieceTogglePromote) {
                                                e.preventDefault();
                                                e.stopPropagation();
                                                onPieceTogglePromote(cell.id, cell.piece, e);
                                            }
                                        }}
                                        onContextMenu={(e) => {
                                            if (!cell.piece || !onPieceTogglePromote) return;
                                            e.preventDefault();
                                            e.stopPropagation();
                                            if (lastPointerTypeRef.current === "touch") return;
                                            onPieceTogglePromote(cell.id, cell.piece, e);
                                        }}
                                        onClick={(e) => onSelect?.(cell.id, e.shiftKey)}
                                        onKeyDown={(e) => {
                                            if (e.key === "Enter" && e.shiftKey) {
                                                // Shift+Enter で即座に成る
                                                e.preventDefault();
                                                onSelect?.(cell.id, true);
                                            } else {
                                                moveFocus(e, rowIndex, columnIndex);
                                                cancelOnEscape(e);
                                            }
                                        }}
                                        aria-label={
                                            cell.piece
                                                ? t("match.board.occupiedCellLabel", {
                                                      square: cell.id,
                                                      side: t(
                                                          cell.piece.owner === "sente"
                                                              ? "common.senteLabel"
                                                              : "common.goteLabel",
                                                      ),
                                                      piece:
                                                          PIECE_LABELS[cell.piece.type] ??
                                                          cell.piece.type,
                                                      state: cell.piece.promoted
                                                          ? "promoted"
                                                          : "normal",
                                                      promotion: canPromoteHere
                                                          ? "available"
                                                          : "unavailable",
                                                  })
                                                : t("match.board.emptyCellLabel", {
                                                      square: cell.id,
                                                  })
                                        }
                                        className={cn(
                                            "absolute inset-0 overflow-hidden text-base font-semibold transition-all duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-wafuu-shu/70",
                                            "hover:ring-2 hover:ring-inset hover:ring-shogi-border",
                                            // タッチ選択・長押しメニュー防止
                                            "select-none [-webkit-touch-callout:none]",
                                            // ドラッグ可能時はスクロールも防止
                                            isDraggable ? "touch-none" : "touch-manipulation",
                                            // 背景色: ハイライト時は専用色、通常時はチェッカーパターン
                                            !isHighlighted && baseTone,
                                            // 移動先ハイライト - 濃い金色
                                            isLastMoveTo &&
                                                !isSelected &&
                                                "bg-shogi-last-move-to ring-2 ring-inset ring-shogi-last-move-to-ring",
                                            // 移動元ハイライト - 薄い金色（痕跡）
                                            isLastMoveFrom &&
                                                !isSelected &&
                                                "bg-shogi-last-move-from ring-1 ring-inset ring-shogi-last-move-from-ring",
                                            // 選択中 - リング + 薄い金色背景
                                            isSelected &&
                                                "bg-wafuu-kin ring-[3px] ring-inset ring-wafuu-shu",
                                            // 選んでいる駒の影（行き先のマスだけ。ホバーできる端末のみ）
                                            isShadowTarget && MOVE_SHADOW_CLASS,
                                            isShadowTarget &&
                                                isShadowUpsideDown &&
                                                "after:rotate-180",
                                        )}
                                    >
                                        {cell.piece ? (
                                            <span
                                                className={cn(
                                                    "relative flex h-full w-full items-center justify-center",
                                                    flipBoard
                                                        ? cell.piece.owner === "sente" &&
                                                              "-rotate-180"
                                                        : cell.piece.owner === "gote" &&
                                                              "-rotate-180",
                                                )}
                                            >
                                                <img
                                                    src={
                                                        getPieceImagePath(
                                                            cell.piece.owner,
                                                            cell.piece.type,
                                                            cell.piece.promoted,
                                                        ) ?? ""
                                                    }
                                                    alt={t("match.board.pieceAlt", {
                                                        side: t(
                                                            cell.piece.owner === "sente"
                                                                ? "common.senteLabel"
                                                                : "common.goteLabel",
                                                        ),
                                                        piece:
                                                            PIECE_LABELS[cell.piece.type] ??
                                                            cell.piece.type,
                                                        state: cell.piece.promoted
                                                            ? "promoted"
                                                            : "normal",
                                                    })}
                                                    className="h-[90%] w-[90%] object-contain drop-shadow-piece"
                                                    draggable={false}
                                                />
                                            </span>
                                        ) : null}
                                        {squareNotation !== "none" && (
                                            <span className="pointer-events-none absolute left-1 top-1 text-[9px] font-medium text-shogi-coord-text">
                                                {formatSquare(cell.id, squareNotation)}
                                            </span>
                                        )}
                                    </button>
                                    {isPromotionSquare && onPromotionChoice && (
                                        <div
                                            // 行き先のマスの外（盤の内側へ寄せた上か下）に、マス 3 つ分の幅で左右に
                                            // 並べる。行き先の駒を隠さず、指で押し分けられる大きさにする。
                                            className={cn(
                                                "absolute z-20 flex h-[150%] w-[300%] gap-1.5 p-1",
                                                columnIndex === 0
                                                    ? "left-0"
                                                    : columnIndex === 8
                                                      ? "right-0"
                                                      : "-left-full",
                                                rowIndex <= 4 ? "top-full" : "bottom-full",
                                            )}
                                            role="dialog"
                                            aria-label={t("match.board.promotionDialogLabel")}
                                            aria-live="assertive"
                                        >
                                            <button
                                                type="button"
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    onPromotionChoice(true);
                                                }}
                                                onKeyDown={(e) => {
                                                    if (e.key === "Enter" || e.key === " ") {
                                                        e.preventDefault();
                                                        e.stopPropagation();
                                                        focusSquare(cell.id);
                                                        onPromotionChoice(true);
                                                    } else {
                                                        cancelOnEscape(e);
                                                    }
                                                }}
                                                aria-label={t("match.board.promoteButton")}
                                                className="flex-1 rounded-md border-2 border-wafuu-sumi bg-wafuu-kin text-[15px] font-bold text-wafuu-sumi shadow-md transition-transform hover:scale-105 active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                                            >
                                                {t("match.board.promoteShortButton")}
                                            </button>
                                            <button
                                                type="button"
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    onPromotionChoice(false);
                                                }}
                                                onKeyDown={(e) => {
                                                    if (e.key === "Enter" || e.key === " ") {
                                                        e.preventDefault();
                                                        e.stopPropagation();
                                                        focusSquare(cell.id);
                                                        onPromotionChoice(false);
                                                    } else {
                                                        cancelOnEscape(e);
                                                    }
                                                }}
                                                aria-label={t("match.board.declinePromotionButton")}
                                                className="flex-1 rounded-md border-2 border-wafuu-sumi bg-background text-[15px] font-bold text-wafuu-sumi shadow-md transition-transform hover:scale-105 active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                                            >
                                                {t("match.board.declinePromotionShortButton")}
                                            </button>
                                        </div>
                                    )}
                                </div>
                            );
                        }),
                    )}
                    {arrows && arrows.length > 0 && (
                        <ShogiBoardArrows arrows={arrows} flipBoard={flipBoard} />
                    )}
                </div>
                {/* 盤外ラベル: 段（右） */}
                <div
                    className={cn(
                        "flex flex-col justify-around px-0.5 text-[11px] font-semibold text-muted-foreground",
                        showBoardLabels ? "visible" : "invisible",
                        !hasLabelSpace && "hidden",
                    )}
                >
                    {ranks.map((label) => (
                        <span key={label}>{label}</span>
                    ))}
                </div>
            </div>
            {/* 下パディング - 上ラベルと対称のスペース確保 */}
            <div
                className={cn(
                    "grid grid-cols-9 py-0.5 text-center text-[11px] ml-[1.25em] mr-[1.25em]",
                    (!hasLabelSpace || !balanceBottomLabelSpace) && "hidden",
                )}
                aria-hidden="true"
            >
                {files.map((label) => (
                    <span key={`bottom-${label}`} className="invisible">
                        {label}
                    </span>
                ))}
            </div>
            {overlay}
        </div>
    );
}
