import type { PositionState, StudyScore } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import type { ReactNode } from "react";
import { convertPvToDisplay, formatBookMove, pvMoveText } from "../../notation/moveDisplay";
import { ChevronIcon } from "../chevron-icon";
import { NextIcon } from "../kifu-navigation-icons";
import { useMoveDisplayNotation } from "../shogi-match/hooks/useMoveNotation";
import { BookNoValue, BookScore } from "./BookText";
import { BRANCH } from "./branch";
import { lookHandlers } from "./lookHandlers";

export interface BookAhead {
    usi: string;
    count: number;
    end: "stop" | "limit" | "repetition";
    replies: readonly string[];
}

export interface BookAheadLabels {
    count: (n: number) => string;
    /** 先が無い。 */
    none: string;
    limit: string;
    repetition: string;
}

/** その手の先に、定跡がどこまであるか。 */
export function aheadText({ end, count }: BookAhead, labels: BookAheadLabels): string {
    if (end === "limit") return labels.limit;
    if (end === "repetition") return labels.repetition;
    return count > 0 ? labels.count(count) : labels.none;
}

/** 検討の読み。 */
export interface BookRead {
    /** まだ読んでいない手は null。 */
    score: StudyScore | null;
    /** これから値が入る。 */
    waits: boolean;
}

export interface BookCandidateRowProps {
    position: PositionState;
    /** `position` へ進んだ手。無ければ null。 */
    previousMove?: string | null;
    move: {
        usi: string;
        /** 定跡に載っていない手では、足すと入る値。指すと定跡の局面に戻る手にだけある。 */
        value: number | null;
        /** 定跡に載っていない手は null。 */
        origin: "book" | "added" | "revised" | null;
    };
    /** 評価値の順。定跡に載っていない手は null。検討の間は、読みの順と取り違えるので出さない。 */
    rank: number | null;
    /** 盤の塗った矢印の手。順位の丸か、検討の間は手の名前から今の読みの値までを、矢印と同じ色で塗る。 */
    best?: boolean;
    /** 届くまでは省く。 */
    ahead?: BookAhead;
    /** 手送りの「›」で進む手。`best` と違えば、盤の中を抜いた矢印と同じ色の印を、順位の所に付ける。 */
    next?: boolean;
    /** 渡された棋譜で指した手。印は `next` と同じで、棋譜の手だとも書く。 */
    played?: boolean;
    /** マウスかキーで見ている。盤に、この手の矢印を出している。 */
    looked?: boolean;
    /** 定跡の値が、いま替わった。 */
    changed?: boolean;
    /** 検討の間だけ渡す。定跡の値の横に並べる。 */
    read?: BookRead;
    /** 行の右端のボタン。 */
    action?: ReactNode;
    onSelect: (usi: string) => void;
    onPreview?: (usi: string | null) => void;
    labels: BookAheadLabels & {
        /** 続きの手の後に書く、短い言葉。 */
        short: BookAheadLabels;
        rank: (n: number) => string;
        value: (text: string) => string;
        record: string;
        added: string;
        revised: string;
        noValue: string;
        outside: string;
        read: (text: string) => string;
        unread: string;
        waiting: string;
        mate: string;
    };
}

/** 続きの手。字を縮めも切りもせず、入らない手は次の段へ送って隠す。先頭の空の箱は、1 手も入らないとき用。 */
const REPLIES =
    "flex h-5 min-w-0 flex-1 flex-wrap content-start gap-x-1.5 overflow-hidden ps-1 text-xs leading-5 before:h-5 before:w-0";
/** 検討の値も並べる間、続きの列が入る幅。列の名前と中身を、同じ幅で出し入れする。 */
const WITH_READ = "hidden @min-[26rem]:flex";

/** 列の名前と値を、同じ幅でそろえる。 */
const RANK_COLUMN = "size-5 shrink-0";
const NAME_COLUMN = "w-16 shrink-0";
const VALUE_COLUMN = "w-12 shrink-0 text-right";
/** 定跡の値と読み違えないように、列の間を手の名前との間より広くする。 */
const READ_COLUMN = "w-14 shrink-0 text-right";
/** 列の名前の行の、順位と手の名前の上。 */
const BEST_COLUMN = "w-23 shrink-0";

/** 手の名前の列に、縮めずに入る字の大きさ。「3二銀不成」のように長い名前だけ、小さい字にする。 */
function nameSize(name: string): string {
    const letters = [...name].reduce((sum, letter) => sum + (letter > "\u00ff" ? 1 : 0.6), 0);
    if (letters <= 4.4) return "text-base";
    return letters <= 5 ? "text-sm" : "text-xs";
}
/** いま替わった値を、短く光らせる。 */
export const CHANGED_CLASS = "rounded-sm motion-safe:animate-value-changed";

