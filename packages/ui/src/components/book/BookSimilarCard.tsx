import { type PieceType, type Player, parseStudySfen } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { Fragment, type ReactNode } from "react";
import {
    formatBookMove,
    type MoveDisplayNotation,
    pieceLabel,
    squareLabel,
    withTurnMark,
} from "../../notation/moveDisplay";
import { NextIcon } from "../kifu-navigation-icons";
import { useMoveDisplayNotation } from "../shogi-match/hooks/useMoveNotation";
import { BookMiniBoard } from "./BookBoards";
import { BookNoValue, BookScore } from "./BookText";

type Difference =
    | { kind: "moved"; from: string; to: string; piece: string; foundPiece: string }
    | { kind: "missing" | "added"; square: string; piece: string }
    | { kind: "replaced"; square: string; piece: string; foundPiece: string }
    | { kind: "hand"; side: Player; piece: string; count: number; foundCount: number }
    | { kind: "turn"; found: Player }
    | { kind: "pawnsTraded"; squares: readonly [string, string]; traded: boolean };

export const SIMILAR_CELL = 20;
const HAND_ORDER: readonly PieceType[] = ["R", "B", "G", "S", "N", "L", "P"];
const SIDES: readonly Player[] = ["sente", "gote"];

export interface BookSimilarCardProps {
    position: {
        sfen: string;
        turn: Player;
        differences: readonly Difference[];
        /** 違いを言葉にしたときの数。手番の違いも 1 つに数える。 */
        changes: number;
        squares: readonly string[];
        best: { usi: string; value: number | null } | null;
    };
    /** 違いの無い局面の見出し。 */
    title?: string;
    /** 探した側の手番と持ち駒が分からないとき、見つかった局面の分を書く。 */
    showsHands?: boolean;
    /** ほかの違いに続けて、手番も違うと書く。手番が違う局面だけを並べる所では、題が言っている。 */
    saysTurn?: boolean;
    /** 題を盤の上、ほかの言葉を盤の下に置く。省くと、どれも盤の横。 */
    stacked?: boolean;
    flipBoard?: boolean;
    tinted?: ReadonlySet<string>;
    /** 盤の 1 マス。 */
    cell?: number;
    onSelect: () => void;
    labels: {
        changes: (n: number) => string;
        turn: (side: Player) => string;
        /** ほかの違いに続けて、手番も違うこと。 */
        turnToo: string;
        /** 手番だけが違う局面の見出し。盤には違いが出ない。 */
        turnOnly: string;
        hands: string;
        noHands: string;
        /** 見つかった局面だけにある駒と、無い駒。 */
        present: (piece: string) => string;
        absent: (piece: string) => string;
        /** 見つかった局面の `found` は、探した局面では `now`。 */
        now: (found: string, now: string) => string;
        pawnsTraded: (traded: boolean, file: string) => string;
        best: string;
        noValue: string;
    };
}

type Labels = BookSimilarCardProps["labels"];

const sideOf = (code: string): Player => (code === code.toUpperCase() ? "sente" : "gote");

function describe(diff: Difference, labels: Labels, notation: MoveDisplayNotation) {
    const name = (code: string) =>
        pieceLabel(notation, code.slice(-1).toUpperCase() as PieceType, code.startsWith("+"));
    const square = (at: string) => squareLabel(notation, at);
    // 英字の表記は、駒を升の前に書く。
    const placed = (at: string, code: string) =>
        notation === "western" ? `${name(code)} ${square(at)}` : `${square(at)}${name(code)}`;
    switch (diff.kind) {
        case "turn":
            return labels.turnToo;
        case "hand": {
            const piece = withTurnMark(diff.side, name(diff.piece));
            const [now, found] = [diff.count, diff.foundCount].map((n) => `${n || labels.noHands}`);
            return labels.now(`${labels.hands} ${piece} ${found}`, now);
        }
        case "pawnsTraded":
            return labels.pawnsTraded(diff.traded, diff.squares[0][0]);
        case "moved": {
            const found = withTurnMark(sideOf(diff.piece), name(diff.foundPiece));
            const turned = diff.piece === diff.foundPiece ? "" : `${name(diff.piece)} `;
            return labels.now(`${found} ${square(diff.to)}`, `${turned}${square(diff.from)}`);
        }
        case "replaced": {
            const [found, now] = [diff.foundPiece, diff.piece].map(sideOf);
            return labels.now(
                withTurnMark(found, placed(diff.square, diff.foundPiece)),
                now === found ? name(diff.piece) : withTurnMark(now, name(diff.piece)),
            );
        }
        default: {
            const piece = withTurnMark(sideOf(diff.piece), placed(diff.square, diff.piece));
            return diff.kind === "added" ? labels.present(piece) : labels.absent(piece);
        }
    }
}

/** 盤の枠では示せない持ち駒を先に書き、手番は終わりに添える。 */
const ORDER = {
    hand: 0,
    moved: 1,
    missing: 1,
    added: 1,
    replaced: 1,
    pawnsTraded: 1,
    turn: 2,
} as const;

/**
 * 見つかった局面が、探した局面とどこが違うかを、1 行に 1 つ。どの行も見つかった局面のことを言い、
 * 駒の動きに読める矢印は使わない。
 */
