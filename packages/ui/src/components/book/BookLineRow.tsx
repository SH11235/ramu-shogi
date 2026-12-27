import { cn } from "@shogi/design-system";
import type { MouseEvent, ReactNode } from "react";
import { ChevronIcon } from "../chevron-icon";
import { BookNoValue, BookScore, FitText } from "./BookText";

export interface BookLineRowProps {
    /** 省くと、手数を書かない。手順をたどって来たのでない局面に使う。 */
    ply?: number;
    /** `☗7六歩`。手順の始まりの行では、どんな局面か。 */
    name: string;
    /** 省くと、値の所を空ける。null は、定跡にあるが値の無い手。 */
    value?: number | null;
    /** 値の代わりに書く言葉。定跡に無い手などに使う。 */
    note?: string;
    /** 自分で足した手。手の名前のすぐ後に、小さくそう書く。 */
    added?: boolean;
    current: boolean;
    /** まだ指していない、1 位の手で延ばした先。 */
    extended?: boolean;
    /** 1 手前と同じ値。替わった所が目に入るように、太くしない。 */
    steady?: boolean;
    /** 同じ局面の、ほかの手の数。 */
    more?: number;
    onSelect: () => void;
    onMore?: () => void;
    labels: {
        move: (ply: number, name: string) => string;
        value: (text: string) => string;
        more: (n: number) => string;
        moreAt: (ply: number, n: number) => string;
        added: string;
        noValue: string;
    };
}

/** マウスで押した所にフォーカスが移ると、続けて押した Home・End・Space が、手送りでなくそのボタンに効く。 */
const keepFocus = (event: MouseEvent) => event.preventDefault();

/** 棋譜の 1 手。手数・指し手・評価値・「別の手 n」を、出る物が変わっても同じ所に置く。 */
export function BookLineRow({
    ply,
    name,
    value,
    note,
    added = false,
    current,
    extended = false,
    steady = false,
    more = 0,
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
    return (
        <div
            data-book-line=""
            className={cn(
                "group relative flex h-full items-center rounded-md text-wafuu-sumi",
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
                    // 「別の手 n」が出ている行では、2 つのボタンを重ねない。
                    more > 0 && current ? "me-19" : "pe-19",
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
                        <span className="text-xs">{note}</span>
                    ) : value === null ? (
                        <BookNoValue label={labels.noValue} />
                    ) : (
                        value !== undefined && (
                            <BookScore value={value} faint={extended || steady} />
                        )
                    )}
                </BookLineText>
            </button>
            {more > 0 && ply !== undefined && (
                <button
                    type="button"
                    aria-label={labels.moreAt(ply, more)}
                    onMouseDown={keepFocus}
                    onClick={onMore}
                    className={cn(
                        "absolute right-1.5 h-6 w-16 cursor-pointer rounded-md border border-border bg-background px-0.5 text-xs text-wafuu-sumi hover:bg-wafuu-washi-warm focus-visible:focus-ring after:absolute after:inset-x-0 after:-inset-y-1.5 after:content-['']",
                        !current &&
                            "invisible group-has-[:focus-visible]:visible [@media(hover:hover)]:group-hover:visible",
                    )}
                >
                    <FitText>{labels.more(more)}</FitText>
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
            <span className={cn("min-w-0 flex-1", faint && "text-wafuu-sumi-light")}>
                <FitText align="start">
                    {name}
                    {tag !== undefined && <span className="ps-1 text-xs">{tag}</span>}
                </FitText>
            </span>
            <span className="ps-1 text-right">{children}</span>
        </>
    );
}

/** 棋譜に書いてあったが、盤には進められない手。押せない。 */
export function BookLineStop({ ply, name, note }: { ply: number; name: string; note: string }) {
    return (
        <p className="flex h-full items-center ps-1 pe-19 text-sm whitespace-nowrap text-wafuu-sumi">
            <BookLineText ply={ply} name={name}>
                <span className="text-xs">{note}</span>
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
