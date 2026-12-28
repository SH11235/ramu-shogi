import type { BookProgress, RecentBook } from "@shogi/book-client";
import { cn } from "@shogi/design-system";
import { formatDateTime, t } from "@shogi/i18n";
import { useIsMobile } from "@shogi/ui/components/shogi-match/hooks/useMediaQuery";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { Button } from "@shogi/ui/primitives/button";
import { type ReactNode, useState } from "react";
import { seenView } from "../link";
import { isJustOpened, SAMPLE_ID } from "../sample";
import { TEXT_LINK_CLASS } from "../textLink";
import type { BookView } from "../view";
import { type BookWork, workText } from "./bookWorks";
import { RowMenu } from "./RowMenu";
import { bookName, lastPoint, placeName, recentName, startText } from "./text";
import { type Failure, FailureLine, Waiting } from "./Waiting";

/** はじめに並べる数。数が増えても、下の盤の場所を変えないように 1 段に収める。 */
const SHOWN = { phone: 2, other: 3 };

interface PlaceCardProps {
    name: string;
    /** 名前に添える 1 行。見ていた局面。 */
    note: ReactNode;
    /** 見ていた時刻。同じ名前の所を見分ける。 */
    at: number | undefined;
    onOpen: () => void;
    menu?: ReactNode;
    /** 名前の右に置くもの。 */
    children?: ReactNode;
    wide?: boolean;
}

/** 今日なら時刻、前の日なら日付。 */
function seenTime(at: number): string {
    const isToday = new Date(at).toDateString() === new Date().toDateString();
    return isToday
        ? formatDateTime(at, { hour: "numeric", minute: "2-digit" })
        : formatDateTime(at, { month: "numeric", day: "numeric" });
}

/** 前に見ていた所 1 つ。 */
function PlaceCard({ name, note, at, onOpen, menu, children, wide }: PlaceCardProps) {
    // 狭い札では、メニューを名前の行の角に置き、手と時刻の行に札の幅を渡す。
    const corner = menu !== undefined && !wide;
    return (
        <li
            className={cn(
                "relative flex min-w-0 items-center rounded-md border border-input bg-background",
                wide && "max-md:col-span-full",
            )}
        >
            <button
                type="button"
                data-usage-action="book.open"
                className={cn(
                    "flex h-full min-w-0 flex-1 flex-col gap-y-0.5 rounded-md py-2 ps-3 text-left transition-colors hover:bg-muted/50 focus-visible:focus-ring-inset",
                    corner ? "pe-3 md:pe-1" : menu ? "pe-1" : "pe-3",
                )}
                onClick={onOpen}
            >
                <span
                    className={cn(
                        // 横長では、この段が高くなると、下のボタンが画面の外へ出る。
                        "line-clamp-2 max-w-full wrap-anywhere text-sm font-medium text-wafuu-sumi [word-break:auto-phrase] md:landscape:line-clamp-1",
                        corner && "max-md:pe-6",
                    )}
                >
                    {name}
                </span>
                <span className="flex w-full flex-wrap items-baseline gap-x-2 text-sm text-wafuu-sumi tabular-nums">
                    <span className="max-w-full truncate">{note}</span>
                    {at !== undefined && (
                        <span className="ms-auto text-xs text-wafuu-sumi-light">
                            {seenTime(at)}
                        </span>
                    )}
                </span>
            </button>
            {children}
            {menu && (
                <div className={cn(corner && "max-md:absolute max-md:end-0 max-md:top-0")}>
                    {menu}
                </div>
            )}
        </li>
    );
}

/** 見ていた局面。`13手目 ☗1六歩`。 */
function usePlaceNote(place: RecentBook["last"], book: RecentBook) {
    const point = lastPoint(place, useMoveDisplayNotation());
    return place && point && (point.text || startText(place, book));
}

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
    const place = usePlaceNote(handed ?? book.last, book);
    // 渡された局面を開く定跡を選ぶときは、定跡の名前で並べる。
    const name = handed ? bookName(book) : recentName(book);
    const running = work?.state === "running" ? work : null;
    const waiting = opening ?? running;
    // 読んでいる途中のファイルを消すと、保存先に書きかけが残る。
    const disabled = running !== null;
    const done = work?.state === "done" && work.text;
    const note = book.access === "choose" ? t("bookPage.open.needsFile") : place;
    return (
        <PlaceCard
            name={name}
            note={running ? workText(running) : done || note}
            at={book.last?.seenAt ?? book.openedAt}
            onOpen={() => onOpen(false)}
            wide={asking}
            menu={
                <RowMenu
                    name={name}
                    items={[
                        { label: t("bookPage.open.fromStart"), onSelect: () => onOpen(true) },
                        ...(book.stored
                            ? [{ label: t("bookPage.open.saveFile"), disabled, onSelect: onSave }]
                            : [{ label: t("bookPage.open.store"), disabled, onSelect: onStore }]),
                        // 付属の定跡は、消しても次に開くときに取り直すだけ。
                        ...(book.stored && book.id !== SAMPLE_ID
                            ? [
                                  {
                                      label: t("bookPage.open.removeStored"),
                                      disabled,
                                      onSelect: onRemoveStored,
                                  },
                              ]
                            : []),
                        { label: t("bookPage.open.forget"), disabled, onSelect: onForget },
                    ]}
                />
            }
        >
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
            {waiting && <Waiting progress={waiting.progress} />}
        </PlaceCard>
    );
}

