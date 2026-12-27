import type { PositionState, StudyScore } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import type { ReactNode } from "react";
import { convertPvToDisplay, formatBookMove, pvMoveText } from "../../notation/moveDisplay";
import { ChevronIcon } from "../chevron-icon";
import { NextIcon } from "../kifu-navigation-icons";
import { useMoveDisplayNotation } from "../shogi-match/hooks/useMoveNotation";
import { BookNoValue, BookScore, FitText } from "./BookText";
import { BRANCH } from "./branch";
import { lookHandlers } from "./lookHandlers";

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

/** 検討の読み。 */
export interface BookRead {
    /** まだ読んでいない手は null。 */
    score: StudyScore | null;
    /** この手の後に続く読み筋。 */
    pv: readonly string[];
    /** 上位から外れて、前に読んだ値が残っているときの、読んだ深さ。いまの値なら null。 */
    past: string | null;
}

export interface BookCandidateRowProps {
    position: PositionState;
    move: {
        usi: string;
        value: number | null;
        /** 定跡に載っていない手は null。 */
        origin: "book" | "added" | "revised" | null;
    };
    /** 評価値の順。定跡に載っていない手は null。 */
    rank: number | null;
    /** 盤の太い矢印の手。丸を手番の色で塗る。 */
    best?: boolean;
    /** 評価値の横に添える 1 語。 */
    word?: string;
    /** 届くまでは省く。 */
    ahead?: BookAhead;
    /** いまの手順で選んでいる手。 */
    next?: boolean;
    /** 棋譜で指した手。 */
    played?: boolean;
    /** 検討の間だけ渡す。続きの代わりに、定跡の値の横に並べる。 */
    read?: BookRead;
    /** 行の右端のボタン。 */
    action?: ReactNode;
    onSelect: (usi: string) => void;
    onPreview?: (usi: string | null) => void;
    labels: BookAheadLabels & {
        rank: (n: number) => string;
        value: (text: string) => string;
        record: string;
        added: string;
        revised: string;
        noValue: string;
        outside: string;
        read: (text: string) => string;
        mate: string;
    };
}

/** 続きの 3 手と読み筋は、欄の幅が足りるときだけ出す。 */
const REPLIES = "hidden @min-[26rem]:flex";
/** 入りきらないものは、途中で切らずに落とす。 */
const DROPS_OVERFLOW =
    "min-w-0 flex-1 flex-wrap content-start gap-x-1.5 overflow-hidden before:w-0";

/** 列の名前と値を、同じ幅でそろえる。 */
const RANK_COLUMN = "size-5 shrink-0";
const NAME_COLUMN = "w-16 shrink-0";
const VALUE_COLUMN = "w-12 shrink-0 text-right";
const READ_COLUMN = "w-12 shrink-0 text-right";

const signed = (value: number) => `${value > 0 ? "+" : ""}${value}`;

/** 読んだ値の、読み上げの言葉。 */
export const bookReadText = (
    score: StudyScore,
    { read, mate }: Pick<BookCandidateRowProps["labels"], "read" | "mate">,
) => read(score.kind === "cp" ? signed(score.value) : `${mate}${score.plies ?? ""}`);

function describe(name: string, props: BookCandidateRowProps) {
    const { move, rank, best, ahead, played, read, labels } = props;
    const { value, origin } = move;
    const parts = [
        name,
        rank !== null && value !== null && labels.rank(rank),
        origin === null
            ? labels.outside
            : value === null
              ? labels.noValue
              : labels.value(signed(value)),
        played && labels.record,
        origin !== null && origin !== "book" && labels[origin],
        read?.score && bookReadText(read.score, labels),
        read?.past,
        read?.score && best && labels.rank(1),
        !read && ahead?.usi === move.usi && aheadText(ahead, labels),
    ];
    return parts.filter(Boolean).join(", ");
}

interface BookReadScoreProps {
    score: StudyScore;
    mate: string;
    /** 上位から外れて、前に読んだ値が残っている。 */
    past: boolean;
}

/** 読んだ値。詰みは、勝つ側の色で手数を書く。 */
export function BookReadScore({ score, mate, past }: BookReadScoreProps) {
    if (score.kind === "cp") return <BookScore value={score.value} past={past} />;
    return (
        <span
            className={cn(
                "text-xs",
                !past && "font-bold",
                past
                    ? "text-wafuu-sumi-light"
                    : score.winner === "sente"
                      ? "text-wafuu-shu"
                      : "text-wafuu-ai",
            )}
        >
            {mate}
            <span className="font-mono">{score.plies}</span>
        </span>
    );
}

/** 手を 1 つずつ小さく並べる。 */
function MoveList({ moves }: { moves: ReturnType<typeof convertPvToDisplay> }) {
    return moves.map((move, i) => (
        <span
            key={moves
                .slice(0, i + 1)
                .map(({ usiMove }) => usiMove)
                .join(" ")}
            className="shrink-0"
        >
            {pvMoveText(move.displayText)}
        </span>
    ));
}

