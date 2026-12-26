import { formatFileSize } from "@shogi/app-core";
import type { BookProgress, RecentBook } from "@shogi/book-client";
import { t } from "@shogi/i18n";
import { BookMiniBoard } from "@shogi/ui/components/book/BookBoards";
import { SECTION_TITLE_CLASS } from "@shogi/ui/components/heading-styles";
import { Button } from "@shogi/ui/primitives/button";
import { ListRows, ListRowText, listRowTargetClassName } from "@shogi/ui/primitives/list-row";
import { RowMenu } from "./RowMenu";
import { bookName, lastPoint, positionsText } from "./text";
import { FailureLine, Waiting } from "./Waiting";

const NO_MARKS: ReadonlySet<string> = new Set();

export interface RowFailure {
    text: string;
    action: { label: string; onSelect: () => void };
}

interface RecentRowProps {
    book: RecentBook;
    /** この定跡を開いている・端末に置いている間の進み。 */
    waiting: { progress: BookProgress | null } | null;
    failure: RowFailure | null;
    onOpen: (fromStart: boolean) => void;
    onStore: () => void;
    onRemoveStored: () => void;
    onForget: (trigger: HTMLButtonElement | null) => void;
}

function RecentRow({
    book,
    waiting,
    failure,
    onOpen,
    onStore,
    onRemoveStored,
    onForget,
}: RecentRowProps) {
    const last = lastPoint(book.last);
    const name = bookName(book);
    return (
        <li className="relative border-b border-border">
            <div className="flex min-h-14 items-stretch gap-1 md:min-h-26">
                <button
                    type="button"
                    data-usage-action="book.open"
                    className={listRowTargetClassName}
                    onClick={() => onOpen(false)}
                >
                    {last && (
                        <span className="hidden md:block">
                            <BookMiniBoard sfen={last.point.sfen} cellSize={10} marked={NO_MARKS} />
                        </span>
                    )}
                    <ListRowText
                        title={name}
                        meta={
                            <>
                                {book.positions !== null && (
                                    <span>{positionsText(book.positions)}</span>
                                )}
                                {last?.text && <span>{last.text}</span>}
                                {book.stored && (
                                    <span>
                                        {t("bookPage.open.stored", {
                                            size: formatFileSize(book.bytes),
                                        })}
                                    </span>
                                )}
                            </>
                        }
                    />
                </button>
                <div className="flex shrink-0 items-center gap-1 pr-1">
                    {book.access === "choose" && !failure && (
                        <Button variant="outline" onClick={() => onOpen(false)}>
                            {t("bookPage.open.chooseAgain")}
                        </Button>
                    )}
                    <RowMenu
                        name={name}
                        items={[
                            {
                                label: t("bookPage.open.fromStart"),
                                onSelect: () => onOpen(true),
                            },
                            book.stored
                                ? {
                                      label: t("bookPage.open.removeStored"),
                                      onSelect: onRemoveStored,
                                  }
                                : { label: t("bookPage.open.store"), onSelect: onStore },
                            { label: t("bookPage.open.forget"), onSelect: onForget },
                        ]}
                    />
                </div>
            </div>
            {failure && (
                <div className="px-2 pb-2">
                    <FailureLine {...failure} />
                </div>
            )}
            {waiting && <Waiting progress={waiting.progress} />}
        </li>
    );
}

interface RecentBooksProps {
    books: readonly RecentBook[];
    /** 行ごとの、進み・失敗・操作。 */
    row: (book: RecentBook) => Omit<RecentRowProps, "book">;
}

export function RecentBooks({ books, row }: RecentBooksProps) {
    return (
        <section className="flex flex-col gap-3">
            <h2 className={SECTION_TITLE_CLASS}>{t("bookPage.open.recent")}</h2>
            <ListRows>
                {books.map((book) => (
                    <RecentRow key={book.id} book={book} {...row(book)} />
                ))}
            </ListRows>
        </section>
    );
}
