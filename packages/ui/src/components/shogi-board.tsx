import { numericSquare, type PieceType } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { CSSProperties, KeyboardEvent, ReactElement, ReactNode } from "react";
import { useRef, useState } from "react";
import { type BoardPattern, useBoardPatternContext } from "./board-appearance";
import { ShogiBoardArrows, type ShogiBoardMark } from "./shogi-board-arrows";
import type { MoveDisplayNotation } from "./shogi-match/moveDisplayNotation";
import type { SquareNotation } from "./shogi-match/types";
import { getPieceImagePath, isPromotable, PIECE_LABELS } from "./shogi-match/utils/constants";
import { formatSquare, getBoardLabels } from "./shogi-match/utils/coordinateFormat";

type ShogiBoardOwner = "sente" | "gote";

// 盤の余白は従来の 11px の文字で取り、広い画面では文字だけを大きくする。
function BoardCoordinateLabel({ label }: { label: string }): ReactElement {
    return (
        <span className="relative">
            <span aria-hidden="true" className="invisible">
                {label}
            </span>
            <span className="absolute inset-0 flex items-center justify-center text-wafuu-sumi-light lg:text-board-coordinate">
                {label}
            </span>
        </span>
    );
}

/**
 * `--shogi-cell-size` を指定しないときのマスの大きさ（px）。Tailwind のクラスは文字列のまま書く必要が
 * あるので、`var(--shogi-cell-size,48px)` の 48 は各所に直接書く（apps/web の shogi-cell-size.test.ts で値をそろえる）。
 */
export const DEFAULT_SHOGI_CELL_SIZE = 48;

/**
 * 影を出すマスに付けるクラス。疑似要素に、盤のルートで渡した駒の画像（CSS 変数）を敷き、
 * `:hover` のときだけ半透明で見せる。行き先の印はボタンの後ろの兄弟なので、`peer-hover` で隠す。
 */
const MOVE_SHADOW_CLASS =
    "after:pointer-events-none after:absolute after:inset-[5%] after:bg-contain after:bg-center after:bg-no-repeat after:opacity-0 after:content-[''] after:[background-image:var(--shogi-move-shadow-image)] [@media(hover:hover)]:hover:after:opacity-45";

/** 取れる駒のあるマスの四隅に置く鉤の位置と、残す 2 辺 */
const CAPTURE_CORNER_CLASSES = [
    "left-[6%] top-[6%] border-l-[3px] border-t-[3px]",
    "right-[6%] top-[6%] border-r-[3px] border-t-[3px]",
    "bottom-[6%] left-[6%] border-b-[3px] border-l-[3px]",
    "bottom-[6%] right-[6%] border-b-[3px] border-r-[3px]",
] as const;

export interface ShogiBoardPiece {
    owner: ShogiBoardOwner;
    type: PieceType;
    promoted?: boolean;
}

export interface ShogiBoardCell {
    id: string;
    piece: ShogiBoardPiece | null;
}

