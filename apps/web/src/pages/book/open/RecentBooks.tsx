import type { BookProgress, RecentBook, SeenPlace } from "@shogi/book-client";
import { cn } from "@shogi/design-system";
import { formatDateTime, t } from "@shogi/i18n";
import { useIsMobile, useMediaQuery } from "@shogi/ui/components/shogi-match/hooks/useMediaQuery";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { Button } from "@shogi/ui/primitives/button";
import { type ComponentProps, Fragment, type ReactElement, type ReactNode, useState } from "react";
import { SECTION_TITLE_CLASS } from "../../../components/PageHeading";
import { SAMPLE_ID } from "../sample";
import { TEXT_LINK_CLASS } from "../textLink";
import { type BookView, searchedFrom } from "../view";
import { type BookWork, workText } from "./bookWorks";
import { RowMenu } from "./RowMenu";
import { bookName, lastPoint, listedView, placeName, recentName, startText } from "./text";
import { type Failure, FailureLine, Waiting } from "./Waiting";

/** 今日なら時刻、前の日なら日付。 */
function seenTime(at: number): string {
    const isToday = new Date(at).toDateString() === new Date().toDateString();
    return isToday
        ? formatDateTime(at, { hour: "numeric", minute: "2-digit" })
        : formatDateTime(at, { month: "numeric", day: "numeric" });
}

interface PlaceCardProps {
    /** 分けてあれば、その 1 つずつを縮める。 */
    name: readonly string[];
    book: RecentBook;
    /** 見ていた局面。 */
    place: RecentBook["last"];
    /** 見ていた局面の代わりに出す、進みや、開く前に要ること。 */
    status?: string | false;
    opening: { progress: BookProgress | null } | null;
    onOpen: () => void;
    menu: ComponentProps<typeof RowMenu>["items"];
    /** 名前の右に置くもの。 */
    children?: ReactNode;
    /** 2 枚分の幅にする。 */
    wide?: boolean;
}

/** 前に見ていた所 1 つ。名前の下に、見ていた局面と時刻。 */
function PlaceCard({
    name,
    book,
    place,
    status,
    opening,
    onOpen,
    menu,
    children,
    wide,
}: PlaceCardProps) {
    const point = lastPoint(place, useMoveDisplayNotation());
    const note = place && point && (point.text.length ? point.text : [startText(place, book)]);
    const time = seenTime(place?.seenAt ?? book.openedAt);
    return (
        <li
            className={cn(
                "relative flex min-w-0 items-center rounded-md border border-input bg-background",
                wide && "col-span-2",
            )}
        >
            <button
                type="button"
                data-usage-action="book.open"
                className="flex h-full min-w-0 flex-1 flex-col justify-between rounded-md px-3 py-0.5 text-left text-sm text-wafuu-sumi transition-colors hover:bg-muted/50 focus-visible:focus-ring-inset"
                onClick={onOpen}
            >
                {/* 2 人の名前に幅を等しく配り、短いほうが余らせた分を長いほうに回す。スマホは 1 人 1 行。 */}
                <span
                    className={cn(
                        "flex w-full flex-wrap gap-x-1 font-medium md:grid md:grid-cols-[fit-content(100%)_fit-content(100%)]",
                        !wide && "pe-6",
                    )}
                >
                    {name.map((part) => (
                        <span
                            key={part}
                            className={cn(
                                "max-w-full truncate",
                                name.length === 1 &&
                                    "max-md:line-clamp-2 max-md:wrap-anywhere max-md:whitespace-normal max-md:[word-break:auto-phrase]",
                            )}
                        >
                            {part}
                        </span>
                    ))}
                </span>
                {/* 入らない幅では、後ろのものから折り返して隠れる。 */}
                <span className="flex h-5 w-full flex-wrap items-baseline gap-x-1 overflow-hidden tabular-nums">
                    {(status ? [status] : note)?.map((part) => (
                        <span key={part} className="max-w-full truncate">
                            {part}
                        </span>
                    ))}
                    {/* 同じ名前の所を見分ける。 */}
                    <span className="ms-auto ps-1 font-mono text-xs text-wafuu-sumi-light">
                        {time}
                    </span>
                </span>
            </button>
            {children}
            <RowMenu
                name={`${name.join("")} ${time}`}
                items={menu}
                // 名前の行の角に寄せ、札の幅いっぱいに使う下の行には、押せる所を重ねない。
                className={cn(
                    !wide && "absolute end-0 -top-1.5 h-8 items-end pb-0.5 hover:bg-transparent",
                )}
            />
            {opening && <Waiting progress={opening.progress} />}
        </li>
    );
}

