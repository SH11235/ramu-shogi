import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import {
    BookSimilarCard,
    type BookSimilarCardProps,
} from "@shogi/ui/components/book/BookSimilarCard";

/** 見つかった局面に書く言葉。 */
export const positionLabels = (): BookSimilarCardProps["labels"] => ({
    changes: (n) => t("bookPage.similar.changes", { n }),
    turn: (side) =>
        side === "sente" ? t("bookPage.similar.senteTurn") : t("bookPage.similar.goteTurn"),
    hands: t("bookPage.similar.hand"),
    noHands: t("bookPage.similar.noHand"),
    present: (piece) => t("bookPage.similar.present", { piece }),
    absent: (piece) => t("bookPage.similar.absent", { piece }),
    pawnsTraded: (traded, file) =>
        traded ? t("bookPage.similar.traded", { file }) : t("bookPage.similar.untraded", { file }),
    best: t("bookPage.similar.first"),
    noValue: t("bookPage.moves.noValue"),
});

interface PositionCardsProps
    extends Pick<BookSimilarCardProps, "showsHands" | "stacked" | "flipBoard"> {
    positions: readonly (BookSimilarCardProps["position"] & {
        title?: string;
        /** 探した盤と先後が逆に載っている局面。盤を回して、探した盤と同じ絵にする。 */
        mirrored?: boolean;
    })[];
    onSelect: (index: number) => void;
}

/** 見つかった局面の札。入る列の数だけ横に並べる。 */
export function PositionCards({
    positions,
    stacked = false,
    flipBoard = false,
    onSelect,
    ...card
}: PositionCardsProps) {
    const labels = positionLabels();
    return (
        <div
            className={cn(
                "grid",
                stacked
                    ? "grid-cols-[repeat(auto-fill,minmax(11.875rem,1fr))]"
                    : "grid-cols-[repeat(auto-fill,minmax(min(21rem,100%),1fr))]",
            )}
        >
            {positions.map((position, index) => (
                <BookSimilarCard
                    key={position.sfen}
                    {...card}
                    position={position}
                    title={position.title}
                    stacked={stacked}
                    flipBoard={flipBoard !== (position.mirrored ?? false)}
                    labels={labels}
                    onSelect={() => onSelect(index)}
                />
            ))}
        </div>
    );
}
