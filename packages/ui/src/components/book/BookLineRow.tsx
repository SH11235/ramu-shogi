import { cn } from "@shogi/design-system";
import type { MouseEvent, ReactNode } from "react";
import { ChevronIcon } from "../chevron-icon";
import { CHANGED_CLASS } from "./BookCandidate";
import { BookNoValue, BookScore } from "./BookText";
import { textWidth } from "./textWidth";

export interface BookLineRowProps {
    /** 省くと、手数を書かない。手順をたどって来たのでない局面に使う。 */
    ply?: number;
    /** `☗7六歩`。手順の始まりの行では、どんな局面か。 */
    name: string;
    /** 省くと、値の所を空ける。null は、定跡にあるが値の無い手。 */
    value?: number | null;
    /** 値の代わりに書く言葉。定跡に無い手などに使う。 */
    note?: string;
    /** 1 手前と同じ `note`。言葉を線に替え、読み上げにだけ残す。 */
    repeats?: boolean;
    /** 評価値が、いま替わった。 */
    changed?: boolean;
    /** 自分で足した手。手の名前のすぐ後に、小さくそう書く。 */
    added?: boolean;
    current: boolean;
    /** まだ指していない、1 位の手で延ばした先。 */
    extended?: boolean;
    /** 同じ局面の、ほかの手の数。読み上げにだけ使う。並べて書くと、手数と読み違える。 */
    more?: number;
    /** ほかの手の一覧を開いている。 */
    opensMore?: boolean;
    onSelect: () => void;
    /** `button` のそばに、ほかの手の一覧を開く。省くと、ボタンを出さない。 */
    onMore?: (button: HTMLElement) => void;
    labels: {
        move: (ply: number, name: string) => string;
        value: (text: string) => string;
        more: string;
        moreAt: (ply: number, n: number) => string;
        added: string;
        noValue: string;
    };
}

/** 「☗3三桂成」まで。これより長い手の名前は、狭い欄の、値の言葉のある行で切れるので、小さい字にする。 */
const LONG_NAME = 70;

/** マウスで押した所にフォーカスが移ると、続けて押した Home・End・Space が、手送りでなくそのボタンに効く。 */
const keepFocus = (event: MouseEvent) => event.preventDefault();

/** 棋譜の 1 手。手数・指し手・評価値・「別の手」を、出る物が変わっても同じ所に置く。 */
export function BookLineRow({
    ply,
    name,
    value,
    note,
    repeats = false,
    changed = false,
    added = false,
    current,
    extended = false,
    more = 0,
    opensMore = false,
    onSelect,
    onMore,
    labels,
}: BookLineRowProps) {
    const label = [
        ply === undefined ? name : labels.move(ply, name),
        typeof value === "number" && labels.value(`${value > 0 ? "+" : ""}${value}`),
        value === null && labels.noValue,
        note,
        added && labels.added,
    ];
    const hasMore = more > 0 && ply !== undefined && onMore !== undefined;
    return (
        <div
            data-book-line=""
            className={cn(
                "group @container relative flex h-full items-center rounded-md text-wafuu-sumi",
                current
                    ? // 評価値の赤と青が読める濃さにする。
                      "bg-wafuu-kin/30 ring-1 ring-inset ring-wafuu-kin"
                    : "[@media(hover:hover)]:hover:bg-muted/60",
            )}
        >
            <button
                type="button"
                aria-label={label.filter(Boolean).join(" ")}
                aria-current={current ? "step" : undefined}
                onMouseDown={keepFocus}
                onClick={onSelect}
                className={cn(
                    "flex h-full min-w-0 flex-1 cursor-pointer items-center rounded-md ps-1 text-left text-sm whitespace-nowrap focus-visible:focus-ring-inset",
                    // 「別の手」が出ている行では、2 つのボタンを重ねず、値との間も空ける。
                    hasMore && current ? "me-15" : "pe-15",
                )}
            >
                <BookLineText
                    ply={ply}
                    name={name}
                    tag={added ? labels.added : undefined}
                    faint={extended}
                    current={current}
                >
                    {note !== undefined ? (
                        repeats ? (
                            <BookNoValue label={note} />
                        ) : (
                            <span className="text-xs">{note}</span>
                        )
                    ) : value === null ? (
                        <BookNoValue label={labels.noValue} />
                    ) : (
                        value !== undefined && (
                            <span className={cn(changed && CHANGED_CLASS)}>
                                <BookScore value={value} faint />
                            </span>
                        )
                    )}
                </BookLineText>
            </button>
            {hasMore && (
                <button
                    type="button"
                    aria-label={labels.moreAt(ply, more)}
                    aria-haspopup="dialog"
                    aria-expanded={opensMore}
                    onMouseDown={keepFocus}
                    onClick={(event) => onMore(event.currentTarget)}
                    className={cn(
                        "absolute right-1.5 h-6 w-11 cursor-pointer rounded-md border border-border bg-background px-0.5 text-xs text-wafuu-sumi hover:bg-wafuu-washi-warm focus-visible:focus-ring after:absolute after:inset-x-0 after:-inset-y-1.5 after:content-['']",
                        !current &&
                            !opensMore &&
                            "invisible group-has-[:focus-visible]:visible [@media(hover:hover)]:group-hover:visible",
                    )}
                >
                    {labels.more}
                </button>
            )}
        </div>
    );
}