/** 次の手の 1 行。 */
export function BookCandidateRow(props: BookCandidateRowProps) {
    const { position, move, rank, best = false, word, next, played, read, action } = props;
    const { onSelect, onPreview, labels } = props;
    const { usi, value, origin } = move;
    const notation = useMoveDisplayNotation();
    const name = formatBookMove(position, usi, notation);
    const ahead = props.ahead?.usi === usi ? props.ahead : undefined;
    const pv = read && read.past === null ? read.pv.slice(0, 8) : [];
    const following = read ? pv : (ahead?.replies.slice(0, 3) ?? []);
    const replies =
        following.length > 0
            ? convertPvToDisplay([usi, ...following], position, notation).slice(1)
            : [];
    const tags = [
        played && labels.record,
        origin !== null && origin !== "book" && labels[origin],
    ].filter((tag) => typeof tag === "string");
    const tagList = tags.map((tag) => (
        <span
            key={tag}
            className="shrink-0 rounded-md border border-border px-1 text-xs text-wafuu-sumi-light"
        >
            {tag}
        </span>
    ));
    return (
        <div className="@container h-full">
            <div
                className={cn(
                    "flex h-full items-center border-b border-border text-wafuu-sumi [@media(hover:hover)]:hover:bg-wafuu-washi-warm",
                    next && "bg-wafuu-washi",
                )}
            >
                <button
                    type="button"
                    data-book-candidate=""
                    aria-label={describe(name, props)}
                    data-usage-action={next ? undefined : BRANCH.usageAction}
                    className={cn(
                        // 押せる高さに、行の区切りの線も入れる。
                        "-mb-px flex min-w-0 flex-1 cursor-pointer items-center gap-2 self-stretch ps-3 text-left whitespace-nowrap focus-visible:focus-ring-inset active:bg-wafuu-washi-warm",
                        !action && "pe-3",
                    )}
                    onClick={() => onSelect(usi)}
                    {...lookHandlers((looking) => onPreview?.(looking ? usi : null))}
                >
                    <span
                        className={cn(
                            RANK_COLUMN,
                            "flex items-center justify-center rounded-full font-mono text-xs",
                            !best && "text-wafuu-sumi-light",
                            best &&
                                (position.turn === "sente"
                                    ? "bg-wafuu-shu text-wafuu-shu-fg"
                                    : "bg-wafuu-ai text-wafuu-ai-fg"),
                        )}
                    >
                        {rank ?? (best ? null : "–")}
                    </span>
                    <span className={cn(NAME_COLUMN, "text-base", best && "font-semibold")}>
                        <FitText align="start">{name}</FitText>
                    </span>
                    {origin === null && !read ? (
                        <span className="shrink-0 text-xs">{labels.outside}</span>
                    ) : (
                        <span className={cn(VALUE_COLUMN, "text-base")}>
                            {value === null ? (
                                <BookNoValue
                                    label={origin === null ? labels.outside : labels.noValue}
                                />
                            ) : (
                                <BookScore value={value} />
                            )}
                        </span>
                    )}
                    {read ? (
                        <>
                            <span className={cn(READ_COLUMN, "text-base")}>
                                {read.score && (
                                    <BookReadScore
                                        score={read.score}
                                        mate={labels.mate}
                                        past={read.past !== null}
                                    />
                                )}
                            </span>
                            <span className={cn("-ms-1.5 flex h-5 before:h-5", DROPS_OVERFLOW)}>
                                {read.past !== null && (
                                    <span className="shrink-0 text-xs leading-5 text-wafuu-sumi-light">
                                        {read.past}
                                    </span>
                                )}
                                {tagList}
                                <span
                                    className={cn(
                                        REPLIES,
                                        "h-5 ps-1 text-xs leading-5 text-wafuu-sumi-light before:h-5",
                                        DROPS_OVERFLOW,
                                    )}
                                >
                                    <MoveList moves={replies} />
                                </span>
                            </span>
                        </>
                    ) : (
                        <>
                            {word && (
                                <span className="shrink-0 text-xs text-wafuu-sumi">{word}</span>
                            )}
                            {tagList}
                            <span className="flex min-w-0 flex-1 items-center ps-1">
                                <span
                                    className={cn(
                                        REPLIES,
                                        "h-4 text-xs leading-4 before:h-4",
                                        DROPS_OVERFLOW,
                                    )}
                                >
                                    <MoveList moves={replies} />
                                </span>
                            </span>
                            {ahead && (
                                <span className="flex shrink-0 items-center gap-1 text-xs text-wafuu-sumi-light">
                                    {aheadText(ahead, labels)}
                                    {goesOn(ahead) && <NextIcon className="size-3.5" />}
                                </span>
                            )}
                        </>
                    )}
                </button>
                {action && <div className="shrink-0 pe-3">{action}</div>}
            </div>
        </div>
    );
}

interface BookCandidateColumnsProps {
    /** 定跡の値の列の名前。 */
    value: string;
    /** 検討の値の列の名前。 */
    read: string;
    children?: ReactNode;
}

/** 検討の間、行の上に出す列の名前。 */
export function BookCandidateColumns({ value, read, children }: BookCandidateColumnsProps) {
    return (
        <div className="flex h-6 shrink-0 items-center gap-2 border-b border-border px-3 text-xs whitespace-nowrap text-wafuu-sumi-light">
            <span className={RANK_COLUMN} />
            <span className={NAME_COLUMN} />
            <span className={VALUE_COLUMN}>{value}</span>
            <span className={READ_COLUMN}>{read}</span>
            <span className="flex min-w-0 flex-1 justify-end">{children}</span>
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
