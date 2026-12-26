import type { BookProgress } from "@shogi/book-client";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { BookSimilarCard } from "@shogi/ui/components/book/BookSimilarCard";
import { Button } from "@shogi/ui/primitives/button";
import { Spinner } from "@shogi/ui/primitives/spinner";
import type { BookLayoutKind } from "../layout";
import type { SimilarSearch } from "./useSimilar";

/** 札に書く言葉。 */
const similarLabels = () => ({
    first: t("bookPage.similar.first"),
    score: t("bookPage.similar.score"),
    noValue: t("bookPage.moves.noValue"),
    hand: t("bookPage.similar.hand"),
    more: (n: number) => t("bookPage.similar.more", { n }),
    places: (n: number) => t("bookPage.similar.places", { n }),
    turn: (side: "sente" | "gote") =>
        side === "sente" ? t("bookPage.similar.senteTurn") : t("bookPage.similar.goteTurn"),
    difference: (text: string) => t("bookPage.similar.difference", { text }),
    present: (piece: string) => t("bookPage.similar.present", { piece }),
    absent: (piece: string) => t("bookPage.similar.absent", { piece }),
    pawnsTraded: (traded: boolean, file: string) =>
        traded ? t("bookPage.similar.traded", { file }) : t("bookPage.similar.untraded", { file }),
});

const CARD_LAYOUT = {
    phone: "mobile",
    tall: "portrait",
    wide: "landscape",
    middle: "landscape",
} as const satisfies Record<BookLayoutKind, string>;

interface SimilarCardsProps {
    search: SimilarSearch;
    /** 定跡の索引を作っている間だけ。 */
    indexing: BookProgress | null;
    kind: BookLayoutKind;
    /** 欄の幅が余っているとき、横に並べて大きくする小盤の 1 マス。 */
    largeCell?: number;
    flipped: boolean;
    onSelect: (index: number) => void;
}

/** 似た局面の札。知らせは次の札が来る所に出し、札が届いても前の札を動かさない。 */
export function SimilarCards({
    search,
    indexing,
    kind,
    largeCell,
    flipped,
    onSelect,
}: SimilarCardsProps) {
    const { found, status, slow, percent, stop, retry } = search;
    const layout = largeCell ? "portrait" : CARD_LAYOUT[kind];
    const inRow = layout !== "landscape";
    const cell = cn(
        "flex min-h-14 items-center gap-2 text-sm text-wafuu-sumi",
        inRow &&
            (found.length === 0 ? "col-span-3" : "flex-col justify-center text-center text-xs"),
    );
    const searching = status === "searching";
    const none = status === "done" && found.length === 0;
    const prepared =
        indexing && indexing.total > 0 ? Math.floor((100 * indexing.done) / indexing.total) : null;
    return (
        <div
            className={cn(
                "px-2 md:px-0",
                inRow && "grid grid-cols-3 pt-1.5",
                inRow && (largeCell ? "gap-3" : "gap-1.5"),
            )}
        >
            {found.map((position, index) => (
                <BookSimilarCard
                    key={position.sfen}
                    position={position}
                    layout={layout}
                    cellSize={largeCell}
                    flipBoard={flipped}
                    labels={similarLabels()}
                    onSelect={() => onSelect(index)}
                />
            ))}
            <div className={status === "done" && !none ? "sr-only" : cell}>
                {searching && (
                    <Spinner size="sm" label="" aria-hidden="true" className="text-wafuu-sumi" />
                )}
                {/* 進みの数まで読み上げないように、状態の言葉だけを入れる。 */}
                <span role="status" className="empty:absolute">
                    {searching &&
                        (prepared === null
                            ? t("bookPage.similar.searching")
                            : t("bookPage.similar.preparing", { n: prepared }))}
                    {none && t("bookPage.similar.none")}
                    {status === "done" && !none && t("bookPage.similar.found", { n: found.length })}
                </span>
                {searching && slow && percent !== null && (
                    <span className="font-mono">{percent}%</span>
                )}
                {status === "failed" && (
                    <span role="alert" className="text-destructive">
                        {t("bookPage.similar.failed")}
                    </span>
                )}
                {/* 押した後もフォーカスが残るように、やめるのと探し直すのは同じボタンにする。 */}
                {(searching ? slow : status !== "done") && (
                    <Button variant="outline" onClick={searching ? stop : retry}>
                        {searching
                            ? t("bookPage.similar.stop")
                            : status === "stopped" && found.length === 0
                              ? t("bookPage.similar.search")
                              : t("bookPage.similar.retry")}
                    </Button>
                )}
            </div>
        </div>
    );
}