interface BookLineTextProps extends Pick<BookLineRowProps, "ply" | "name"> {
    tag?: string;
    faint?: boolean;
    current?: boolean;
    /** 右にそろえて書くもの。 */
    children: ReactNode;
}

function BookLineText({ ply, name, tag, faint, current, children }: BookLineTextProps) {
    return (
        <>
            <span
                className={cn(
                    "w-7 shrink-0 pe-2 text-right font-mono text-xs",
                    !current && "text-wafuu-sumi-light",
                )}
            >
                {ply}
            </span>
            {/* 印が入らなければ、折り返して隠す。手の名前と値は、いつも切らない。 */}
            <span
                className={cn(
                    "flex h-5 min-w-0 flex-1 flex-wrap gap-x-1 overflow-hidden",
                    faint && "text-wafuu-sumi-light",
                )}
            >
                <span className={cn(textWidth(name) > LONG_NAME && "@max-[16rem]:text-xs/5")}>
                    {name}
                </span>
                {tag !== undefined && <span className="text-xs leading-5">{tag}</span>}
            </span>
            <span className="ps-1 text-right">{children}</span>
        </>
    );
}

interface BookLineStopProps {
    ply: number;
    name: string;
    /** 止めたわけ。 */
    note: string;
}

/** 棋譜を止めた手。その手の局面は無いので、押せる行にしない。 */
export function BookLineStop({ ply, name, note }: BookLineStopProps) {
    return (
        <p className="@container flex h-full items-center border-t border-dashed border-border ps-1 pe-15 text-sm whitespace-nowrap text-wafuu-sumi">
            <BookLineText ply={ply} name={name}>
                <span className="text-xs font-semibold">{note}</span>
            </BookLineText>
        </p>
    );
}

const HEADING_CLASS =
    "flex h-full w-full items-end border-b border-border ps-2 pb-1 text-xs font-semibold text-wafuu-sumi";

/** 棋譜の途中で、手順が何かに替わる所の見出し。 */
export function BookLineHeading({ children }: { children: ReactNode }) {
    return <p className={HEADING_CLASS}>{children}</p>;
}

interface BookLineFoldProps {
    open: boolean;
    onPress: () => void;
    children: ReactNode;
}

/** 畳んである手順の見出し。押すと、下にその手を出す。 */
export function BookLineFold({ open, onPress, children }: BookLineFoldProps) {
    return (
        <button
            type="button"
            aria-expanded={open}
            onMouseDown={keepFocus}
            onClick={onPress}
            className={cn(
                HEADING_CLASS,
                "cursor-pointer items-center justify-between pe-2 pb-0 text-left hover:bg-wafuu-washi-warm focus-visible:focus-ring-inset",
            )}
        >
            {children}
            <ChevronIcon expanded={open} />
        </button>
    );
}
