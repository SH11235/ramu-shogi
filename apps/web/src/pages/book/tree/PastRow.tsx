import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { BookNoValue, BookScore } from "@shogi/ui/components/book/BookText";
import type { ReactNode } from "react";
import { signed } from "../viewer/values";
import type { PastMove } from "./past";
import { placeRow } from "./placeRow";

/** 指した手の面。縦に送ると、この下をほかの手が通るので、下が透けないようにする。 */
function PathFace({ current }: { current: boolean }) {
    return (
        <span aria-hidden="true" className="absolute inset-0 -z-1 bg-background">
            <span
                className={cn("block size-full", current ? "bg-wafuu-kin/45" : "bg-wafuu-kin/25")}
            />
        </span>
    );
}

interface PastRowProps {
    move: PastMove;
    /** `7六歩`。 */
    name: string;
    /** `11手目 ☗7六歩`。 */
    title: string;
    /** 列の幅。 */
    width: number;
    /** 指した手。 */
    chosen: boolean;
    current: boolean;
    /** 候補手に無い手が、指すと着く定跡の局面の値。着かないか、まだ調べていなければ null。 */
    landed: number | null;
    /** 候補手に無く、指しても定跡の局面に着かない手。 */
    outside: boolean;
    /** 定跡に、この手の先が無いときの終わり方。 */
    end: "stop" | "repetition" | "limit" | null;
    onSelect: () => void;
}

/** いままでの手の列の 1 行。選ばなかった手は、どれも同じ薄さにする。 */
export function PastRow({
    move: { rank, book, played },
    name,
    title,
    width,
    chosen,
    current,
    landed,
    outside,
    end,
    onSelect,
}: PastRowProps) {
    const value = book ? book.value : landed;
    const digits = value === null ? "" : signed(value);
    const tags = [
        book?.origin === "added" && t("bookPage.moves.added"),
        book?.origin === "revised" && t("bookPage.moves.revised"),
        played && t("bookPage.moves.record"),
        landed !== null && t("bookPage.line.returns"),
        landed === null && outside && t("bookPage.line.outside"),
        end === "stop" && t("bookPage.moves.ends"),
        end === "repetition" && t("bookPage.moves.repetition"),
    ].filter((tag) => tag !== false);
    const label = [
        title,
        rank !== null && t("bookPage.line.rank", { n: rank }),
        value !== null && t("bookPage.moves.value", { value: digits }),
        book && value === null && t("bookPage.moves.noValue"),
        ...tags,
    ];
    const place = placeRow({
        ...{ width, name, tag: tags[0] },
        value: book && value === null ? null : digits,
    });
    const tag = place.tag && (
        <span
            className={cn(
                "block text-xs leading-4 font-normal whitespace-nowrap",
                place.tag === "row" && "basis-full",
                // 手の名前と、左をそろえる。
                place.tag === "row" && place.rank === "near" && "ps-5.5",
                place.tag === "row" && place.rank === "apart" && "ps-6",
            )}
        >
            {tags[0]}
        </span>
    );
    return (
        <button
            type="button"
            data-tree-move=""
            data-press={chosen ? "follow" : "other"}
            aria-label={label.filter(Boolean).join(" ")}
            aria-current={current ? "step" : undefined}
            // 前の手数へは左右、別の手へは上下のキーで行けるので、Tab で止まるのはいまの手だけにする。
            tabIndex={current ? undefined : -1}
            className={cn(
                "relative isolate flex size-full cursor-pointer flex-wrap content-center items-center px-1 text-left text-sm focus-visible:focus-ring-inset",
                chosen
                    ? "font-semibold text-wafuu-sumi"
                    : "text-wafuu-sumi-light active:bg-wafuu-washi-warm [@media(hover:hover)]:hover:bg-muted/60 [@media(hover:hover)]:hover:text-wafuu-sumi",
            )}
            onMouseDown={(event) => event.preventDefault()}
            onClick={onSelect}
        >
            {chosen && <PathFace current={current} />}
            {place.rank && (
                <span
                    className={cn(
                        "w-4 shrink-0 text-right font-mono text-xs font-normal",
                        place.rank === "apart" ? "me-2" : "me-1.5",
                    )}
                >
                    {rank}
                </span>
            )}
            <span className="me-0.5 min-w-0 flex-1">
                <span
                    className={cn(
                        "block",
                        place.wraps ? "break-all" : "whitespace-nowrap",
                        place.small && "text-xs",
                        (place.wraps || place.value === "below" || tag) && "leading-4",
                    )}
                >
                    {name}
                </span>
                {place.tag === "name" && tag}
            </span>
            {place.value && (
                <span
                    className={cn(
                        "shrink-0 text-xs",
                        place.value === "below" && "basis-full text-right",
                    )}
                >
                    {value === null ? (
                        <BookNoValue label={t("bookPage.moves.noValue")} />
                    ) : (
                        <BookScore value={value} faint={!chosen} />
                    )}
                </span>
            )}
            {place.tag === "row" && tag}
        </button>
    );
}

interface StartRowProps {
    /** いまの局面。 */
    current: boolean;
    children: ReactNode;
    onSelect: () => void;
}

/** 手順の始まりの局面。 */
export function StartRow({ current, children, onSelect }: StartRowProps) {
    return (
        <button
            type="button"
            data-tree-move=""
            data-press="follow"
            aria-current={current ? "step" : undefined}
            tabIndex={current ? undefined : -1}
            className="relative isolate flex size-full cursor-pointer items-center justify-center text-sm font-semibold text-wafuu-sumi focus-visible:focus-ring-inset"
            onMouseDown={(event) => event.preventDefault()}
            onClick={onSelect}
        >
            <PathFace current={current} />
            {children}
        </button>
    );
}
