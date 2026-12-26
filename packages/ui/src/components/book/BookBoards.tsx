import {
    boardToMatrix,
    type PieceType,
    type Player,
    type PositionState,
    parseStudySfen,
} from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { getPieceImagePath, PIECE_LABELS } from "../shogi-match/utils/constants";

const handOrder: PieceType[] = ["R", "B", "G", "S", "N", "L", "P"];

export interface BookHandProps {
    owner: Player;
    hand: PositionState["hands"][Player];
    flipBoard?: boolean;
    selectedPiece?: PieceType | null;
    onSelect?: (piece: PieceType) => void;
}

export function BookHand({
    owner,
    hand,
    flipBoard = false,
    selectedPiece,
    onSelect,
}: BookHandProps) {
    const top = (owner === "gote") !== flipBoard;
    const side = t(owner === "sente" ? "common.senteLabel" : "common.goteLabel");
    return (
        <div
            className={cn(
                "flex h-[calc(9*var(--shogi-cell-size,48px))] w-[calc(0.8*var(--shogi-cell-size,48px)+2px)] shrink-0 items-center md:w-[calc(0.8*var(--shogi-cell-size,48px)+6px)]",
                top ? "flex-col" : "flex-col-reverse",
            )}
        >
            <span
                title={side}
                className={cn(
                    "text-xl leading-6",
                    owner === "sente" ? "text-wafuu-shu" : "text-wafuu-ai",
                )}
            >
                {owner === "sente" ? "☗" : "☖"}
            </span>
            {handOrder.map((piece) => {
                const count = hand[piece] ?? 0;
                if (!count) return null;
                return (
                    <button
                        type="button"
                        key={piece}
                        aria-label={t("match.handPieces.pieceCountLabel", {
                            side,
                            piece: PIECE_LABELS[piece],
                            count,
                        })}
                        disabled={!onSelect}
                        aria-pressed={piece === selectedPiece}
                        onClick={() => onSelect?.(piece)}
                        className={cn(
                            "relative flex h-[max(40px,var(--shogi-cell-size,48px))] min-h-0 w-full items-center justify-center enabled:cursor-pointer",
                            piece === selectedPiece && "ring-2 ring-inset ring-shogi-selected-ring",
                        )}
                    >
                        <img
                            draggable={false}
                            alt={t("match.handPieces.ownedPieceLabel", {
                                side,
                                piece: PIECE_LABELS[piece],
                            })}
                            src={getPieceImagePath(owner, piece)}
                            className={cn(
                                "size-[calc(0.8*var(--shogi-cell-size,48px))] object-contain drop-shadow-piece",
                                top && "rotate-180",
                            )}
                        />
                        {count > 1 && (
                            <span className="absolute bottom-0 right-0 rounded-full bg-wafuu-sumi px-0.5 font-mono text-xs leading-none text-background">
                                {count}
                            </span>
                        )}
                    </button>
                );
            })}
        </div>
    );
}

export interface BookMiniBoardProps {
    sfen: string;
    /** 1 マスの大きさ。文字の大きさが既定のときの px。入らない所では、幅に合わせて縮む。 */
    cellSize: number;
    marked: ReadonlySet<string>;
    flipBoard?: boolean;
}

export function BookMiniBoard({ sfen, cellSize, marked, flipBoard = false }: BookMiniBoardProps) {
    const cells = boardToMatrix(parseStudySfen(sfen).board).flat();
    if (flipBoard) cells.reverse();
    return (
        <span
            aria-hidden="true"
            className="grid aspect-square min-h-0 max-w-full shrink-0 grid-cols-9 grid-rows-9 border border-shogi-border bg-shogi-cell-light"
            style={{ width: `${(cellSize * 9 + 2) / 16}rem` }}
        >
            {cells.map(({ square, piece }) => (
                <span
                    key={square}
                    data-square={square}
                    className="relative border-b border-r border-shogi-border/60"
                >
                    {piece && (
                        <img
                            draggable={false}
                            alt=""
                            src={getPieceImagePath(piece.owner, piece.type, piece.promoted)}
                            className={cn(
                                "size-full object-contain",
                                (piece.owner === "gote") !== flipBoard && "rotate-180",
                            )}
                        />
                    )}
                    {marked.has(square) && (
                        <span className="absolute inset-0 border-2 border-shogi-selected-ring" />
                    )}
                </span>
            ))}
        </span>
    );
}
