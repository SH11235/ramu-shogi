import type { Player, PositionState } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import {
    convertPvToDisplay,
    formatBookMove,
    pvMoveText,
    withTurnMark,
} from "../../notation/moveDisplay";
import { SECTION_TITLE_CLASS } from "../heading-styles";
import { BRANCH } from "./BookLineRow";
import { BookScore, FitText } from "./BookText";

export interface BookCandidateHeaderProps {
    turn: Player;
    ply: number;
    count: number;
    within30: number;
    compact?: boolean;
    labels: {
        ply: (n: number) => string;
        candidates: (n: number) => string;
        within30: (n: number) => string;
        /** 1 位との差の列の名前。幅が足りるときだけ出す。 */
        loss: string;
        ahead: string;
    };
}

export function BookCandidateHeader({
    turn,
    ply,
    count,
    within30,
    compact = false,
    labels,
}: BookCandidateHeaderProps) {
    return (
        <div className="@container">
            <div
                className={cn(
                    "flex items-center gap-2 whitespace-nowrap border-b border-border px-2 text-xs text-wafuu-sumi-light",
                    compact ? "h-7" : "h-9",
                )}
            >
                <h2 className={cn(SECTION_TITLE_CLASS, "@min-[380px]:min-w-[134px]")}>
                    {withTurnMark(turn, labels.ply(ply))}
                </h2>
                <span className="hidden w-[30px] text-right @min-[380px]:block">{labels.loss}</span>
                <span>{labels.candidates(count)}</span>
                <span className="flex-1">{labels.within30(within30)}</span>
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
    const result = ahead?.usi === move.usi ? ahead : undefined;
    const replies = result
        ? convertPvToDisplay([move.usi, ...result.replies.slice(0, 3)], position).slice(1)
        : [];

    return (
        <span className="flex min-w-0 items-center gap-1 text-xs">
            {played && (
                <span className="flex h-[18px] min-w-0 flex-wrap overflow-hidden before:h-full before:w-0">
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
            <span className={cn("shrink-0", result?.count === 0 && "text-wafuu-sumi-light")}>
                {result && endText(result, labels)}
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
    const name = formatBookMove(position, move.usi);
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
                    "relative grid h-10 w-full cursor-pointer grid-cols-[80px_46px_32px_minmax(0,1fr)] items-center gap-2 whitespace-nowrap border-b border-border px-2 text-left text-sm active:bg-wafuu-washi-warm [@media(hover:hover)]:hover:bg-wafuu-washi-warm md:@min-[330px]:grid-cols-[80px_46px_70px_minmax(0,1fr)]",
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
                    {name.length >= 6 ? <FitText>{name}</FitText> : name}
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
                            <span className="w-[30px] text-right">
                                {loss >= 1000 ? "999+" : loss}
                            </span>
                            {loss > 0 && loss < 1000 && (
                                <span
                                    className="hidden h-1 bg-wafuu-sumi-light/60 md:@min-[330px]:block"
                                    style={{ width: Math.min(34, loss * 0.34) }}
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