interface EarlierItemProps {
    book: RecentBook;
    place: RecentBook["earlier"][number];
    onOpen: () => void;
}

/** 前に渡した棋譜か局面。URL に局面を書かないので、後で開き直す道はここだけになる。 */
function EarlierItem({ book, place, onOpen }: EarlierItemProps) {
    const note = usePlaceNote(place, book);
    return (
        <PlaceCard name={placeName(place, book)} note={note} at={place.seenAt} onOpen={onOpen} />
    );
}

type RecentItemState = Omit<RecentItemProps, "book" | "handed">;

interface RecentBooksProps {
    books: readonly RecentBook[];
    /** 渡された局面。どの定跡も、最後に見ていた局面でなく、ここから開く。 */
    handed: RecentBook["last"];
    /** 定跡ごとの、進み・失敗・操作。 */
    item: (book: RecentBook) => RecentItemState;
    onOpenEarlier: (book: RecentBook, view: BookView) => void;
}

/** 前に開いた定跡と、前に渡した棋譜・局面。見ていた所から続ける。 */
export function RecentBooks({ books, handed, item, onOpenEarlier }: RecentBooksProps) {
    const [all, setAll] = useState(false);
    const limit = useIsMobile() ? SHOWN.phone : SHOWN.other;
    const items = books.map((book) => ({ book, state: item(book) }));
    const earlier = handed
        ? []
        : books.flatMap((book) =>
              book.earlier.flatMap((place) => {
                  const view = seenView(place, book.id);
                  return view && !isJustOpened(view) ? { book, place, view } : [];
              }),
          );
    // 進みや失敗を出している定跡は、数に入らなくても隠さない。
    const shown = items.filter(
        ({ state: { opening, work, failure } }, i) =>
            all || i < limit || opening || work || failure,
    );
    const shownEarlier = all ? earlier : earlier.slice(0, Math.max(0, limit - shown.length));
    const hidden = items.length + earlier.length - shown.length - shownEarlier.length;
    const failures = shown.filter(({ state }) => state.failure !== null);
    return (
        <section className="flex flex-col gap-2">
            {/* 横長では、下の「自分の棋譜・局面で」の行と同じに、見出しの右に並べる。 */}
            <div className="flex flex-col gap-2 md:landscape:flex-row md:landscape:gap-x-4">
                <div className="flex items-center justify-between gap-x-4 md:landscape:min-w-32 md:landscape:flex-col md:landscape:items-start md:landscape:justify-center">
                    <h2 className="text-sm font-medium text-wafuu-sumi">
                        {t("bookPage.open.recent")}
                    </h2>
                    {hidden > 0 && (
                        <button
                            type="button"
                            className={cn(
                                "min-h-10 shrink-0 text-sm max-md:-my-2.5 md:portrait:-my-2.5 md:landscape:min-h-8",
                                TEXT_LINK_CLASS,
                            )}
                            onClick={() => setAll(true)}
                        >
                            {t("bookPage.open.more", { n: hidden })}
                        </button>
                    )}
                </div>
                <ul className="grid grid-cols-2 gap-x-3 gap-y-2 md:grid-cols-3 md:gap-x-4 md:landscape:flex-1">
                    {shown.map(({ book, state }) => (
                        <RecentItem key={book.id} book={book} handed={handed} {...state} />
                    ))}
                    {shownEarlier.map(({ book, place, view }) => (
                        <EarlierItem
                            key={`${book.id} ${place.id}`}
                            book={book}
                            place={place}
                            onOpen={() => onOpenEarlier(book, view)}
                        />
                    ))}
                </ul>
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
