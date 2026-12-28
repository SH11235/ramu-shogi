import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { BookNoValue, BookScore } from "@shogi/ui/components/book/BookText";
import { textWidth } from "@shogi/ui/components/book/textWidth";
import type { ReactNode } from "react";
import { signed } from "../viewer/values";
import type { PastMove } from "./past";

/** 順位と値と、その間と左右の余白のうち、手の名前と値の字を除いた幅。 */
const AROUND_NAME = 32;
/** この幅からは、順位の数字と、手の名前の頭の数字を、もっと離す。 */
const ROOMY = 128;

/** 評価値の 1 字の幅。 */
const DIGIT = 7.2;

/** 指した手の面。縦に送ると、この下をほかの手が通るので、下が透けないようにする。 */
function PathFace({ current }: { current: boolean }) {
    return (
        <span aria-hidden="true" className="absolute inset-0 -z-1 bg-background">
            <span
                className={cn(
                    "block size-full",
                    current ? "bg-wafuu-kin/40" : "bg-wafuu-washi-warm",
                )}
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
    /** 候補手に無い手。まだ定跡を引き終えていなければ null。 */
    unlisted: "outside" | "returns" | null;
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
    unlisted,
    onSelect,
}: PastRowProps) {
    const digits = book?.value == null ? "" : signed(book.value);
    const tags = [
        book?.origin === "added" && t("bookPage.moves.added"),
        book?.origin === "revised" && t("bookPage.moves.revised"),
        played && t("bookPage.moves.record"),
        unlisted === "outside" && t("bookPage.line.outside"),
        unlisted === "returns" && t("bookPage.line.returns"),
    ].filter((tag) => tag !== false);
    const label = [
        title,
        rank !== null && book?.value != null && t("bookPage.line.rank", { n: rank }),
        book &&
            (book.value === null
                ? t("bookPage.moves.noValue")
                : t("bookPage.moves.value", { value: digits })),
        ...tags,
    ];
    const room = width - AROUND_NAME - digits.length * DIGIT;
    const small = textWidth(name, 14) > room;
    const [tag] = tags;
    const wraps = !tag && textWidth(name, 12) > room;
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
                "relative isolate flex size-full cursor-pointer items-center px-1 text-left text-sm focus-visible:focus-ring-inset",
                chosen
                    ? "font-semibold text-wafuu-sumi"
                    : "text-wafuu-sumi-light active:bg-wafuu-washi-warm [@media(hover:hover)]:hover:bg-muted/60 [@media(hover:hover)]:hover:text-wafuu-sumi",
            )}
            onMouseDown={(event) => event.preventDefault()}
            onClick={onSelect}
        >
            {chosen && <PathFace current={current} />}
            <span
                className={cn(
                    "w-4 shrink-0 text-right font-mono text-xs font-normal",
                    width < ROOMY ? "me-1.5" : "me-2",
                )}
            >
                {rank}
            </span>
            <span className="min-w-0 flex-1">
                <span className="flex items-center gap-0.5">
                    <span
                        className={cn(
                            "min-w-0 flex-1",
                            wraps ? "leading-4 break-all" : "whitespace-nowrap",
                            small && "text-xs",
                            tag && "leading-4",
                        )}
                    >
                        {name}
                    </span>
                    {book && (
                        <span className="shrink-0 text-xs">
                            {book.value === null ? (
                                <BookNoValue label={t("bookPage.moves.noValue")} />
                            ) : (
                                <BookScore value={book.value} faint={!chosen} />
                            )}
                        </span>
                    )}
                </span>
                {tag && (
                    <span className="block text-xs leading-4 font-normal whitespace-nowrap">
                        {tag}
                    </span>
                )}
            </span>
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
