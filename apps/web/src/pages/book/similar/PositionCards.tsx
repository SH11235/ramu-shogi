import type { Square } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import {
    BookSimilarCard,
    type BookSimilarCardProps,
} from "@shogi/ui/components/book/BookSimilarCard";
import { squares } from "../image/reading";

/** 見つかった局面に書く言葉。 */
export const positionLabels = (): BookSimilarCardProps["labels"] => ({
    changes: (n) => t("bookPage.similar.changes", { n }),
    turn: (side) =>
        side === "sente" ? t("bookPage.similar.senteTurn") : t("bookPage.similar.goteTurn"),
    turnIs: (side) =>
        side === "sente" ? t("bookPage.similar.turnSente") : t("bookPage.similar.turnGote"),
    placed: (piece, square) => t("bookPage.similar.placed", { piece, square }),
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
    extends Pick<BookSimilarCardProps, "showsHands" | "stacked" | "flipBoard" | "cell"> {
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
                    tinted={position.mirrored ? opposite(tinted) : tinted}
                    labels={labels}
                    onSelect={() => onSelect(index)}
                />
            ))}
        </div>
    );
}
