import type { PositionState } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { convertPvToDisplay, formatBookMove, pvMoveText } from "../../notation/moveDisplay";
import { ChevronIcon } from "../chevron-icon";
import { NextIcon } from "../kifu-navigation-icons";
import { useMoveDisplayNotation } from "../shogi-match/hooks/useMoveNotation";
import { BookNoValue, BookScore, FitText } from "./BookText";
import { BRANCH } from "./branch";

export interface BookAhead {
    usi: string;
    count: number;
    end: "stop" | "limit" | "merge" | "repetition";
    mergePly?: number;
    replies: readonly string[];
}

export interface BookAheadLabels {
    count: (n: number) => string;
    /** 先が無い。 */
    none: string;
    merge: (ply: number) => string;
    limit: string;
    repetition: string;
}

/** その手の先に、定跡がどこまであるか。 */
export function aheadText({ end, mergePly, count }: BookAhead, labels: BookAheadLabels): string {
    if (end === "merge" && mergePly !== undefined) return labels.merge(mergePly);
    if (end === "limit") return labels.limit;
    if (end === "repetition") return labels.repetition;
    return count > 0 ? labels.count(count) : labels.none;
}

const goesOn = ({ end, count }: BookAhead) => end !== "stop" || count > 0;

export interface BookCandidateRowProps {
    position: PositionState;
    move: {
        usi: string;
        value: number | null;
        origin: "book" | "added" | "revised";
    };
    /** 評価値の順。 */
    rank: number;
    /** 順位を、手番の色の丸に入れる。 */
    best?: boolean;
    /** 届くまでは省く。 */
    ahead?: BookAhead;
    /** いまの手順で選んでいる手。 */
    next?: boolean;
    /** 棋譜で指した手。 */
    played?: boolean;
    onSelect: (usi: string) => void;
    onPreview?: (usi: string | null) => void;
    labels: BookAheadLabels & {
        rank: (n: number) => string;
        value: (text: string) => string;
        record: string;
        added: string;
        revised: string;
        noValue: string;
    };
}

/** 続きの 3 手は、欄の幅が足りるときだけ出す。 */
const REPLIES = "hidden @min-[26rem]:flex";

function describe(name: string, props: BookCandidateRowProps) {
    const { move, rank, ahead, played, labels } = props;
    const { value, origin } = move;
    const parts = [
        name,
        value === null ? labels.noValue : labels.rank(rank),
        value !== null && labels.value(`${value > 0 ? "+" : ""}${value}`),
        played && labels.record,
        origin !== "book" && labels[origin],
        ahead?.usi === move.usi && aheadText(ahead, labels),
    ];
    return parts.filter(Boolean).join(", ");
}

/** 次の手の 1 行。 */
export function BookCandidateRow(props: BookCandidateRowProps) {
    const { position, move, rank, best = false, next, played, onSelect, onPreview, labels } = props;
    const notation = useMoveDisplayNotation();
    const name = formatBookMove(position, move.usi, notation);
    const ahead = props.ahead?.usi === move.usi ? props.ahead : undefined;
    const replies = ahead
        ? convertPvToDisplay([move.usi, ...ahead.replies.slice(0, 3)], position, notation).slice(1)
        : [];
    const tags = [played && labels.record, move.origin !== "book" && labels[move.origin]].filter(
        Boolean,
    );
    return (
        <div className="@container h-full">
            <button
                type="button"
                data-book-candidate=""
                aria-label={describe(name, props)}
                data-usage-action={next ? undefined : BRANCH.usageAction}
                className={cn(
                    "flex h-full w-full cursor-pointer items-center gap-2 border-b border-border px-3 text-left whitespace-nowrap text-wafuu-sumi focus-visible:focus-ring-inset active:bg-wafuu-washi-warm [@media(hover:hover)]:hover:bg-wafuu-washi-warm",
                    next && "bg-wafuu-washi",
                )}
                onClick={() => onSelect(move.usi)}
                onPointerEnter={(e) => {
                    if (e.pointerType === "mouse" && window.matchMedia("(hover: hover)").matches)
                        onPreview?.(move.usi);
                }}
                onPointerLeave={(e) => {
                    if (e.pointerType === "mouse") onPreview?.(null);
                }}
            >
                <span
                    className={cn(
                        "flex size-5 shrink-0 items-center justify-center rounded-full font-mono text-xs",
                        !best && "text-wafuu-sumi-light",
                        best &&
                            (position.turn === "sente"
                                ? "bg-wafuu-shu text-wafuu-shu-fg"
                                : "bg-wafuu-ai text-wafuu-ai-fg"),
                    )}
                >
                    {rank}
                </span>
                <span className={cn("w-19 shrink-0 text-base", best && "font-semibold")}>
                    <FitText align="start">{name}</FitText>
                </span>
                <span className="w-12 shrink-0 text-right text-base">
                    {move.value === null ? (
                        <BookNoValue label={labels.noValue} />
                    ) : (
                        <BookScore value={move.value} />
                    )}
                </span>
                {tags.map((tag) => (
                    <span
                        key={tag as string}
                        className="shrink-0 rounded-md border border-border px-1 text-xs text-wafuu-sumi-light"
                    >
                        {tag}
                    </span>
                ))}
                <span className="flex min-w-0 flex-1 items-center ps-1">
                    <span
                        className={cn(
                            REPLIES,
                            // 入りきらない手は、途中で切らずに落とす。
                            "h-4 min-w-0 flex-1 flex-wrap content-start gap-x-1.5 overflow-hidden text-xs leading-4 before:h-4 before:w-0",
                        )}
                    >
                        {replies.map((reply, i) => (
                            <span
                                key={replies
                                    .slice(0, i + 1)
                                    .map((r) => r.usiMove)
                                    .join(" ")}
                                className="shrink-0"
                            >
                                {pvMoveText(reply.displayText)}
                            </span>
                        ))}
                    </span>
                </span>
                {ahead && (
                    <span className="flex shrink-0 items-center gap-1 text-xs text-wafuu-sumi-light">
                        {aheadText(ahead, labels)}
                        {goesOn(ahead) && <NextIcon className="size-3.5" />}
                    </span>
                )}
            </button>
        </div>
    );
}

export interface BookMoreRowProps {
    label: string;
    /** 何手目の何件かまで言う名前。 */
    name: string;
    onOpen: () => void;
}

/** 次の手の最後の行。押すと、残りの手がこの下に続く。 */
export function BookMoreRow({ label, name, onOpen }: BookMoreRowProps) {
    return (
        <button
            type="button"
            data-book-candidate=""
            aria-label={name}
            aria-expanded={false}
            className="flex h-full w-full cursor-pointer items-center justify-center gap-1 bg-wafuu-washi px-3 text-sm text-wafuu-sumi hover:bg-wafuu-washi-warm focus-visible:focus-ring-inset"
            onClick={onOpen}
        >
            {label}
            <ChevronIcon />
        </button>
    );
}
