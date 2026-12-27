import {
    deriveLastMove,
    listLegalMoves,
    type PieceType,
    type PositionState,
} from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { BookHand, handPieceOffset } from "@shogi/ui/components/book/BookBoards";
import { ShogiBoard } from "@shogi/ui/components/shogi-board";
import { moveArrow, type ShogiBoardMark } from "@shogi/ui/components/shogi-board-arrows";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { computeMoveShadow } from "@shogi/ui/components/shogi-match/utils/moveShadow";
import { boardToGrid } from "@shogi/ui/components/shogi-match/utils/positionUtils";
import { determinePromotion } from "@shogi/ui/components/shogi-match/utils/promotionLogic";
import { type CSSProperties, useEffect, useEffectEvent, useRef, useState } from "react";
import { rem } from "../layout";
import type { BoardMarks, BoardOverride } from "./context";
import { hasOpenDialog } from "./keys";

type Selection = { kind: "square"; square: string } | { kind: "hand"; piece: PieceType };

export interface ArrowMoves {
    /** 塗った太い矢印を引く、最善の手。 */
    best: string | null;
    /** 中を抜いた矢印を引く、棋譜で指した手。 */
    played: string | null;
    /** 細い矢印を引く、見ている行の手。 */
    preview: string | null;
}

/** 手ごとに矢印は 1 本。成と不成は同じ矢印になる。 */
function movesToDraw({ best, played, preview }: ArrowMoves) {
    const drawn = new Set<string>();
    const all = [
        { usi: best, emphasis: "primary", outline: false },
        { usi: played, emphasis: "primary", outline: true },
        { usi: preview, emphasis: "secondary", outline: false },
    ] as const;
    return all.flatMap(({ usi, ...look }) => {
        const path = usi?.slice(0, 4);
        if (!path || drawn.has(path)) return [];
        drawn.add(path);
        return [{ usi: path, ...look }];
    });
}

/** 盤と駒台の間の px。駒台は盤の下端 (反転したときの相手側は上端) にそろう。 */
const HAND_GAP = { narrow: { labels: 12, gap: 2, rim: 2 }, wide: { labels: 16, gap: 6, rim: 6 } };

/** 打つ駒の、駒台の中の位置。1 マスを 1 とする。 */
function handPoint(
    { hands, turn }: PositionState,
    piece: PieceType,
    { cell, flipped, narrow }: Pick<BookBoardProps, "cell" | "flipped" | "narrow">,
): readonly [number, number] {
    const { labels, gap, rim } = HAND_GAP[narrow ? "narrow" : "wide"];
    const half = (0.8 * cell + rim) / 2;
    const along = handPieceOffset(hands[turn], piece, cell);
    const near = (turn === "sente") !== flipped;
    return near ? [9 + (labels + gap + half) / cell, 9 - along] : [-(gap + half) / cell, along];
}

export interface BookBoardProps {
    cell: number;
    flipped: boolean;
    position: PositionState;
    /** `position` の、手数を含まない SFEN。 */
    sfen: string;
    /** いまの局面へ進んだ手。 */
    lastMove: string | null;
    /** 引かないときは null。 */
    arrows: ArrowMoves | null;
    marks: BoardMarks | null;
    /** 駒台との間を詰める、スマホの幅。 */
    narrow: boolean;
    override: BoardOverride | null;
    onMove: (usi: string) => void;
}