/** 前に開いた定跡 1 冊と、一緒に並べる所。 */
interface Listed {
    book: RecentBook;
    /** 定跡の札に出す、見ていた所。出さなければ null。 */
    shown: SeenPlace | null;
    /** 1 つずつ札にする、ほかの所。 */
    others: readonly SeenPlace[];
}

interface RecentItemProps extends Pick<Listed, "book" | "shown"> {
    handed: RecentBook["last"];
    /** この定跡を開いている間だけ。 */
    opening: { progress: BookProgress | null } | null;
    /** この定跡のどれかの札を開いている間。消すと、開けなかったときに戻る札が無い。 */
    isLocked: boolean;
    /** ブラウザに残す・ファイルに保存する仕事。 */
    work: BookWork | null;
    /** 前の続きを開くのに、ファイルを読む許可が要る。 */
    asking: boolean;
    onOpen: (fromStart: boolean) => void;
    onStore: () => void;
    onSave: () => void;
    onRemoveStored: (trigger: HTMLButtonElement | null) => void;
    onForget: (trigger: HTMLButtonElement | null) => void;
}

/** 前に開いた定跡の名前。渡された局面を開く定跡を選ぶときは、どれも定跡の名前で並べる。 */
const itemName = (book: RecentBook, handed: RecentBook["last"]) =>
    handed ? [bookName(book)] : recentName(book);

function RecentItem({
    book,
    shown,
    handed,
    opening,
    isLocked,
    work,
    asking,
    onOpen,
    onStore,
    onSave,
    onRemoveStored,
    onForget,
}: RecentItemProps) {
    const running = work?.state === "running" ? work : null;
    // 読んでいる途中のファイルを消すと、保存先に書きかけが残る。
    const disabled = running !== null;
    const done = work?.state === "done" && work.text;
    const needsFile = book.access === "choose" && t("bookPage.open.needsFile");
    return (
        <PlaceCard
            name={itemName(book, handed)}
            book={book}
            place={handed ?? shown}
            status={running ? workText(running) : done || needsFile}
            opening={opening ?? running}
            onOpen={() => onOpen(false)}
            wide={asking}
            menu={[
                { label: t("bookPage.open.fromStart"), onSelect: () => onOpen(true) },
                book.stored
                    ? { label: t("bookPage.open.saveFile"), disabled, onSelect: onSave }
                    : { label: t("bookPage.open.store"), disabled, onSelect: onStore },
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
                {
                    label: t("bookPage.open.forget"),
                    disabled: disabled || isLocked,
                    onSelect: onForget,
                },
            ]}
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
        </PlaceCard>
    );
}

/** 開けなかったときの、理由と次の一手。 */
type Failing = { failure: Failure | null };

interface RecentBooksProps<T extends Listed> {
    listed: readonly T[];
    /** 渡された局面。どの定跡も、最後に見ていた局面でなく、ここから開く。 */
    handed: RecentBook["last"];
    /** 定跡の札の、進み・失敗・操作。 */
    item: (listed: T) => Omit<RecentItemProps, "book" | "shown" | "handed"> & Failing;
    /** 前に渡した棋譜か局面の札の、進み・失敗・操作。 */
    other: (
        listed: T,
        place: SeenPlace,
        view: BookView,
    ) => Pick<RecentItemProps, "opening" | "isLocked"> &
        Failing & { onOpen: () => void; onForget: () => void };
}

/** 並べる札 1 つ。 */
interface Entry extends Failing {
    key: string;
    name: readonly string[];
    isBusy: boolean;
    wide: boolean;
    /** 棋譜ではない、1 つの局面。 */
    loose?: boolean;
    card: ReactElement;
}

