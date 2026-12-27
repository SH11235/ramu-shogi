import type { BookProgress, RecentBook } from "@shogi/book-client";
import { t } from "@shogi/i18n";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { Button } from "@shogi/ui/primitives/button";
import { useState } from "react";
import { type BookWork, workText } from "./bookWorks";
import { RowMenu } from "./RowMenu";
import { lastPoint, recentName } from "./text";
import { type Failure, FailureLine, Waiting } from "./Waiting";

/** はじめに並べる数。 */
const SHOWN = 3;

interface RecentItemProps {
    book: RecentBook;
    handed: RecentBook["last"];
    /** この定跡を開いている間だけ。 */
    opening: { progress: BookProgress | null } | null;
    /** ブラウザに残す・ファイルに保存する仕事。 */
    work: BookWork | null;
    failure: Failure | null;
    /** 前の続きを開くのに、ファイルを読む許可が要る。 */
    asking: boolean;
    onOpen: (fromStart: boolean) => void;
    onStore: () => void;
    onSave: () => void;
    onRemoveStored: (trigger: HTMLButtonElement | null) => void;
    onForget: (trigger: HTMLButtonElement | null) => void;
}

function RecentItem({
    book,
    handed,
    opening,
    work,
    asking,
    onOpen,
    onStore,
    onSave,
    onRemoveStored,
    onForget,
}: RecentItemProps) {
    const last = lastPoint(handed ?? book.last, useMoveDisplayNotation());
    const name = recentName(book);
    const running = work?.state === "running" ? work : null;
    const waiting = opening ?? running;
    // 読んでいる途中のファイルを消すと、保存先に書きかけが残る。
    const disabled = running !== null;
    const done = work?.state === "done" && work.text;
    const place = last && (last.text || t("bookPage.viewer.start"));
    return (
        <li className="relative flex min-w-0 items-center rounded-md border border-input">
            <button
                type="button"
                data-usage-action="book.open"
                className="flex h-full min-h-11 min-w-0 flex-1 items-baseline gap-x-2 rounded-md px-3 py-2 text-left transition-colors hover:bg-muted/50 focus-visible:focus-ring-inset md:flex-col md:gap-y-0.5"
                onClick={() => onOpen(false)}
            >
                <span className="max-w-full truncate text-sm font-medium text-wafuu-sumi">
                    {name}
                </span>
                <span className="max-w-full shrink-0 truncate text-xs text-wafuu-sumi-light tabular-nums">
                    {running
                        ? workText(running)
                        : done || (book.access === "choose" ? t("bookPage.open.needsFile") : place)}
                </span>
            </button>
            <span role="status" className="sr-only">
                {done}
            </span>
            {asking && (
                <Button
                    variant="outline"
                    size="sm"
                    data-usage-action="book.open"
                    onClick={() => onOpen(false)}
                >
                    {t("bookPage.open.open")}
                </Button>
            )}
            <RowMenu
                name={name}
                items={[
                    { label: t("bookPage.open.fromStart"), onSelect: () => onOpen(true) },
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
                        : [{ label: t("bookPage.open.store"), disabled, onSelect: onStore }]),
                    { label: t("bookPage.open.forget"), disabled, onSelect: onForget },
                ]}
            />
            {waiting && <Waiting progress={waiting.progress} />}
        </li>
    );
}

type RecentItemState = Omit<RecentItemProps, "book" | "handed">;

interface RecentBooksProps {
    books: readonly RecentBook[];
    /** 渡された局面。どの定跡も、最後に見ていた局面でなく、ここから開く。 */
    handed: RecentBook["last"];
    /** 定跡ごとの、進み・失敗・操作。 */
    item: (book: RecentBook) => RecentItemState;
}

/** 前に開いた定跡。続きから開く。 */
export function RecentBooks({ books, handed, item }: RecentBooksProps) {
    const [all, setAll] = useState(false);
    const items = books.map((book) => ({ book, state: item(book) }));
    // 進みや失敗を出している定跡は、数に入らなくても隠さない。
    const shown = items.filter(
        ({ state: { opening, work, failure } }, i) =>
            all || i < SHOWN || opening || work || failure,
    );
    const hidden = items.length - shown.length;
    const failures = shown.filter(({ state }) => state.failure !== null);
    return (
        <section className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 md:flex-nowrap">
                <h2 className="shrink-0 text-sm font-medium text-wafuu-sumi">
                    {t("bookPage.open.recent")}
                </h2>
                <ul className="order-last grid w-full min-w-0 gap-2 md:order-none md:flex-1 md:grid-cols-3">
                    {shown.map(({ book, state }) => (
                        <RecentItem key={book.id} book={book} handed={handed} {...state} />
                    ))}
                </ul>
                {hidden > 0 && (
                    <button
                        type="button"
                        className="min-h-10 shrink-0 rounded-md text-sm text-wafuu-sumi underline underline-offset-4 transition-colors hover:text-wafuu-shu focus-visible:focus-ring"
                        onClick={() => setAll(true)}
                    >
                        {t("bookPage.open.more", { n: hidden })}
                    </button>
                )}
            </div>
            {failures.map(({ book, state: { failure } }) => (
                <div key={book.id} className="flex flex-wrap items-center gap-x-3 text-sm">
                    <span className="min-w-0 truncate font-medium text-wafuu-sumi">
                        {recentName(book)}
                    </span>
                    {failure && <FailureLine {...failure} />}
                </div>
            ))}
        </section>
    );
}
