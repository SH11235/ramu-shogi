import { type PieceType, type Player, parseStudySfen } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import {
    formatBookMove,
    type MoveDisplayNotation,
    pieceLabel,
    squareLabel,
    withTurnMark,
} from "../../notation/moveDisplay";
import { useMoveDisplayNotation } from "../shogi-match/hooks/useMoveNotation";
import { BookMiniBoard } from "./BookBoards";
import { BookNoValue, BookScore, FitText } from "./BookText";

type Difference =
    | { kind: "moved"; from: string; to: string; piece: string; foundPiece: string }
    | { kind: "missing" | "added"; square: string; piece: string }
    | { kind: "hand"; side: Player; piece: string; count: number; foundCount: number }
    | { kind: "turn"; found: Player }
    | { kind: "pawnsTraded"; squares: readonly [string, string]; traded: boolean };

export interface BookSimilarCardProps {
    position: {
        sfen: string;
        turn: Player;
        differences: readonly Difference[];
        changes: number;
        places: number;
        squares: readonly string[];
        best: { usi: string; value: number | null; playable: boolean } | null;
    };
    layout: "landscape" | "portrait" | "mobile";
    /** 言葉を下に置く配置での、小盤の 1 マス。省くと配置ごとの大きさ。幅が足りなければ縮める。 */
    cellSize?: number;
    flipBoard?: boolean;
    onSelect: () => void;
    labels: {
        first: string;
        score: string;
        noValue: string;
        hand: string;
        more: (n: number) => string;
        places: (n: number) => string;
        turn: (side: Player) => string;
        /** 違いの並びの始め。続く行には付けない。 */
        difference: (text: string) => string;
        /** 見つかった局面だけにある駒と、無い駒。 */
        present: (piece: string) => string;
        absent: (piece: string) => string;
        pawnsTraded: (traded: boolean, file: string) => string;
    };
}

function describe(
    diff: Difference,
    labels: BookSimilarCardProps["labels"],
    notation: MoveDisplayNotation,
) {
    const name = (code: string) =>
        pieceLabel(notation, code.slice(-1).toUpperCase() as PieceType, code.startsWith("+"));
    const square = (at: string) => squareLabel(notation, at);
    // 英字の表記は、駒を升の前に書く。
    const placed = (at: string, code: string) =>
        notation === "western" ? `${name(code)} ${square(at)}` : `${square(at)}${name(code)}`;
    if (diff.kind === "turn") return labels.turn(diff.found);
    if (diff.kind === "pawnsTraded") return labels.pawnsTraded(diff.traded, diff.squares[0][0]);
    if (diff.kind === "hand")
        return withTurnMark(
            diff.side,
            `${labels.hand} ${name(diff.piece)}${notation === "western" ? " " : ""}${diff.count}→${diff.foundCount}`,
        );
    const side = diff.piece === diff.piece.toUpperCase() ? "sente" : "gote";
    if (diff.kind === "moved") {
        const to =
            diff.foundPiece === diff.piece ? square(diff.to) : placed(diff.to, diff.foundPiece);
        return withTurnMark(side, `${placed(diff.from, diff.piece)}→${to}`);
    }
    const piece = withTurnMark(side, placed(diff.square, diff.piece));
    return diff.kind === "added" ? labels.present(piece) : labels.absent(piece);
}

export function differenceLines({
    position,
    labels,
    layout,
    notation,
}: Pick<BookSimilarCardProps, "position" | "labels" | "layout"> & {
    notation: MoveDisplayNotation;
}) {
    if (position.changes > 5) return [labels.places(position.places)];
    const lines = position.differences.map((d, i) => {
        const text = describe(d, labels, notation);
        return i === 0 ? labels.difference(text) : text;
    });
    return layout !== "landscape" && lines.length > 3
        ? [...lines.slice(0, 2), labels.more(lines.length - 2)]
        : lines;
}

export function BookSimilarCard({
    position,
    layout,
    cellSize,
    labels,
    flipBoard,
    onSelect,
}: BookSimilarCardProps) {
    const wide = layout === "landscape";
    const size = cellSize ?? { landscape: 15, portrait: 13, mobile: 12 }[layout];
    const { best, sfen, turn } = position;
    const notation = useMoveDisplayNotation();
    const lines = differenceLines({ position, labels, layout, notation });
    return (
        <button
            type="button"
            onClick={onSelect}
            className={cn(
                "flex w-full min-w-0 cursor-pointer items-center border-b border-border text-xs text-wafuu-sumi focus-visible:focus-ring-inset active:bg-wafuu-washi-warm [@media(hover:hover)]:hover:bg-wafuu-washi-warm",
                wide ? "h-38.5 gap-3 text-sm" : "flex-col gap-1",
            )}
            // 言葉の少ない札も、違いを 3 行書いた札と同じ高さにする。
            style={wide ? undefined : { height: `${(9 * size + 71) / 16}rem` }}
        >
            <BookMiniBoard
                sfen={sfen}
                cellSize={size}
                marked={new Set(position.squares)}
                flipBoard={flipBoard}
            />
            <span className={cn("flex min-w-0 flex-col", wide ? "flex-1 gap-1" : "w-full")}>
                {best && (
                    <FitText align={wide ? "start" : "center"}>
                        {best.playable && best.value !== null && `${labels.first} `}
                        {best.playable
                            ? withTurnMark(
                                  turn,
                                  formatBookMove(parseStudySfen(sfen), best.usi, notation),
                              )
                            : labels.score}{" "}
                        {best.value === null ? (
                            <BookNoValue label={labels.noValue} />
                        ) : (
                            <BookScore value={best.value} />
                        )}
                    </FitText>
                )}
                {lines.map((line) => (
                    <FitText key={line} align={wide ? "start" : "center"}>
                        {line}
                    </FitText>
                ))}
            </span>
        </button>
    );
}
