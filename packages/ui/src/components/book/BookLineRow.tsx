import { cn } from "@shogi/design-system";
import type { MouseEvent } from "react";
import { BookNoValue, BookScore, FitText } from "./BookText";

export interface BookLineRowProps {
    ply: number;
    /** `☗7六歩`。手順の始まりの行では、どんな局面か。 */
    name: string;
    /** 1 位でない手の順位。 */
    rank?: number;
    /** 省くと、値の所を空ける。null は、定跡にあるが値の無い手。 */
    value?: number | null;
    /** 定跡に無い手。値の代わりに、そう書く。 */
    outside?: boolean;
    added?: boolean;
    current: boolean;
    /** まだ指していない、1 位の手で延ばした先。 */
    extended?: boolean;
    /** 同じ局面の、ほかの手の数。 */
    more?: number;
    onSelect: () => void;
    onMore?: () => void;
    labels: {
        /** ボタンの名前。候補に無い手と値の無い手は、順位が null。 */
        move: (ply: number, rank: number | null, name: string) => string;
        value: (text: string) => string;
        rank: (n: number) => string;
        more: (n: number) => string;
        moreAt: (ply: number, n: number) => string;
        outside: string;
        added: string;
        noValue: string;
    };
}

/** マウスで押した所にフォーカスが移ると、続けて押した Home・End・Space が、手送りでなくそのボタンに効く。 */
const keepFocus = (event: MouseEvent) => event.preventDefault();

/** 棋譜の 1 手。手数・指し手・評価値・「ほか n」を、出る物が変わっても同じ所に置く。 */
export function BookLineRow({
    ply,
    name,
    rank,
    value,
    outside = false,
    added = false,
    current,
    extended = false,
    more = 0,
    onSelect,
    onMore,
    labels,
}: BookLineRowProps) {
    const label = [
        labels.move(ply, value === null || outside ? null : (rank ?? null), name),
        typeof value === "number" && labels.value(`${value > 0 ? "+" : ""}${value}`),
        value === null && labels.noValue,
        outside && labels.outside,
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
                    // 「ほか n」が出ている行では、2 つのボタンを重ねない。
                    more > 0 && current ? "me-15" : "pe-15",
                )}
            >
                <span
                    className={cn(
                        "w-7 shrink-0 pe-2 text-right font-mono text-xs",
                        !current && "text-wafuu-sumi-light",
                    )}
                >
                    {ply}
                </span>
                <span className={cn("min-w-0 flex-1", extended && "text-wafuu-sumi-light")}>
                    <FitText align="start">
                        {name}
                        {rank !== undefined && (
                            <span className="ps-1 text-xs">{labels.rank(rank)}</span>
                        )}
                    </FitText>
                </span>
                <span className="ps-1 text-right">
                    {outside ? (
                        <span className="text-xs">{labels.outside}</span>
                    ) : value === null ? (
                        <BookNoValue label={labels.noValue} />
                    ) : (
                        value !== undefined && <BookScore value={value} />
                    )}
                </span>
            </button>
            {more > 0 && (
                <button
                    type="button"
                    aria-label={labels.moreAt(ply, more)}
                    onMouseDown={keepFocus}
                    onClick={onMore}
                    className={cn(
                        "absolute right-1.5 h-6 w-12 cursor-pointer rounded-md border border-border bg-background px-0.5 text-xs text-wafuu-sumi hover:bg-wafuu-washi-warm focus-visible:focus-ring after:absolute after:inset-x-0 after:-inset-y-1.5 after:content-['']",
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