/** 今の読みで最善の手の帯。盤の塗った矢印と同じ色で、評価値の赤と青が読める濃さにする。 */
export const BEST_BAND = { sente: "bg-wafuu-shu/15", gote: "bg-wafuu-ai/15" };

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
        !read && rank !== null && value !== null && labels.rank(rank),
        origin === null && labels.outside,
        value === null ? origin !== null && labels.noValue : labels.value(signed(value)),
        played && labels.record,
        origin !== null && origin !== "book" && labels[origin],
        read?.score && bookReadText(read.score, labels),
        read?.score && best && labels.rank(1),
        ahead?.usi === move.usi && aheadText(ahead, labels),
    ];
    return parts.filter(Boolean).join(", ");
}

interface BookReadScoreProps {
    score: StudyScore;
    mate: string;
}

/** 読んだ値。詰みは、勝つ側の色で手数を書く。 */
export function BookReadScore({ score, mate }: BookReadScoreProps) {
    if (score.kind === "cp") return <BookScore value={score.value} />;
    return (
        <span
            className={cn(
                "text-xs font-bold",
                score.winner === "sente" ? "text-wafuu-shu" : "text-wafuu-ai",
            )}
        >
            {mate}
            <span className="font-mono">{score.plies}</span>
        </span>
    );
}

interface BookBestReadProps extends BookReadScoreProps {
    /** `☖4四歩`。 */
    name: string;
    turn: PositionState["turn"];
    /** 読み上げで、手の名前の前に付ける言葉。 */
    label: string;
    onSelect: () => void;
}

/** 今の読みで最善の手と値。その行が見えないときに、列の名前の行に置く。押すと、行と同じくその手へ進む。 */
export function BookBestRead({ name, turn, label, onSelect, ...read }: BookBestReadProps) {
    return (
        <button
            type="button"
            data-best-read=""
            className={cn(
                "relative block w-max cursor-pointer rounded-md px-1 text-xs leading-5 after:absolute after:inset-x-0 after:-inset-y-1 focus-visible:focus-ring",
                BEST_BAND[turn],
            )}
            onMouseDown={(event) => event.preventDefault()}
            onClick={onSelect}
        >
            <span className="flex whitespace-nowrap">
                <span className="sr-only">{label}</span>
                <span className="pe-1 font-semibold text-wafuu-sumi">{name}</span>
                <BookReadScore {...read} />
            </span>
        </button>
    );
}

/** 盤の矢印と同じ形の印。塗りは今の読みの最善、中を抜いた方は棋譜の手。 */
export function BookArrowMark({ turn, filled }: { turn: PositionState["turn"]; filled: boolean }) {
    return (
        <svg
            aria-hidden="true"
            viewBox="0 0 20 20"
            className={cn(
                "size-5 shrink-0",
                turn === "sente" ? "stroke-wafuu-shu" : "rotate-180 stroke-wafuu-ai",
                filled ? (turn === "sente" ? "fill-wafuu-shu" : "fill-wafuu-ai") : "fill-none",
            )}
            strokeWidth={1.5}
            strokeLinejoin="round"
        >
            <path d="M10 2.5L16.5 9.5H12.75V17.5H7.25V9.5H3.5Z" />
        </svg>
    );
}