/** 選んでいる駒の行き先。行き先のマスすべてに印を出し、マウスを乗せたマスにはこの駒を半透明で出す。 */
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
    moveNotation?: MoveDisplayNotation;
    /** 盤外ラベル（筋・段）を表示するか */
    showBoardLabels?: boolean;
    reserveBoardLabelSpace?: boolean;
    /**
     * 上の筋のラベルと同じ高さを盤の下にも空け、盤を上下の中央に置く。下にすぐ駒台を置いて高さを
     * 詰めたい画面では false にする。
     */
    balanceBottomLabelSpace?: boolean;
    /**
     * 選んでいる駒の行き先。空いたマスに点、駒のあるマスに四隅の鉤を出す（タッチ端末でも出る）。
     * 駒の影は行き先のマスにマウスを乗せたときだけ、CSS の `:hover` で出す
     * （マウスの動きを JavaScript で追わないので、動かしても再描画は起きない）。
     */
    moveShadow?: ShogiBoardMoveShadow | null;
    /** 行き先の印（点・四隅の鉤）を出すか。切っても、マウスを乗せたときの駒の影は出す */
    showMoveTargets?: boolean;
    /** ヒントとして示す手（動かす駒のマスと行き先。打つ手は行き先だけ）。枠で示す。 */
    hintMove?: { from?: string | null; to: string; side?: ShogiBoardOwner } | null;
    /** マス目の上に重ねる矢印と印（候補手・指した手の判定など）。 */
    arrows?: readonly ShogiBoardMark[];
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
    moveNotation = "japanese",
    showBoardLabels = false,
    reserveBoardLabelSpace = true,
    balanceBottomLabelSpace = true,
    moveShadow = null,
    showMoveTargets = true,
    hintMove = null,
    arrows,
    overlay,
    pattern,
}: ShogiBoardProps): ReactElement {
    const contextPattern = useBoardPatternContext();
    const boardPattern = pattern ?? contextPattern;
    const lastPointerTypeRef = useRef<"mouse" | "touch" | "pen" | null>(null);
    const { files, ranks } = getBoardLabels(flipBoard, moveNotation);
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
                    "grid grid-cols-9 py-0.5 text-center text-[11px] font-semibold ml-[1.25em] mr-[1.25em]",
                    showBoardLabels ? "visible" : "invisible",
                    !hasLabelSpace && "hidden",
                )}
            >
                {files.map((label) => (
                    <BoardCoordinateLabel key={label} label={label} />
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
                                                      square:
                                                          moveNotation === "western"
                                                              ? numericSquare(cell.id)
                                                              : cell.id,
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
                                                      square:
                                                          moveNotation === "western"
                                                              ? numericSquare(cell.id)
                                                              : cell.id,
                                                  })
                                        }
                                        className={cn(
                                            "peer absolute inset-0 overflow-hidden text-base font-semibold transition-all duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-wafuu-shu/70",
                                            // 選んだマスの太い枠を、マウスが乗っている間も細い枠で上書きしない
                                            !isSelected &&
                                                "hover:ring-2 hover:ring-inset hover:ring-shogi-border",
                                            // タッチ選択・長押しメニュー防止
                                            "select-none [-webkit-touch-callout:none]",
                                            // ドラッグ可能時はスクロールも防止
                                            isDraggable ? "touch-none" : "touch-manipulation",
                                            // 背景色: ハイライト時は専用色、通常時はチェッカーパターン
                                            !isHighlighted && baseTone,
                                            isLastMoveTo && !isSelected && "bg-shogi-last-move-to",
                                            isLastMoveFrom &&
                                                !isSelected &&
                                                "bg-shogi-last-move-from",
                                            // 金の地は榧とほぼ同じ明るさなので、選んだことは暗い金の太い枠で示す
                                            isSelected &&
                                                "bg-wafuu-kin ring-4 ring-inset ring-shogi-selected-ring",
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
                                            <span
                                                className={cn(
                                                    "pointer-events-none absolute left-1 top-1 text-[9px] font-medium",
                                                    // 移動先の濃い金は座標の文字色と同じ明るさなので、墨で書く
                                                    isLastMoveTo
                                                        ? "text-wafuu-sumi"
                                                        : "text-shogi-coord-text",
                                                )}
                                            >
                                                {formatSquare(cell.id, squareNotation)}
                                            </span>
                                        )}
                                    </button>
                                    {isShadowTarget && showMoveTargets && (
                                        <span
                                            aria-hidden
                                            data-move-target={cell.piece ? "capture" : "empty"}
                                            className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center [@media(hover:hover)]:peer-hover:opacity-0"
                                        >
                                            {cell.piece ? (
                                                CAPTURE_CORNER_CLASSES.map((corner) => (
                                                    <span
                                                        key={corner}
                                                        className={cn(
                                                            "absolute h-1/4 w-1/4",
                                                            // 取り返す手の行き先は直前の手の濃い金の上なので、墨で描いて見分ける
                                                            isLastMoveTo
                                                                ? "border-wafuu-sumi/80"
                                                                : "border-shogi-border/80",
                                                            corner,
                                                        )}
                                                    />
                                                ))
                                            ) : (
                                                <span className="h-[26%] w-[26%] rounded-full bg-shogi-border/70" />
                                            )}
                                        </span>
                                    )}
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
                        "flex flex-col justify-around px-0.5 text-[11px] font-semibold",
                        showBoardLabels ? "visible" : "invisible",
                        !hasLabelSpace && "hidden",
                    )}
                >
                    {ranks.map((label) => (
                        <BoardCoordinateLabel key={label} label={label} />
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