/** 盤と両側の駒台。塊の高さは `9 × cell + 20` で、何を出しても変わらない。 */
export function BookBoard({
    cell,
    flipped,
    position,
    sfen,
    lastMove,
    arrows,
    marks,
    narrow,
    override,
    onMove,
}: BookBoardProps) {
    const notation = useMoveDisplayNotation();
    // 局面が替わったら、選んだ駒は無かったことにする。
    const [selected, setSelected] = useState<{ at: string; piece: Selection } | null>(null);
    const [promotion, setPromotion] = useState<{ at: string; to: string } | null>(null);
    const selection = selected?.at === sfen && !override ? selected.piece : null;
    const promotionSquare = promotion?.at === sfen && selection ? promotion.to : null;

    const shown = override?.position ?? position;
    const rows = boardToGrid(shown.board);
    const grid = flipped ? rows.map((row) => [...row].reverse()).reverse() : rows;
    const legal = selection ? listLegalMoves(position) : null;
    const shadow = computeMoveShadow({
        selection,
        grid: rows,
        turn: position.turn,
        legalMoves: legal,
    });

    function select(piece: Selection | null) {
        setSelected(piece && { at: sfen, piece });
        setPromotion(null);
    }

    const cancelSelection = override
        ? override.onCancel
        : selection
          ? () => select(null)
          : undefined;
    // マウスや指で駒を選んだときは、盤にフォーカスが無い。
    const cancel = useEffectEvent((event: KeyboardEvent) => {
        if (event.key !== "Escape" || event.defaultPrevented || hasOpenDialog()) return;
        event.preventDefault();
        cancelSelection?.();
    });
    const selecting = cancelSelection !== undefined;
    useEffect(() => {
        if (!selecting) return;
        const listener = (event: KeyboardEvent) => cancel(event);
        document.addEventListener("keydown", listener, true);
        return () => document.removeEventListener("keydown", listener, true);
    }, [selecting]);

    // マウスや指で押した後の矢印と Space を、升の移動でなく、手送りと検討に使う。
    const board = useRef<HTMLDivElement>(null);
    const release = useEffectEvent(({ detail }: MouseEvent) => {
        if (detail === 0 || override) return;
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    });
    useEffect(() => {
        const element = board.current;
        const listener = (event: MouseEvent) => release(event);
        element?.addEventListener("click", listener);
        return () => element?.removeEventListener("click", listener);
    }, []);

    function play(usi: string) {
        select(null);
        onMove(usi);
    }

    function pressSquare(square: string) {
        if (override) return override.onSquare?.(square);
        if (legal && selection && shadow?.targets.has(square) && square !== promotionSquare) {
            if (selection.kind === "hand") return play(`${selection.piece}*${square}`);
            const decision = determinePromotion(new Set(legal), selection.square, square);
            if (decision === "optional") return setPromotion({ at: sfen, to: square });
            return play(`${selection.square}${square}${decision === "forced" ? "+" : ""}`);
        }
        const piece = position.board[square as keyof typeof position.board];
        const same = selection?.kind === "square" && selection.square === square;
        select(
            piece?.owner === position.turn && !same && !promotionSquare
                ? { kind: "square", square }
                : null,
        );
    }

    function hand(owner: PositionState["turn"]) {
        const mine = !override && owner === position.turn;
        const selectedPiece = mine && selection?.kind === "hand" ? selection.piece : null;
        const onSelect = mine
            ? (piece: PieceType) => select(selectedPiece === piece ? null : { kind: "hand", piece })
            : undefined;
        return (
            <BookHand
                owner={owner}
                hand={shown.hands[owner]}
                flipBoard={flipped}
                selectedPiece={selectedPiece}
                onSelect={onSelect}
            />
        );
    }

    // 押しても何も起きない升に、マウスの枠を出さない。
    const own = Object.entries(position.board).flatMap(([square, piece]) =>
        piece?.owner === position.turn ? square : [],
    );
    const pressable = new Set(override ? [] : [...own, ...(shadow?.targets ?? [])]);

    function arrowMarks(moves: ArrowMoves): ShogiBoardMark[] {
        return movesToDraw(moves).flatMap(({ usi, emphasis, outline }) => {
            const arrow = moveArrow(usi, position.turn, emphasis);
            if (!arrow) return [];
            const { dropPiece } = arrow;
            const dropFrom = dropPiece && handPoint(position, dropPiece, { cell, flipped, narrow });
            return { ...arrow, outline, dropFrom };
        });
    }

    const squares = (override ?? marks)?.squares;
    const last = !override && lastMove ? deriveLastMove(lastMove) : undefined;
    const [left, right] = flipped ? (["sente", "gote"] as const) : (["gote", "sente"] as const);

    return (
        <div
            className={cn(
                "relative flex items-end justify-center gap-0.5 md:gap-1.5",
                override?.onSquare && "[&_button]:cursor-pointer",
            )}
            style={{ height: rem(9 * cell + 20), "--shogi-cell-size": rem(cell) } as CSSProperties}
            data-book-board=""
            ref={board}
        >
            {hand(left)}
            <div className="relative">
                <div className={cn(override?.dimmed && "opacity-40")}>
                    <ShogiBoard
                        grid={grid}
                        flipBoard={flipped}
                        showBoardLabels
                        moveNotation={notation}
                        balanceLeftLabelSpace={false}
                        balanceBottomLabelSpace={false}
                        selectedSquare={
                            override
                                ? override.selectedSquare
                                : selection?.kind === "square"
                                  ? selection.square
                                  : null
                        }
                        lastMove={last && { from: last.from ?? null, to: last.to }}
                        promotionSquare={promotionSquare}
                        onSelect={pressSquare}
                        onPromotionChoice={(promote) => {
                            if (selection?.kind !== "square" || !promotionSquare) return;
                            play(`${selection.square}${promotionSquare}${promote ? "+" : ""}`);
                        }}
                        onCancelSelection={cancelSelection}
                        onPiecePointerDown={override?.onPiecePointerDown}
                        isDraggable={override?.onPiecePointerDown !== undefined}
                        moveShadow={shadow}
                        markedSquares={squares && new Set(squares)}
                        pressableSquares={override?.onSquare ? undefined : pressable}
                        arrows={override || !arrows ? undefined : arrowMarks(arrows)}
                    />
                </div>
                {override?.overlay}
            </div>
            {hand(right)}
        </div>
    );
}
