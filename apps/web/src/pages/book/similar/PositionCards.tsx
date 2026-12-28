import type { Square } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import {
    BookSimilarCard,
    type BookSimilarCardProps,
    SIMILAR_CELL,
} from "@shogi/ui/components/book/BookSimilarCard";
import { squares } from "../image/reading";
import { rem } from "../layout";

/** 見つかった局面に書く言葉。 */
export const positionLabels = (): BookSimilarCardProps["labels"] => ({
    changes: (n) => t("bookPage.similar.changes", { n }),
    turn: (side) =>
        side === "sente" ? t("bookPage.similar.senteTurn") : t("bookPage.similar.goteTurn"),
    turnToo: t("bookPage.similar.turnToo"),
    turnOnly: t("bookPage.similar.turnOnly"),
    hands: t("bookPage.similar.hand"),
    noHands: t("bookPage.similar.noHand"),
    now: (found: string, now: string) => t("bookPage.similar.now", { found, now }),
    present: (piece) => t("bookPage.similar.present", { piece }),
    absent: (piece) => t("bookPage.similar.absent", { piece }),
    pawnsTraded: (traded, file) =>
        traded ? t("bookPage.similar.traded", { file }) : t("bookPage.similar.untraded", { file }),
    best: t("bookPage.similar.first"),
    noValue: t("bookPage.moves.noValue"),
});

interface PositionCardsProps
    extends Pick<
        BookSimilarCardProps,
        "showsHands" | "saysTurn" | "stacked" | "flipBoard" | "cell"
    > {
    positions: readonly (BookSimilarCardProps["position"] & {
        title?: string;
        /** 探した盤と先後が逆に載っている局面。盤を回して、探した盤と同じ絵にする。 */
        mirrored?: boolean;
    })[];
    /** 探した盤で駒のある升。 */
    tinted?: ReadonlySet<string>;
    onSelect: (index: number) => void;
}

const opposite = (tinted?: ReadonlySet<string>) =>
    tinted && new Set([...tinted].map((square) => squares[80 - squares.indexOf(square as Square)]));

/** 見つかった局面の札。入る列の数だけ横に並べる。 */
export function PositionCards({
    positions,
    stacked = false,
    flipBoard = false,
    tinted,
    onSelect,
    ...card
}: PositionCardsProps) {
    const labels = positionLabels();
    /** 盤と、そのまわりの線と余白。 */
    const width = 9 * (card.cell ?? SIMILAR_CELL) + 20;
    return (
        <div
            className={cn(
                "grid gap-2",
                !stacked && "grid-cols-[repeat(auto-fill,minmax(min(21rem,100%),1fr))]",
            )}
            style={
                stacked
                    ? { gridTemplateColumns: `repeat(auto-fill,minmax(${rem(width)},1fr))` }
                    : undefined
            }
        >
            {positions.map((position, index) => (
                <BookSimilarCard
                    key={position.sfen}
                    {...card}
                    position={position}
                    title={position.title}
                    stacked={stacked}
                    flipBoard={flipBoard !== (position.mirrored ?? false)}
                    tinted={position.mirrored ? opposite(tinted) : tinted}
                    labels={labels}
                    onSelect={() => onSelect(index)}
                />
            ))}
        </div>
    );
}