/** 札の列ごとの、理由の寄せ方。札の真下に出す。 */
const FAILURE_SIDE = { start: "justify-start", center: "justify-center", end: "justify-end" };

/** 前に開いた定跡と、前に渡した棋譜・局面。見ていた所から続ける。 */
export function RecentBooks<T extends Listed>({
    listed,
    handed,
    item,
    other,
}: RecentBooksProps<T>) {
    const [all, setAll] = useState(false);
    const phone = useIsMobile();
    const landscape = useMediaQuery("(orientation: landscape)");
    // 横長は見出しの右に 3 枚。
    const columns = landscape && !phone ? 3 : 2;

    function bookEntry(row: T): Entry {
        const { failure, ...state } = item(row);
        const { book, shown } = row;
        return {
            key: book.id,
            name: itemName(book, handed),
            isBusy: Boolean(state.opening || state.work),
            wide: state.asking,
            failure,
            card: <RecentItem book={book} shown={shown} handed={handed} {...state} />,
        };
    }

    /** URL に局面を書かないので、後で開き直す道はここだけになる。 */
    function otherEntry(row: T, place: SeenPlace): Entry[] {
        const { book } = row;
        const view = listedView(place, book);
        if (!view) return [];
        const { opening, isLocked, failure, onOpen, onForget } = other(row, place, view);
        const name = placeName(place, book);
        const menu = [{ label: t("bookPage.open.forget"), disabled: isLocked, onSelect: onForget }];
        return [
            {
                key: `${book.id} ${place.id}`,
                name,
                isBusy: opening !== null,
                wide: false,
                loose: searchedFrom(view).opened.from !== "kifu",
                failure,
                card: <PlaceCard {...{ name, book, place, opening, onOpen, menu }} />,
            },
        ];
    }

    const others = listed.flatMap((row) => row.others.flatMap((place) => otherEntry(row, place)));
    // 局面をいくつか調べただけで、渡した棋譜が一覧の奥へ隠れないようにする。
    const entries = [
        ...listed.map(bookEntry),
        ...others.filter(({ loose }) => !loose),
        ...others.filter(({ loose }) => loose),
    ];
    /** 2 枚分の幅の札は先頭にあり、後ろの札の列を 1 つずらす。 */
    const shift = entries.some(({ wide }) => wide) ? 1 : 0;
    // 数が増えても、下の盤の場所を変えないように 1 段に収める。
    const limit = columns - shift;
    // 進みや失敗を出している札は、数に入らなくても隠さない。
    const shown = entries.filter(({ isBusy, failure }, i) => all || i < limit || isBusy || failure);
    const hidden = entries.length - shown.length;
    function sideOf(index: number): keyof typeof FAILURE_SIDE {
        const column = index === 0 ? 0 : (index + shift) % columns;
        if (column === 0) return "start";
        return column === columns - 1 ? "end" : "center";
    }
    return (
        <section className="grid gap-x-4 gap-y-1.5 md:landscape:grid-cols-4 md:portrait:grid-cols-3">
            <div className="flex items-center justify-between gap-x-4 md:h-11">
                <h2 className={SECTION_TITLE_CLASS}>{t("bookPage.open.recent")}</h2>
                {hidden > 0 && (
                    <button
                        type="button"
                        className={cn("min-h-11 shrink-0 text-sm max-md:-my-3", TEXT_LINK_CLASS)}
                        onClick={() => setAll(true)}
                    >
                        {t("bookPage.open.more", { n: hidden })}
                    </button>
                )}
            </div>
            {/* 理由の行の後ろの札は、押した札の段の空きへ詰める。 */}
            <ul className="grid grid-flow-row-dense grid-cols-2 gap-x-3 gap-y-2 md:gap-x-4 md:landscape:col-span-3 md:landscape:grid-cols-3 md:portrait:col-span-2">
                {shown.map(({ key, name, card, failure }, i) => (
                    <Fragment key={key}>
                        {card}
                        {failure && (
                            <li className={cn("col-span-full flex", FAILURE_SIDE[sideOf(i)])}>
                                <FailureLine name={name.join("")} {...failure} />
                            </li>
                        )}
                    </Fragment>
                ))}
            </ul>
        </section>
    );
}
