import {
    deriveLastMove,
    listLegalMoves,
    type PieceType,
    type PositionState,
} from "@shogi/app-core";
import type { BookMove } from "@shogi/book-client";
import { cn } from "@shogi/design-system";
import { BookHand } from "@shogi/ui/components/book/BookBoards";
import { ShogiBoard } from "@shogi/ui/components/shogi-board";
import type { ShogiBoardMark } from "@shogi/ui/components/shogi-board-arrows";
import { computeMoveShadow } from "@shogi/ui/components/shogi-match/utils/moveShadow";
import { boardToGrid } from "@shogi/ui/components/shogi-match/utils/positionUtils";
import { determinePromotion } from "@shogi/ui/components/shogi-match/utils/promotionLogic";
import { type CSSProperties, useEffect, useEffectEvent, useRef, useState } from "react";
import type { BoardMarks, BoardOverride } from "./context";
import { hasOpenDialog } from "./keys";

/** 矢印を引く手の数と、1 位との差の上限。 */
const MAX_ARROWS = 3;
const NEAR_BEST = 30;

type Selection = { kind: "square"; square: string } | { kind: "hand"; piece: PieceType };

function candidateArrows(
    moves: readonly BookMove[],
    side: PositionState["turn"],
    preview: string | null,
): ShogiBoardMark[] {
    const near = moves
        .slice(0, MAX_ARROWS)
        .filter(({ loss }, i) => i === 0 || (loss !== null && loss <= NEAR_BEST));
    // 成と不成は同じ矢印になる。
    const route = (usi: string) => usi.slice(0, 4);
    const shown = [...new Set(near.map(({ usi }) => route(usi)))];
    if (preview !== null && !shown.includes(route(preview))) shown.push(route(preview));
    const strong = preview === null ? shown[0] : route(preview);
    return shown.map((usi) => {
        const { from, to } = deriveLastMove(usi) ?? {};
        return {
            from: from ?? null,
            to: to ?? "",
            side,
            emphasis: usi === strong ? "primary" : "secondary",
            ...(usi[1] === "*" ? { dropPiece: usi[0] as PieceType } : {}),
        };
    });
}

export interface BookBoardProps {
    cell: number;
    flipped: boolean;
    position: PositionState;
    /** `position` の、手数を含まない SFEN。 */
    sfen: string;
    /** いまの局面へ進んだ手。 */
    lastMove: string | null;
    /** 届いた候補手。読み込んでいる間は空。 */
    moves: readonly BookMove[];
    marks: BoardMarks | null;
    preview: string | null;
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
    moves,
    marks,
    preview,
    override,
    onMove,
}: BookBoardProps) {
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

    // マウスや指で駒を選んだときは、盤にフォーカスが無い。
    const cancel = useEffectEvent((event: KeyboardEvent) => {
        if (event.key !== "Escape" || event.defaultPrevented || hasOpenDialog()) return;
        event.preventDefault();
        select(null);
    });
    const selecting = selection !== null;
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
        const picked = override?.selectedHand;
        const mine = override ? picked?.owner === owner : owner === position.turn;
        const selectedPiece = override
            ? mine && picked
                ? picked.piece
                : null
            : mine && selection?.kind === "hand"
              ? selection.piece
              : null;
        const { onHandPiece } = override ?? {};
        const onSelect = override
            ? onHandPiece && ((piece: PieceType) => onHandPiece(owner, piece))
            : mine
              ? (piece: PieceType) =>
                    select(selectedPiece === piece ? null : { kind: "hand", piece })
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

    const arrows =
        override || marks?.arrows === "none"
            ? undefined
            : (marks?.arrows ?? candidateArrows(moves, position.turn, preview));
    const squares = (override ?? marks)?.squares;
    const last = !override && lastMove ? deriveLastMove(lastMove) : undefined;
    const [left, right] = flipped ? (["sente", "gote"] as const) : (["gote", "sente"] as const);

    return (
        <div
            className={cn(
                "relative flex items-end justify-center gap-0.5 md:gap-1.5",
                override?.onSquare && "[&_button]:cursor-pointer",
            )}
            style={{ height: 9 * cell + 20, "--shogi-cell-size": `${cell}px` } as CSSProperties}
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
                        onCancelSelection={selection ? () => select(null) : undefined}
                        onPiecePointerDown={
                            override?.onPiecePointerDown &&
                            ((square, _piece, event) =>
                                override.onPiecePointerDown?.(square, event))
                        }
                        moveShadow={shadow}
                        markedSquares={squares && new Set(squares)}
                        pressableSquares={override?.onSquare ? undefined : pressable}
                        arrows={arrows}
                    />
                </div>
                {override?.overlay}
            </div>
            {hand(right)}
        </div>
    );
}
