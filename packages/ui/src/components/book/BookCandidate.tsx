import type { PositionState, StudyScore } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import type { ReactNode } from "react";
import { formatBookMove, withTurnMark } from "../../notation/moveDisplay";
import { ChevronIcon } from "../chevron-icon";
import { useMoveDisplayNotation } from "../shogi-match/hooks/useMoveNotation";
import {
    aheadCount,
    aheadText,
    type BookAhead,
    BookAheadButton,
    type BookAheadLabels,
    BookReply,
    type BookWhole,
    BookWholeAhead,
    CHEVRON,
    DOTS,
    oneLine,
    placeAhead,
    rem,
    replyNames,
    replyWidth,
    stackAhead,
} from "./BookAhead";
import { BookNoValue, BookScore } from "./BookText";
import { BRANCH } from "./branch";
import { lookHandlers } from "./lookHandlers";

/** 検討の読み。 */
export interface BookRead {
    /** まだ読んでいない手は null。 */
    score: StudyScore | null;
    /** これから値が入る。 */
    waits: boolean;
}

/** 行の大きさ。長さは rem の 1/16。 */
export interface BookRowSize {
    /** 行の幅。続きの手と終わりの言葉は、ここに入るだけを出す。 */
    width: number;
    /** 閉じているときの行の高さと、開いた続きの 1 段の高さ。 */
    row: number;
    line: number;
    /** 指で使う狭い画面。行の中の続きは 1 手ずつ押せず、行の右側の全部が、開くボタンになる。 */
    touch: boolean;
}

export interface BookCandidateRowProps {
    size: BookRowSize;
    position: PositionState;
    /** 候補手の手数。 */
    ply: number;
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
    /** 続きを開いている。`whole` は、その全部で、届くまでは省く。 */
    open?: boolean;
    whole?: BookWhole;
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
    /** `then` は、続けて進む手。 */
    onSelect: (usi: string, then?: readonly string[]) => void;
    /** 続きを開くか、畳む。 */
    onOpen: (usi: string) => void;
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
        unread: string;
        waiting: string;
        mate: string;
    };
}

interface Columns {
    /** 行の左右の余白と、列の間。 */
    row: string;
    gap: string;
    name: string;
    value: string;
    /** 定跡の値と読み違えないように、列の間を手の名前との間より広くする。 */
    read: string;
    /** 列の名前の行の、順位と手の名前の上。 */
    lead: string;
    /** 続きの手より前にある物の幅。検討の値の列が増える分は `wider`。 */
    used: number;
    wider: number;
    /** 手の名前が 1 行に入る、漢字の数。 */
    letters: number;
}

const RANK_COLUMN = "size-5 shrink-0";
/** 桁の多い数は、右端をそろえたまま、左へはみ出す。 */
const NUMBER_COLUMN = "flex shrink-0 justify-end text-base";
/** 列の幅。列の名前と中身、検討の前と後で、同じ幅にそろえる。 */
const WIDE: Columns = {
    row: "ps-3 pe-3",
    gap: "gap-2",
    name: "w-16",
    value: "w-12",
    read: "w-14",
    lead: "w-23",
    used: 168,
    wider: 64,
    letters: 4,
};
const TIGHT: Columns = {
    row: "ps-2 pe-2",
    gap: "gap-1.5",
    name: "w-16",
    value: "w-12",
    read: "w-13.5",
    lead: "w-22.5",
    used: 158,
    wider: 60,
    letters: 4,
};
const SLIM: Columns = {
    row: "ps-1 pe-1",
    gap: "gap-1",
    name: "w-12",
    value: "w-11",
    read: "w-11.5",
    lead: "w-18",
    used: 132,
    wider: 50,
    letters: 3,
};
/** 続きを 1 行に並べる幅が無い行か。 */
export const isSlim = (width: number) => width < 300;
const columnsOf = (width: number) => (isSlim(width) ? SLIM : width < 420 ? TIGHT : WIDE);
/** 続きと、その列の名前を出すか。検討の間の狭い行では、名前の所に読みの深さを置くので、どちらも出さない。 */
export const showsAhead = (width: number, reads: boolean) => !reads || columnsOf(width) === WIDE;
/** 行の右端のボタンと、その左の間。 */
const ACTION_WIDTH = 98;
/** 開く印だけを置くのに要る幅。 */
const LEAST_ROOM = 24;

