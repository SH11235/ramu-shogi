import type { PositionState } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { convertPvToDisplay, formatBookMove, pvMoveText } from "../../notation/moveDisplay";
import { SECTION_TITLE_CLASS } from "../heading-styles";
import { useMoveDisplayNotation } from "../shogi-match/hooks/useMoveNotation";
import { BRANCH } from "./BookLineRow";
import { BookScore, FitText } from "./BookText";

/** 差の棒は、欄の幅が足りるときだけ出す。 */
const COLUMNS =
    "grid grid-cols-[5rem_2.875rem_2rem_minmax(0,1fr)] md:@min-[20.625rem]:grid-cols-[5rem_2.875rem_4.375rem_minmax(0,1fr)]";
const LINE = "items-center gap-2 whitespace-nowrap border-b border-border px-2";

export interface BookCandidateHeaderProps {
    /** `☗25手目`。題が別の行にある欄では省く。 */
    title?: string;
    count: number;
    within30: number;
    compact?: boolean;
    labels: {
        candidates: (n: number) => string;
        within30: (n: number) => string;
        /** 1 位との差の列の名前。 */
        loss: string;
        ahead: string;
    };
}

export function BookCandidateHeader({
    title,
    count,
    within30,
    compact = false,
    labels,
}: BookCandidateHeaderProps) {
    return (
        <div className={cn("flex text-xs text-wafuu-sumi-light", LINE, compact ? "h-7" : "h-9")}>
            {/* 右端を、行の差の数の右端にそろえる。 */}
            <div className="flex w-43 shrink-0 items-center gap-2">
                <FitText align="start">
                    <span className="flex items-center gap-2">
                        {title && <h2 className={cn(SECTION_TITLE_CLASS, "leading-7")}>{title}</h2>}
                        {labels.candidates(count)}
                    </span>
                </FitText>
                <span className="shrink-0">{labels.loss}</span>
            </div>
            {/* 2 つ並ばない幅では、後の方だけが上の段に残る。 */}
            <div className="flex h-7 min-w-0 flex-1 flex-wrap-reverse content-end justify-end gap-x-4 overflow-hidden leading-7">
                <span>{labels.within30(within30)}</span>
                <span>{labels.ahead}</span>
            </div>
        </div>
    );
}

interface Ahead {
    usi: string;
    count: number;
    end: "stop" | "limit" | "merge" | "repetition";
    mergePly?: number;
    replies: readonly string[];
}

export interface BookCandidateRowProps {
    position: PositionState;
    move: {
        usi: string;
        value: number | null;
        loss: number | null;
        origin: "book" | "added" | "revised";
    };
    ahead?: Ahead;
    next?: boolean;
    played?: boolean;
    onSelect: (usi: string) => void;
    onPreview?: (usi: string | null) => void;
    labels: {
        value: (text: string) => string;
        lossBy: (n: number) => string;
        ahead: string;
        count: (n: number) => string;
        merge: (ply: number) => string;
        limit: string;
        repetition: string;
        record: string;
        added: string;
        revised: string;
        noValue: string;
    };
}

type ContinuationProps = Pick<
    BookCandidateRowProps,
    "position" | "move" | "ahead" | "played" | "labels"
>;

function endText({ end, mergePly, count }: Ahead, labels: BookCandidateRowProps["labels"]) {
    if (end === "merge" && mergePly !== undefined) return labels.merge(mergePly);
    if (end === "limit") return labels.limit;
    if (end === "repetition") return labels.repetition;
    return labels.count(count);
}

function Continuation({ position, move, ahead, played, labels }: ContinuationProps) {
    const notation = useMoveDisplayNotation();
    const result = ahead?.usi === move.usi ? ahead : undefined;
    const replies = result
        ? convertPvToDisplay([move.usi, ...result.replies.slice(0, 3)], position, notation).slice(1)
        : [];

    return (
        <span className="flex min-w-0 items-center gap-1 text-xs">
            {played && (
                <span className="flex h-4.5 min-w-0 flex-wrap overflow-hidden before:h-full before:w-0">
                    <span className="shrink-0 rounded-md border border-border px-0.5">
                        {labels.record}
                    </span>
                </span>
            )}
            {move.origin !== "book" && (
                <span className="size-1.5 shrink-0 rounded-full bg-wafuu-sumi" />
            )}
            <span className="flex h-4 min-w-0 flex-1 flex-wrap content-start overflow-hidden leading-4 before:h-4 before:w-0">
                {replies.map((reply, i) => (
                    <span
                        key={replies
                            .slice(0, i + 1)
                            .map((r) => r.usiMove)
                            .join(" ")}
                        className="shrink-0 not-last:pe-1"
                    >
                        {pvMoveText(reply.displayText)}
                    </span>
                ))}
            </span>
            <span className={cn("min-w-0", result?.count === 0 && "text-wafuu-sumi-light")}>
                {result && <FitText>{endText(result, labels)}</FitText>}
            </span>
        </span>
    );
}

/** 見えている数字に、何の数字かを添えた名前。 */
function describeRow(name: string, { move, ahead, played, labels }: BookCandidateRowProps) {
    const { value, loss, origin } = move;
    const parts = [
        name,
        value === null ? labels.noValue : labels.value(`${value > 0 ? "+" : ""}${value}`),
        value !== null && loss !== null && labels.lossBy(loss),
        played && labels.record,
        origin !== "book" && labels[origin],
        ahead?.usi === move.usi && `${labels.ahead} ${endText(ahead, labels)}`,
    ];
    return parts.filter(Boolean).join(", ");
}

export function BookCandidateRow(props: BookCandidateRowProps) {
    const { position, move, next, onSelect, onPreview, labels } = props;
    const name = formatBookMove(position, move.usi, useMoveDisplayNotation());
    const { loss, value } = move;
    const muted = loss !== null && loss > 30;
    return (
        <div className="@container">
            <button
                type="button"
                data-book-candidate=""
                aria-label={describeRow(name, props)}
                data-usage-action={next ? undefined : BRANCH.usageAction}
                className={cn(
                    COLUMNS,
                    LINE,
                    "relative h-10 w-full cursor-pointer text-left text-sm focus-visible:focus-ring-inset active:bg-wafuu-washi-warm [@media(hover:hover)]:hover:bg-wafuu-washi-warm",
                    next &&
                        "bg-wafuu-washi-warm before:absolute before:inset-y-0 before:w-[3px] before:bg-wafuu-sumi",
                    muted ? "text-wafuu-sumi-light" : "text-wafuu-sumi",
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
                <span className={cn("font-medium", name.length >= 6 ? "text-sm" : "text-base")}>
                    {name.length >= 6 ? <FitText align="start">{name}</FitText> : name}
                </span>
                <span className="text-right">
                    {value === null ? (
                        <span className="text-xs text-wafuu-sumi-light">{labels.noValue}</span>
                    ) : (
                        <BookScore value={value} />
                    )}
                </span>
                <span className="flex items-center gap-1 font-mono text-xs">
                    {value !== null && loss !== null && (
                        <>
                            <span className="w-7.5 text-right">{loss >= 1000 ? "999+" : loss}</span>
                            {loss > 0 && loss < 1000 && (
                                <span
                                    className="hidden h-1 bg-wafuu-sumi-light/60 md:@min-[20.625rem]:block"
                                    style={{ width: `${Math.min(34, loss * 0.34) / 16}rem` }}
                                />
                            )}
                        </>
                    )}
                </span>
                <Continuation {...props} />
            </button>
        </div>
    );
}
