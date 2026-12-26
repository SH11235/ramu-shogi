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
    flipped: boolean;
    onSelect: (index: number) => void;
}

/** 似た局面の札。知らせは次の札が来る所に出し、札が届いても前の札を動かさない。 */
export function SimilarCards({ search, indexing, kind, flipped, onSelect }: SimilarCardsProps) {
    const { found, status, retry } = search;
    const layout = CARD_LAYOUT[kind];
    const inRow = layout !== "landscape";
    const cell = cn(
        "flex min-h-10 items-center gap-2 py-2 text-sm text-wafuu-sumi",
        inRow && (found.length === 0 ? "col-span-3" : "flex-col justify-center text-xs"),
    );
    const percent =
        indexing && indexing.total > 0 ? Math.floor((100 * indexing.done) / indexing.total) : null;
    return (
        <div className={cn("px-2 md:px-0", inRow && "grid grid-cols-3 gap-1.5 pt-1.5")}>
            {found.map((position, index) => (
                <BookSimilarCard
                    key={position.sfen}
                    position={position}
                    layout={layout}
                    flipBoard={flipped}
                    labels={similarLabels()}
                    onSelect={() => onSelect(index)}
                />
            ))}
            {status === "searching" && (
                <div role="status" className={cell}>
                    <Spinner size="sm" label="" aria-hidden="true" className="text-wafuu-sumi" />
                    {percent === null
                        ? t("bookPage.similar.searching")
                        : t("bookPage.similar.preparing", { n: percent })}
                </div>
            )}
            {status === "failed" && (
                <div role="alert" className={cell}>
                    <span className="text-destructive">{t("bookPage.similar.failed")}</span>
                    <Button variant="outline" onClick={retry}>
                        {t("bookPage.similar.retry")}
                    </Button>
                </div>
            )}
            {status === "done" && found.length === 0 && (
                <p role="status" className={cell}>
                    {t("bookPage.similar.none")}
                </p>
            )}
        </div>
    );
}