export function differenceLines(
    differences: readonly Difference[],
    labels: Labels,
    notation: MoveDisplayNotation,
) {
    return [...differences]
        .sort((a, b) => ORDER[a.kind] - ORDER[b.kind])
        .map((diff) => describe(diff, labels, notation));
}

interface BookPositionTextProps
    extends Pick<BookSimilarCardProps, "title" | "showsHands" | "labels"> {
    position: Pick<BookSimilarCardProps["position"], "sfen" | "turn"> &
        Partial<Pick<BookSimilarCardProps["position"], "best">>;
    /** 見出しと手番の間に書くこと。 */
    children?: ReactNode;
}

/** その局面の最善の手と評価値。 */
function BestText({
    position: { sfen, turn, best },
    labels,
}: {
    position: Pick<BookSimilarCardProps["position"], "sfen" | "turn"> & {
        best: NonNullable<BookSimilarCardProps["position"]["best"]>;
    };
    labels: Labels;
}) {
    const name = formatBookMove(parseStudySfen(sfen), best.usi, useMoveDisplayNotation());
    return (
        <span className="text-sm whitespace-nowrap text-wafuu-sumi">
            {labels.best} {withTurnMark(turn, name)}{" "}
            {best.value === null ? (
                <BookNoValue label={labels.noValue} />
            ) : (
                <BookScore value={best.value} />
            )}
        </span>
    );
}

/** 折り返すときも、「（先後逆）」や「局面」の途中では切らない。 */
const TITLE_CLASS = "text-sm font-medium break-keep wrap-anywhere text-wafuu-sumi";

/** 見つかった局面の言葉。盤を添えない所でも、札と同じ書き方にする。 */
export function BookPositionText({
    position: { sfen, turn, best },
    title,
    showsHands = false,
    labels,
    children,
}: BookPositionTextProps) {
    const notation = useMoveDisplayNotation();
    const position = parseStudySfen(sfen);
    const hands = SIDES.flatMap((side) => {
        const pieces = HAND_ORDER.flatMap((piece) => {
            const count = position.hands[side][piece] ?? 0;
            return count ? pieceLabel(notation, piece) + (count > 1 ? count : "") : [];
        });
        const separator = notation === "western" ? " " : "";
        return pieces.length ? withTurnMark(side, pieces.join(separator)) : [];
    });
    return (
        <span className="flex min-w-0 flex-1 flex-col gap-0.5 text-sm text-wafuu-sumi">
            {title && <span className={TITLE_CLASS}>{title}</span>}
            {children}
            {showsHands && (
                <span className="text-xs text-wafuu-sumi-light">
                    {labels.turn(turn)} {labels.hands}
                    {(hands.length ? hands : [labels.noHands]).map((hand) => (
                        <Fragment key={hand}>
                            {" "}
                            <span className="whitespace-nowrap">{hand}</span>
                        </Fragment>
                    ))}
                </span>
            )}
            {best && <BestText position={{ sfen, turn, best }} labels={labels} />}
        </span>
    );
}

/** 見つかった局面。違う升に枠を付け、違いを全部書く。押すとその局面を開く。 */
export function BookSimilarCard({
    position,
    title,
    showsHands,
    saysTurn = true,
    stacked = false,
    flipBoard,
    tinted,
    cell = SIMILAR_CELL,
    onSelect,
    labels,
}: BookSimilarCardProps) {
    const notation = useMoveDisplayNotation();
    const { sfen, turn, squares, differences, changes, best } = position;
    const turns = differences.some(({ kind }) => kind === "turn");
    const isTurnOnly = turns && differences.length === 1;
    const difference = isTurnOnly ? labels.turnOnly : labels.changes(changes - (turns ? 1 : 0));
    const heading = changes > 0 ? difference : title;
    const written = saysTurn ? differences : differences.filter(({ kind }) => kind !== "turn");
    // いま見ている局面の最善と読み違えないように、手と値は、その局面の盤のすぐ下に置く。
    const board = (
        <span
            className={cn(
                "flex max-w-full shrink-0 flex-col gap-1",
                // 読み上げでは、どんな局面かを先に言う。
                !stacked && "order-first",
            )}
        >
            <BookMiniBoard
                sfen={sfen}
                cellSize={cell}
                marked={new Set(squares)}
                tinted={tinted}
                flipBoard={flipBoard}
            />
            {best && <BestText position={{ sfen, turn, best }} labels={labels} />}
        </span>
    );
    return (
        <button
            type="button"
            onClick={onSelect}
            className={cn(
                "flex w-full min-w-0 cursor-pointer rounded-md border border-border bg-background p-2 text-left focus-visible:focus-ring-inset active:bg-wafuu-washi-warm [@media(hover:hover)]:hover:bg-wafuu-washi-warm",
                stacked ? "flex-col gap-1" : "items-start gap-3",
            )}
        >
            {stacked && <span className={TITLE_CLASS}>{heading}</span>}
            {stacked && board}
            <BookPositionText
                position={{ sfen, turn }}
                title={stacked ? undefined : heading}
                showsHands={showsHands}
                labels={labels}
            >
                {!isTurnOnly &&
                    differenceLines(written, labels, notation).map((line) => (
                        <span key={line} className="break-keep">
                            {line}
                        </span>
                    ))}
            </BookPositionText>
            {!stacked && board}
            <NextIcon className={cn("size-3.5 shrink-0", stacked ? "hidden" : "self-center")} />
        </button>
    );
}