/** 次の手の 1 行。 */
export function BookCandidateRow(props: BookCandidateRowProps) {
    const {
        position,
        move,
        rank,
        best = false,
        next,
        played,
        looked,
        changed,
        read,
        action,
    } = props;
    const { onSelect, onPreview, labels } = props;
    const { usi, value, origin } = move;
    const notation = useMoveDisplayNotation();
    const name = formatBookMove(position, usi, notation, props.previousMove);
    const ahead = props.ahead?.usi === usi ? props.ahead : undefined;
    const replies = ahead
        ? convertPvToDisplay([usi, ...ahead.replies], position, notation).slice(1)
        : [];
    const tag =
        origin !== null && origin !== "book" ? labels[origin] : played ? labels.record : undefined;
    const sente = position.turn === "sente";
    const outlined = !best && (played || next);
    return (
        <div className="@container h-full">
            <div
                className={cn(
                    "flex h-full items-center border-b border-border text-wafuu-sumi",
                    looked && "bg-wafuu-washi-warm",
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
                        action ? "pe-2" : "pe-3",
                    )}
                    onClick={() => onSelect(usi)}
                    {...lookHandlers((looking) => onPreview?.(looking ? usi : null))}
                >
                    {read || rank === null ? (
                        <span className={RANK_COLUMN}>
                            {(best || outlined) && (
                                <BookArrowMark turn={position.turn} filled={best} />
                            )}
                        </span>
                    ) : (
                        <span
                            className={cn(
                                RANK_COLUMN,
                                "flex items-center justify-center rounded-full font-mono text-xs",
                                best
                                    ? sente
                                        ? "bg-wafuu-shu text-wafuu-shu-fg"
                                        : "bg-wafuu-ai text-wafuu-ai-fg"
                                    : "text-wafuu-sumi-light",
                                outlined &&
                                    cn("border-2", sente ? "border-wafuu-shu" : "border-wafuu-ai"),
                            )}
                        >
                            {rank}
                        </span>
                    )}
                    {/* 手の名前から今の読みの値までを、盤の塗った矢印と同じ色で一続きにする。 */}
                    <span
                        className={cn(
                            "-mx-1 flex min-h-8 items-center gap-2 rounded-md px-1",
                            read && best && BEST_BAND[position.turn],
                        )}
                    >
                        <span className={cn(NAME_COLUMN, best && "font-semibold")}>
                            <span
                                className={cn(
                                    "block",
                                    nameSize(name),
                                    tag !== undefined && "leading-5",
                                )}
                            >
                                {name}
                            </span>
                            {tag !== undefined && (
                                <span className="block text-xs leading-4 font-normal text-wafuu-sumi-light">
                                    {tag}
                                </span>
                            )}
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
                                    <span className={cn(changed && CHANGED_CLASS)}>
                                        <BookScore value={value} />
                                    </span>
                                )}
                            </span>
                        )}
                        {read && (
                            <span className={cn(READ_COLUMN, "text-base")}>
                                {read.score ? (
                                    <BookReadScore score={read.score} mate={labels.mate} />
                                ) : read.waits ? (
                                    <span className="text-wafuu-sumi-light motion-safe:animate-pulse">
                                        <span aria-hidden="true">…</span>
                                        <span className="sr-only">{labels.waiting}</span>
                                    </span>
                                ) : (
                                    <BookNoValue label={labels.unread} />
                                )}
                            </span>
                        )}
                    </span>
                    <span
                        className={cn(
                            "min-w-0 flex-1 items-center gap-2",
                            read ? WITH_READ : "flex",
                        )}
                    >
                        <span className={REPLIES}>
                            {replies.map((reply, i) => (
                                <span
                                    key={replies
                                        .slice(0, i + 1)
                                        .map(({ usiMove }) => usiMove)
                                        .join(" ")}
                                >
                                    {pvMoveText(reply.displayText)}
                                </span>
                            ))}
                        </span>
                        <span className="shrink-0 text-xs text-wafuu-sumi-light">
                            {ahead && aheadText(ahead, labels.short)}
                        </span>
                    </span>
                    {!action && (
                        <NextIcon
                            className={cn(
                                "ms-auto size-3.5 shrink-0 text-wafuu-sumi-light",
                                // 先の無い手に、先があるように見せない。
                                ahead?.end === "stop" && ahead.count === 0 && "invisible",
                            )}
                        />
                    )}
                </button>
                {action && <div className="shrink-0 pe-3">{action}</div>}
            </div>
        </div>
    );
}

/** これから手が入る行。読み始めたときに下の物を動かさないために、先に場所を取る。 */
export function BookWaitingRow() {
    return (
        <div className="flex h-full items-center gap-2 border-b border-border px-3" aria-hidden>
            <span className={RANK_COLUMN} />
            <span className={NAME_COLUMN}>
                <span className="block h-3 w-10 rounded-sm bg-muted motion-safe:animate-pulse" />
            </span>
            <span className={VALUE_COLUMN} />
            <span className={READ_COLUMN}>
                <span className="ms-auto block h-3 w-8 rounded-sm bg-muted motion-safe:animate-pulse" />
            </span>
        </div>
    );
}

interface BookCandidateColumnsProps {
    /** 定跡の値の列の名前。 */
    value: string;
    /** 検討の値の列の名前。検討の間だけ渡す。 */
    read?: string;
    /** 続きの手と、その長さの列の名前。 */
    ahead: string;
    /** 今の読みで最善の手。 */
    best?: ReactNode;
    children?: ReactNode;
}

export const BOOK_COLUMNS_HEIGHT = 28;

/** 行の上に出す列の名前。検討の間は、右の空きに、読みの深さなどを置く。 */
export function BookCandidateColumns({
    value,
    read,
    ahead,
    best,
    children,
}: BookCandidateColumnsProps) {
    return (
        <div className="@container">
            <div className="flex h-7 shrink-0 items-center gap-2 border-b border-border px-3 text-xs whitespace-nowrap text-wafuu-sumi-light">
                <span className={BEST_COLUMN}>{best}</span>
                <span className={VALUE_COLUMN}>{value}</span>
                {read !== undefined && <span className={READ_COLUMN}>{read}</span>}
                <span className={cn("ps-1", read !== undefined && WITH_READ)}>{ahead}</span>
                <span className="flex min-w-0 flex-1 justify-end">{children}</span>
            </div>
        </div>
    );
}

export interface BookMoreRowProps {
    label: string;
    /** 何手目の何件かまで言う名前。 */
    name: string;
    /** 残りの手を出してある。 */
    open?: boolean;
    onPress: () => void;
}

/** 次の手の最後の行。残りの手を出すか、また畳む。 */
export function BookMoreRow({ label, name, open = false, onPress }: BookMoreRowProps) {
    return (
        <button
            type="button"
            data-book-candidate=""
            aria-label={name}
            aria-expanded={open}
            className="flex h-full w-full cursor-pointer items-center justify-center gap-1 bg-wafuu-washi px-3 text-sm text-wafuu-sumi hover:bg-wafuu-washi-warm focus-visible:focus-ring-inset"
            onClick={onPress}
        >
            {label}
            <ChevronIcon expanded={open} />
        </button>
    );
}