/** 手の名前の列に、縮めずに入る字の大きさ。「3二銀不成」のように長い名前だけ、小さい字にする。 */
function nameSize(name: string, room: number): string {
    const letters = [...name].reduce((sum, letter) => sum + (letter > "\u00ff" ? 1 : 0.6), 0);
    if (letters <= room * 1.1) return "text-base";
    return letters <= room * 1.25 ? "text-sm" : "text-xs";
}
/** いま替わった値を、短く光らせる。 */
export const CHANGED_CLASS = "rounded-sm motion-safe:animate-value-changed";

/** 今の読みで最善の手の帯。盤の塗った矢印と同じ色で、評価値の赤と青が読める濃さにする。 */
const BEST_BAND = { sente: "bg-wafuu-shu/15", gote: "bg-wafuu-ai/15" };

const signed = (value: number) => `${value > 0 ? "+" : ""}${value}`;

/** 読んだ値の、読み上げの言葉。 */
const bookReadText = (
    score: StudyScore,
    { read, mate }: Pick<BookCandidateRowProps["labels"], "read" | "mate">,
) => read(score.kind === "cp" ? signed(score.value) : `${mate}${score.plies ?? ""}`);

function describe(name: string, until: string | null, props: BookCandidateRowProps) {
    const { move, rank, best, played, read, labels } = props;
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
        until,
    ];
    return parts.filter(Boolean).join(", ");
}

interface BookReadScoreProps {
    score: StudyScore;
    mate: string;
}

