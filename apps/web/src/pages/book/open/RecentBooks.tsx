import { formatFileSize } from "@shogi/app-core";
import type { BookProgress, RecentBook } from "@shogi/book-client";
import { t } from "@shogi/i18n";
import { BookMiniBoard } from "@shogi/ui/components/book/BookBoards";
import { SECTION_TITLE_CLASS } from "@shogi/ui/components/heading-styles";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { Button } from "@shogi/ui/primitives/button";
import { ListRows, ListRowText, listRowTargetClassName } from "@shogi/ui/primitives/list-row";
import { type BookWork, workText } from "./bookWorks";
import { RowMenu } from "./RowMenu";
import { bookName, lastPoint, placeName, positionsText } from "./text";
import { FailureLine, Waiting } from "./Waiting";

const NO_MARKS: ReadonlySet<string> = new Set();

export interface RowFailure {
    text: string;
    /** 次の一手が無ければ省く。 */
    action?: { label: string; onSelect: () => void };
}

interface RecentRowProps {
    book: RecentBook;
    handed: RecentBook["last"];
    /** この定跡を開いている間だけ。 */
    opening: { progress: BookProgress | null } | null;
    /** ブラウザに残す・ファイルに保存する仕事。 */
    work: BookWork | null;
    failure: RowFailure | null;
    /** 前の続きを開くのに、ファイルを読む許可が要る。 */
    asking: boolean;
    onOpen: (fromStart: boolean) => void;
    onStore: () => void;
    onSave: () => void;
    onRemoveStored: (trigger: HTMLButtonElement | null) => void;
    onForget: (trigger: HTMLButtonElement | null) => void;
}

function RecentRow({
    book,
    handed,
    opening,
    work,
    failure,
    asking,
    onOpen,
    onStore,
    onSave,
    onRemoveStored,
    onForget,
}: RecentRowProps) {
    const last = lastPoint(handed ?? book.last, useMoveDisplayNotation());
    const name = placeName(book.last, book);
    const running = work?.state === "running" ? work : null;
    const waiting = opening ?? running;
    // 読んでいる途中のファイルを消すと、保存先に書きかけが残る。
    const disabled = running !== null;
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
                                {running && <span>{workText(running)}</span>}
                                {last?.text && <span>{last.text}</span>}
                                {name !== bookName(book) && <span>{bookName(book)}</span>}
                                {book.positions !== null && (
                                    <span>{positionsText(book.positions)}</span>
                                )}
                                {book.addedMoves > 0 && (
                                    <span>
                                        {t("bookPage.export.added", { n: book.addedMoves })}
                                    </span>
                                )}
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
                    <span role="status" className="text-xs text-wafuu-sumi-light">
                        {work?.state === "done" && work.text}
                    </span>
                    {book.access === "choose" && !failure && (
                        <Button variant="outline" onClick={() => onOpen(false)}>
                            {t("bookPage.open.chooseAgain")}
                        </Button>
                    )}
                    {asking && (
                        <Button data-usage-action="book.open" onClick={() => onOpen(false)}>
                            {t("bookPage.open.open")}
                        </Button>
                    )}
                    <RowMenu
                        name={bookName(book)}
                        items={[
                            {
                                label: t("bookPage.open.fromStart"),
                                onSelect: () => onOpen(true),
                            },
                            ...(book.stored
                                ? [
                                      {
                                          label: t("bookPage.open.saveFile"),
                                          disabled,
                                          onSelect: onSave,
                                      },
                                      {
                                          label: t("bookPage.open.removeStored"),
                                          disabled,
                                          onSelect: onRemoveStored,
                                      },
                                  ]
                                : [
                                      {
                                          label: t("bookPage.open.store"),
                                          disabled,
                                          onSelect: onStore,
                                      },
                                  ]),
                            { label: t("bookPage.open.forget"), disabled, onSelect: onForget },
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
    /** 渡された局面。どの行も、最後に見ていた局面でなく、ここから開く。 */
    handed: RecentBook["last"];
    /** 行ごとの、進み・失敗・操作。 */
    row: (book: RecentBook) => Omit<RecentRowProps, "book" | "handed">;
}

export function RecentBooks({ books, handed, row }: RecentBooksProps) {
    return (
        <section className="flex flex-col gap-3">
            <h2 className={SECTION_TITLE_CLASS}>{t("bookPage.open.recent")}</h2>
            <ListRows>
                {books.map((book) => (
                    <RecentRow key={book.id} book={book} handed={handed} {...row(book)} />
                ))}
            </ListRows>
        </section>
    );
}
