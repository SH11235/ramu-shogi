import type { BookProgress, RecentBook } from "@shogi/book-client";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { BookMiniBoard } from "@shogi/ui/components/book/BookBoards";
import { BookScore } from "@shogi/ui/components/book/BookText";
import { moveArrow } from "@shogi/ui/components/shogi-board-arrows";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { formatBookMove, parseToSquare, withTurnMark } from "@shogi/ui/notation/moveDisplay";
import type { ReactNode } from "react";
import { type LinePoint, walkLine } from "../positions";
import { type SampleOpening, sampleView } from "../sample";
import { lastPoint, openingName } from "./text";
import { type Failure, FailureLine, Waiting } from "./Waiting";

/** 見本の定跡での、各局面の最善の手と評価値。見本を取りに行く前に札へ出すため、ここに写しておく。 */
const HIRATE_BEST = { move: "2g2f", value: 44 };
const BEST: Record<SampleOpening, { move: string; value: number }> = {
    kakugawari: { move: "1g1f", value: 44 },
    aigakari: { move: "9g9f", value: 35 },
    yagura: { move: "2e2d", value: 37 },
    yokofudori: { move: "7f7d", value: 116 },
    shikenbisha: { move: "7a6b", value: -88 },
    nakabisha: { move: "6h7h", value: 197 },
    gangi: { move: "2f2e", value: 87 },
};

/** その局面へ進んだ手が、動かした升。 */
function movedSquares({ move }: LinePoint) {
    const to = move && parseToSquare(move);
    if (!move || !to) return undefined;
    return { from: move[1] === "*" ? null : move.slice(0, 2), to };
}

interface CardState {
    waiting: { progress: BookProgress | null } | null;
    failure: Failure | null;
    onOpen: () => void;
}

interface CardProps extends CardState {
    point: LinePoint;
    name: string;
    arrow?: ReturnType<typeof moveArrow>;
    /** 次の手か、見ていた局面。 */
    move: ReactNode;
    /** 手が矢印で見えている札の、評価値。狭い札では、手の字を省いて名前の右に入れる。 */
    value?: number;
}

function Card({ point, name, arrow, move, value, waiting, failure, onOpen }: CardProps) {
    return (
        <li className="@container relative">
            <button
                type="button"
                data-usage-action="book.open"
                aria-busy={waiting !== null}
                className="flex h-full w-full flex-col overflow-hidden rounded-md border border-input bg-background text-left transition-colors hover:border-wafuu-sumi-light hover:bg-muted/50 focus-visible:focus-ring"
                onClick={onOpen}
            >
                {/* 盤はどれも似ているので、選ぶ手がかりになる名前を先に読ませる。 */}
                <span className="flex w-full flex-1 items-baseline justify-between gap-x-2 px-2 py-1">
                    <span className="text-base font-semibold text-wafuu-sumi @[13.5rem]:text-lg @xs:text-xl">
                        {name}
                    </span>
                    <span className="flex shrink-0 items-baseline gap-1 text-sm text-wafuu-sumi-light tabular-nums @xs:text-base">
                        <span
                            className={cn(
                                // 英語の戦型の名前は長く、同じ幅では手の字の分だけ 2 行に折れる。
                                value !== undefined &&
                                    "sr-only @[17rem]:not-sr-only [&:not(:lang(en))]:@[12.5rem]:not-sr-only",
                            )}
                        >
                            {move}
                        </span>
                        {value !== undefined && <BookScore value={value} />}
                    </span>
                </span>
                <span className="relative block w-full">
                    <BookMiniBoard sfen={point.sfen} lastMove={movedSquares(point)} arrow={arrow} />
                    {waiting && <Waiting progress={waiting.progress} />}
                </span>
            </button>
            {failure && (
                <div className="absolute inset-x-px bottom-px flex aspect-square items-center justify-center rounded-b-md bg-background/90 p-2">
                    <FailureLine {...failure} className="flex-col flex-nowrap text-center" />
                </div>
            )}
        </li>
    );
}

interface OpeningCardProps extends CardState {
    /** 省くと平手。 */
    opening?: SampleOpening;
}

/** 見本の定跡の戦型 1 つ。最善の手を矢印で描く。 */
export function OpeningCard({ opening, ...state }: OpeningCardProps) {
    const notation = useMoveDisplayNotation();
    const { line } = sampleView(opening ?? null);
    const point = walkLine(line)[line.moves.length];
    const { turn } = point.position;
    const { move, value } = opening ? BEST[opening] : HIRATE_BEST;
    return (
        <Card
            {...state}
            point={point}
            name={openingName(opening)}
            arrow={moveArrow(move, turn, "primary")}
            move={withTurnMark(turn, formatBookMove(point.position, move, notation))}
            value={value}
        />
    );
}

interface HandedCardProps extends CardState {
    /** ほかの画面から渡された局面。 */
    handed: NonNullable<RecentBook["last"]>;
}

/** 渡された局面を、見本の定跡で開く札。 */
export function HandedCard({ handed, ...state }: HandedCardProps) {
    const place = lastPoint(handed, useMoveDisplayNotation());
    if (!place) return null;
    return (
        <Card
            {...state}
            point={place.point}
            name={t("bookPage.open.sample")}
            move={place.text.join("")}
        />
    );
}