/** 読んだ値。詰みは、勝つ側の色で手数を書く。 */
function BookReadScore({ score, mate }: BookReadScoreProps) {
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

interface RowAheadProps
    extends Pick<
        BookCandidateRowProps,
        "position" | "ply" | "size" | "open" | "whole" | "onSelect" | "onOpen" | "labels"
    > {
    ahead: BookAhead;
    /** 候補手の名前。 */
    name: string;
    until: string;
    room: number;
}

/** 行の右側。入るだけの続きの手と、押すと続きの全部を開く「31手目まで」。 */
function RowAhead(props: RowAheadProps) {
    const { ahead, position, ply, name, until, size, room, open = false, whole, labels } = props;
    const notation = useMoveDisplayNotation();
    const { usi } = ahead;
    const count = aheadCount(ahead);
    const replies = ahead.replies.slice(0, count);
    const names = whole ? [] : replyNames(position, usi, replies, notation);
    const words = (lines: readonly string[]) => (
        <span className={cn("text-right leading-4", ahead.merge || "text-wafuu-sumi-light")}>
            {lines.map((line) => (
                <span key={line} className="block">
                    {line}
                </span>
            ))}
        </span>
    );
    if (count === 0) {
        const { lines } = placeAhead([], 0, until, room);
        return (
            <span className={cn("text-xs whitespace-nowrap", isSlim(size.width) || "ms-auto pe-5")}>
                {words(lines)}
            </span>
        );
    }
    const button = {
        open,
        label: labels.open(name, oneLine(until)),
        onPress: () => props.onOpen(usi),
    };
    if (isSlim(size.width)) {
        return (
            <BookAheadButton {...button}>
                <span className="min-w-0 flex-1 text-left text-xs leading-4">
                    {stackAhead(names, count, until, room).map((line, i, { length }) => (
                        <span
                            key={line}
                            className={cn(
                                "block",
                                i === length - 1 && !ahead.merge && "text-wafuu-sumi-light",
                            )}
                        >
                            {line}
                        </span>
                    ))}
                </span>
            </BookAheadButton>
        );
    }
    const { shown, dots, lines } = placeAhead(names, count, until, room);
    const seen = names.slice(0, shown);
    const rest = (
        <span className="flex flex-1 items-center text-xs">
            {dots && (
                <span className="text-center text-wafuu-sumi-light" style={{ width: rem(DOTS) }}>
                    …
                </span>
            )}
            <span className="ms-auto">{words(lines)}</span>
        </span>
    );
    if (size.touch) {
        return (
            <BookAheadButton {...button}>
                {seen.map((reply, i) => {
                    const at = ply + 1 + i;
                    return (
                        <span
                            key={at}
                            className="shrink-0 text-center text-xs"
                            style={{ width: rem(replyWidth(reply)) }}
                        >
                            {reply}
                        </span>
                    );
                })}
                {rest}
            </BookAheadButton>
        );
    }
    return (
        <>
            {seen.map((reply, i) => {
                const at = ply + 1 + i;
                return (
                    <BookReply
                        key={at}
                        inRow
                        repeats={shown < count}
                        ply={at}
                        name={reply}
                        width={replyWidth(reply)}
                        onSelect={() => props.onSelect(usi, replies.slice(0, i + 1))}
                        label={labels.move}
                    />
                );
            })}
            {shown === count ? (
                // 開くボタンのある行と、言葉の右端をそろえる。
                <span
                    className="ms-auto text-xs whitespace-nowrap"
                    style={{ paddingInlineEnd: rem(CHEVRON) }}
                >
                    {words(lines)}
                </span>
            ) : (
                <BookAheadButton {...button}>{rest}</BookAheadButton>
            )}
        </>
    );
}

/** 次の手の 1 行。続きを開いた行では、その下に続きの全部を並べる。 */
export function BookCandidateRow(props: BookCandidateRowProps) {
    const { size, position, ply, move, rank, best = false, next, played, looked, changed } = props;
    const { read, action, open, whole, onSelect, onPreview, labels } = props;
    const { usi, value, origin } = move;
    const notation = useMoveDisplayNotation();
    const nameOf = (usi: string) => formatBookMove(position, usi, notation, props.previousMove);
    const name = nameOf(usi);
    const ahead = props.ahead?.usi === usi ? props.ahead : undefined;
    const markedName = (usi: string) => withTurnMark(position.turn, nameOf(usi));
    const until = ahead ? aheadText(ahead, ply, markedName, labels) : null;
    const tag =
        origin !== null && origin !== "book" ? labels[origin] : played ? labels.record : undefined;
    const sente = position.turn === "sente";
    const outlined = !best && (played || next);
    const columns = columnsOf(size.width);
    const end = columns === WIDE ? 12 : columns === TIGHT ? 8 : 4;
    const room = showsAhead(size.width, read !== undefined)
        ? size.width - columns.used - (read ? columns.wider : 0) - (action ? ACTION_WIDTH : 0) - end
        : 0;
    return (
        // 上の行の続きを開くと、この行は、開いた字の上を動いて下がる。
        <div
            data-book-row={usi}
            className="h-full border-b border-border bg-background text-wafuu-sumi"
        >
            <div
                className={cn(
                    "relative flex items-center",
                    columns.row,
                    looked && "bg-wafuu-washi-warm",
                )}
                style={{ height: rem(size.row) }}
            >
                <button
                    type="button"
                    data-book-candidate=""
                    data-press={rank === 1 || next ? "follow" : "other"}
                    aria-label={describe(name, until && oneLine(until), props)}
                    data-usage-action={next ? undefined : BRANCH.usageAction}
                    className={cn(
                        // 右の空きを押しても選べるように、押せる所を行の全体に広げる。続きとボタンは、その上に重なる。
                        "flex shrink-0 cursor-pointer items-center self-stretch text-left whitespace-nowrap after:absolute after:inset-0 focus-visible:outline-none active:after:bg-wafuu-sumi/5 focus-visible:after:focus-ring-inset",
                        columns.gap,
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
                            "-mx-1 flex min-h-8 items-center rounded-md px-1",
                            columns.gap,
                            read && best && BEST_BAND[position.turn],
                        )}
                    >
                        <span className={cn("shrink-0", columns.name, best && "font-semibold")}>
                            <span
                                className={cn(
                                    "block",
                                    nameSize(name, columns.letters),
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
                            <span className={cn(NUMBER_COLUMN, columns.value)}>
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
                            <span className={cn(NUMBER_COLUMN, columns.read)}>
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
                </button>
                <div
                    className={cn(
                        "flex min-w-0 flex-1 items-center self-stretch",
                        columns === TIGHT ? "ms-1.5" : !(columns === SLIM && read) && "ms-2",
                    )}
                >
                    {ahead && until !== null && room >= LEAST_ROOM && (
                        <RowAhead
                            {...{ ahead, position, ply, name, until, size, room, open, whole }}
                            {...{ onSelect, labels }}
                            onOpen={props.onOpen}
                        />
                    )}
                </div>
                {action && <div className="relative ms-1.5 shrink-0">{action}</div>}
            </div>
            {open && whole && (
                <BookWholeAhead
                    whole={whole}
                    ply={ply}
                    line={size.line}
                    onSelect={(then) => onSelect(usi, then)}
                    labels={labels}
                />
            )}
        </div>
    );
}

/** これから手が入る行。読み始めたときに下の物を動かさないために、先に場所を取る。 */
export function BookWaitingRow({ width }: Pick<BookRowSize, "width">) {
    const columns = columnsOf(width);
    return (
        <div
            className={cn(
                "flex h-full items-center border-b border-border",
                columns.row,
                columns.gap,
            )}
            aria-hidden
        >
            <span className={RANK_COLUMN} />
            <span className={cn("shrink-0", columns.name)}>
                <span className="block h-3 w-10 rounded-sm bg-muted motion-safe:animate-pulse" />
            </span>
            <span className={cn(NUMBER_COLUMN, columns.value)} />
            <span className={cn(NUMBER_COLUMN, columns.read)}>
                <span className="block h-3 w-8 rounded-sm bg-muted motion-safe:animate-pulse" />
            </span>
        </div>
    );
}

interface BookCandidateColumnsProps extends Pick<BookRowSize, "width"> {
    /** 定跡の値の列の名前。 */
    value: string;
    /** 検討の値の列の名前。検討の間だけ渡す。 */
    read?: string;
    /** 続きの手と、終わる手数の列の名前。 */
    ahead: string;
    /** 順位と手の名前の上に置くもの。 */
    lead?: ReactNode;
    children?: ReactNode;
}

export const BOOK_COLUMNS_HEIGHT = 28;

/** 行の上に出す列の名前。検討の間は、右の空きに、読みの深さなどを置く。 */
export function BookCandidateColumns({
    width,
    value,
    read,
    ahead,
    lead,
    children,
}: BookCandidateColumnsProps) {
    const columns = columnsOf(width);
    return (
        <div
            className={cn(
                "flex h-7 shrink-0 items-center border-b border-border text-xs whitespace-nowrap text-wafuu-sumi-light",
                columns.row,
                columns.gap,
            )}
        >
            <span className={cn("shrink-0", columns.lead)}>{lead}</span>
            <span className={cn("flex shrink-0 justify-end", columns.value)}>{value}</span>
            {read !== undefined && (
                <span className={cn("flex shrink-0 justify-end", columns.read)}>{read}</span>
            )}
            {showsAhead(width, read !== undefined) && <span>{ahead}</span>}
            <span className="flex min-w-0 flex-1 justify-end">{children}</span>
        </div>
    );
}

/** 表を送って 1 位の行が見えないときに、列の名前の行に置く。押すと、送る前の所へ戻る。 */
export function BookToFirst({ label, onPress }: { label: string; onPress: () => void }) {
    return (
        <button
            type="button"
            className="relative flex h-5 cursor-pointer items-center gap-1 rounded-md bg-wafuu-washi-warm px-1.5 text-xs text-wafuu-sumi after:absolute after:-inset-x-1 after:-inset-y-2.5 focus-visible:focus-ring"
            onMouseDown={(event) => event.preventDefault()}
            onClick={onPress}
        >
            <ChevronIcon expanded className="size-3.5" />
            {label}
        </button>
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
