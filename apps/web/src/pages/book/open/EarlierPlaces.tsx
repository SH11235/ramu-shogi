import type { RecentBook } from "@shogi/book-client";
import { t } from "@shogi/i18n";
import { SECTION_TITLE_CLASS } from "@shogi/ui/components/heading-styles";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { ListRows, ListRowText, listRowTargetClassName } from "@shogi/ui/primitives/list-row";
import { seenView } from "../link";
import type { BookView } from "../view";
import { bookName, lastPoint, placeName } from "./text";

const SHOWN = 3;

interface EarlierPlacesProps {
    books: readonly RecentBook[];
    onOpen: (book: RecentBook, view: BookView) => void;
}

/** 前に渡した棋譜と局面。URL に局面を書かないので、後で開き直す道はここだけになる。 */
export function EarlierPlaces({ books, onOpen }: EarlierPlacesProps) {
    const notation = useMoveDisplayNotation();
    const places = books
        .flatMap((book) =>
            book.earlier.flatMap((place) => {
                const view = seenView(place, book.id);
                const last = lastPoint(place, notation);
                return view ? { book, place, view, last } : [];
            }),
        )
        .slice(0, SHOWN);
    if (places.length === 0) return null;
    return (
        <section className="flex flex-col gap-3">
            <h2 className={SECTION_TITLE_CLASS}>{t("bookPage.open.earlier")}</h2>
            <ListRows>
                {places.map(({ book, place, view, last }) => (
                    <li
                        key={`${book.id} ${place.id}`}
                        className="flex min-h-14 border-b border-border"
                    >
                        <button
                            type="button"
                            data-usage-action="book.open"
                            className={listRowTargetClassName}
                            onClick={() => onOpen(book, view)}
                        >
                            <ListRowText
                                title={placeName(place, book)}
                                meta={
                                    <>
                                        {last?.text && <span>{last.text}</span>}
                                        <span>{bookName(book)}</span>
                                    </>
                                }
                            />
                        </button>
                    </li>
                ))}
            </ListRows>
        </section>
    );
}
