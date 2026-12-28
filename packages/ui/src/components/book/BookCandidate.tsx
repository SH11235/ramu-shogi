import type { PositionState, StudyScore } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import type { ReactNode } from "react";
import { formatBookMove, type MoveDisplayNotation } from "../../notation/moveDisplay";
import { ChevronIcon } from "../chevron-icon";
import { useMoveDisplayNotation } from "../shogi-match/hooks/useMoveNotation";
import {
    type BookAhead,
    type BookAheadLabels,
    BookAheadText,
    BookAheadToggle,
    type BookWhole,
    BookWholeAhead,
    placeAhead,
    rem,
    replyNames,
} from "./BookAhead";
import { BookNoValue, BookScore } from "./BookText";
import { BRANCH } from "./branch";
import { lookHandlers } from "./lookHandlers";
import { textWidth } from "./textWidth";

/** 検討の読み。 */
export interface BookRead {
    /** まだ読んでいない手は null。 */
    score: StudyScore | null;
    /** これから値が入る。 */
    waits: boolean;
}

/** 行の大きさ。長さは rem の 1/16。 */
export interface BookRowSize {
    /** 行の幅。続きの手は、ここに入るだけを出す。 */
    width: number;
    /** 閉じているときの行の高さと、開いた続きの 1 段の高さ。 */
    row: number;
    line: number;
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
        /** 候補手に無い手では、指すと着く定跡の局面の値。着く手にだけある。 */
        value: number | null;
        /** 定跡に載っていない手は null。 */
        origin: "book" | "added" | "revised" | null;
    };
    /** 評価値の順。定跡に載っていない手は null。検討の間は、読みの順と取り違えるので出さない。 */
    rank: number | null;
    /** 盤の塗った矢印の手。同じ矢印の印を付け、検討の間は、手の名前から今の読みの値までも同じ色で塗る。 */
    best?: boolean;
    /** 届くまでは省く。 */
    ahead?: BookAhead;
    /** 続きを開いている。`whole` は、その全部で、届くまでは省く。 */
    open?: boolean;
    whole?: BookWhole;
    /** 手送りの「›」で進む手。 */
    next?: boolean;
    /** 渡された棋譜で指した手。盤と同じ枠の印を付け、棋譜の手だと書く。`best` なら、印は矢印の方だけにする。 */
    played?: boolean;
    /** マウスかキーで見ている。盤に、この手の矢印を出している。 */
    looked?: boolean;
    /** 定跡の値が、いま替わった。 */
    changed?: boolean;
    /** 検討の間だけ渡す。定跡の値の横に並べる。 */
    read?: BookRead;
    /** 行の右端のボタンと、その幅。 */
    action?: { node: ReactNode; width: number } | null;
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
        returns: string;
        read: (text: string) => string;
        unread: string;
        waiting: string;
        mate: string;
    };
}

interface Columns {
    /** 行の左の余白と、列の間。 */
    row: string;
    gap: string;
    /** 矢印の印と順位。 */
    mark: string;
    name: string;
    value: string;
    /** 定跡の値と読み違えないように、列の間を手の名前との間より広くする。 */
    read: string;
    /** 列の名前の行の、順位と手の名前の上。 */
    lead: string;
    /** 評価値と続きの手の間。行と、列の間のある列の名前。 */
    ahead: readonly [row: string, head: string];
    /** 続きと、続きを開くボタンの仕切りの間。 */
    end: number;
    /** 続きの手より前にある物の幅。検討の値の列が増える分は `wider`。 */
    used: number;
    wider: number;
    /** 検討の間の、列の名前の行で、右の空きのほかに使う幅。続きの手の列の名前は含まない。 */
    names: number;
    /** 続きを開くボタンの幅。 */
    toggle: number;
    /** 手の名前が 1 行に入る、漢字の数。 */
    letters: number;
    /** 手の名前の左端から、評価値の右端まで。 */
    pair: number;
}

/** 桁の多い数は、右端をそろえたまま、左へはみ出す。 */
const NUMBER_COLUMN = "flex shrink-0 justify-end text-base";
/** 列の幅。列の名前と中身、検討の前と後で、同じ幅にそろえる。 */
const WIDE: Columns = {
    row: "ps-3",
    gap: "gap-2",
    mark: "w-8",
    name: "w-16",
    value: "w-12",
    read: "w-14",
    lead: "w-26",
    ahead: ["ms-4", "ms-2"],
    end: 8,
    used: 188,
    wider: 64,
    names: 252,
    toggle: 40,
    letters: 4,
    pair: 120,
};
const TIGHT: Columns = {
    row: "ps-2",
    gap: "gap-1.5",
    mark: "w-7",
    name: "w-16",
    value: "w-12",
    read: "w-13.5",
    lead: "w-24.5",
    ahead: ["ms-3", "ms-1.5"],
    end: 8,
    used: 172,
    wider: 60,
    names: 234,
    toggle: 40,
    letters: 4,
    pair: 118,
};
const SLIM: Columns = {
    row: "ps-1",
    gap: "gap-1",
    mark: "w-6.5",
    name: "w-12",
    value: "w-11",
    read: "w-12.5",
    lead: "w-19.5",
    ahead: ["ms-1.5", "ms-0.5"],
    end: 4,
    used: 136,
    wider: 54,
    names: 192,
    toggle: 32,
    letters: 3,
    pair: 96,
};
/** 列を詰める、狭い行か。 */
export const isSlim = (width: number) => width < 300;
/** この幅からは、検討の間も、行の右端のボタンの左に続きの手が入る。 */
const ROOMY = 460;
const columnsOf = (width: number) => (isSlim(width) ? SLIM : width < ROOMY ? TIGHT : WIDE);
/** 続きと、その列の名前を出すか。検討の間の狭い行では、名前の所に読みの深さを置くので、どちらも出さない。 */
export const showsAhead = (width: number, reads: boolean) => !reads || columnsOf(width) === WIDE;
/** 行の右端のボタンの、左右の間。 */
const ACTION_GAP = 6;

/** 検討の間の、幅 `width` の行で、右端のボタンに使える幅。 */
export function actionRoom(width: number): number {
    const columns = columnsOf(width);
    const after = showsAhead(width, true) ? columns.end + columns.toggle : 0;
    return width - columns.used - columns.wider - ACTION_GAP - after;
}

/** 大きい順の、字の大きさ。 */
const SIZES = [
    { px: 16, text: "text-base" },
    { px: 14, text: "text-sm" },
    { px: 12, text: "text-xs" },
] as const;

/** 手の名前の列に、縮めずに入る字の大きさ。「3二銀不成」のように長い名前だけ、小さい字にする。 */
function nameSize(name: string, room: number) {
    const letters = [...name].reduce((sum, letter) => sum + (letter > "\u00ff" ? 1 : 0.6), 0);
    if (letters <= room * 1.1) return SIZES[0];
    return letters <= room * 1.25 ? SIZES[1] : SIZES[2];
}

/** 左へはみ出しても、手の名前に重ならない評価値の字の大きさ。 */
const scoreSize = (value: number, room: number) =>
    SIZES.find(({ px }) => textWidth(signed(value), px) <= room) ?? SIZES[2];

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
        !read && rank !== null && labels.rank(rank),
        origin === null && (value === null ? labels.outside : labels.returns),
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

interface BookMarkProps {
    turn: PositionState["turn"];
}

/** 棋譜の手が盤で着く升と、同じ枠の印。 */
export function BookPlayedMark({ turn }: BookMarkProps) {
    return (
        <span
            aria-hidden="true"
            className={cn(
                "size-4 shrink-0 rounded-sm ring-2 ring-inset",
                turn === "sente"
                    ? "bg-wafuu-shu/20 ring-wafuu-shu"
                    : "bg-wafuu-ai/25 ring-wafuu-ai",
            )}
        />
    );
}

/** 盤の矢印と同じ形の印。薦める手だけに付ける。 */
function BookArrowMark({ turn }: BookMarkProps) {
    return (
        <svg
            aria-hidden="true"
            viewBox="2 1 16 18"
            className={cn(
                "size-4 shrink-0",
                turn === "sente"
                    ? "fill-wafuu-shu stroke-wafuu-shu"
                    : "rotate-180 fill-wafuu-ai stroke-wafuu-ai",
            )}
            strokeWidth={1.5}
            strokeLinejoin="round"
        >
            <path d="M10 2.5L16.5 9.5H12.75V17.5H7.25V9.5H3.5Z" />
        </svg>
    );
}

interface RowAheadProps extends Pick<BookCandidateRowProps, "position" | "labels"> {
    ahead: BookAhead;
    room: number;
}

/** 閉じた行に並べる続き。 */
function rowAhead({ ahead, position, room, labels }: RowAheadProps, notation: MoveDisplayNotation) {
    const { usi, replies, end } = ahead;
    const names = replyNames(position, usi, replies, notation);
    const ending = end === "repetition" ? labels.repetition : undefined;
    return { names, ending, place: placeAhead(names, { room, ending, more: end === "limit" }) };
}

/** 続きが 1 手だけで、閉じた行に全部出ているか。開いても、同じ手がもう 1 つ出るだけになる。 */
function showsWhole({ names, ending, place }: ReturnType<typeof rowAhead>) {
    const isClosed = ending === undefined || place.closes;
    return names.length === 1 && place.count === 1 && !place.dots && isClosed;
}

/** 閉じた行の続き。 */
function RowAhead(props: RowAheadProps) {
    const { ahead, room, labels } = props;
    const notation = useMoveDisplayNotation();
    const repeats = ahead.end === "repetition";
    if (ahead.replies.length === 0) {
        const text = repeats ? labels.repetition : labels.none;
        // 右端のボタンに押されて途中で切れるくらいなら、書かない。
        if (textWidth(text, 12) > room) return null;
        return <span className="text-xs whitespace-nowrap">{text}</span>;
    }
    return <BookAheadText {...rowAhead(props, notation)} />;
}

/** 次の手の 1 行。続きを開いた行では、その下に続きの全部を並べる。 */
export function BookCandidateRow(props: BookCandidateRowProps) {
    const { size, position, ply, move, rank, best = false, next, played, looked, changed } = props;
    const { read, action, open = false, whole, onSelect, onPreview, labels } = props;
    const { usi, value, origin } = move;
    const notation = useMoveDisplayNotation();
    const nameOf = (usi: string) => formatBookMove(position, usi, notation, props.previousMove);
    const name = nameOf(usi);
    const ahead = props.ahead?.usi === usi ? props.ahead : undefined;
    const until =
        ahead?.replies.length === 0
            ? ahead.end === "repetition"
                ? labels.repetition
                : labels.none
            : null;
    /** 同じ順位の手は、矢印を引くのがどれでも、字の太さをそろえる。 */
    const strong = read ? best : best || rank === 1;
    const tag =
        origin === null && value !== null
            ? labels.returns
            : origin !== null && origin !== "book"
              ? labels[origin]
              : played
                ? labels.record
                : undefined;
    const columns = columnsOf(size.width);
    const named = nameSize(name, columns.letters);
    const hasAhead = showsAhead(size.width, read !== undefined);
    const room =
        size.width -
        columns.used -
        (read ? columns.wider : 0) -
        (action ? action.width + ACTION_GAP : 0) -
        columns.end -
        columns.toggle;
    const folds =
        ahead !== undefined &&
        ahead.replies.length > 0 &&
        (open || !showsWhole(rowAhead({ ahead, position, room, labels }, notation)));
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
                    aria-label={describe(name, until, props)}
                    data-usage-action={next ? undefined : BRANCH.usageAction}
                    className={cn(
                        // 続きを押しても選べるように、押せる所を行の全体に広げる。右端のボタンだけが、その上に重なる。
                        "flex shrink-0 cursor-pointer items-center self-stretch text-left whitespace-nowrap after:absolute after:inset-0 focus-visible:outline-none active:after:bg-wafuu-sumi/5 focus-visible:after:focus-ring-inset",
                        columns.gap,
                    )}
                    onClick={() => onSelect(usi)}
                    {...lookHandlers((looking) => onPreview?.(looking ? usi : null))}
                >
                    <span
                        className={cn("flex shrink-0 items-center justify-between", columns.mark)}
                    >
                        <span className="flex w-4">
                            {best ? (
                                <BookArrowMark turn={position.turn} />
                            ) : (
                                played && <BookPlayedMark turn={position.turn} />
                            )}
                        </span>
                        {!read && rank !== null && (
                            <span
                                className={cn(
                                    "font-mono text-xs",
                                    !strong && "text-wafuu-sumi-light",
                                )}
                            >
                                {rank}
                            </span>
                        )}
                    </span>
                    {/* 手の名前から今の読みの値までを、盤の塗った矢印と同じ色で一続きにする。 */}
                    <span
                        className={cn(
                            "-mx-1 flex min-h-8 items-center rounded-md px-1",
                            columns.gap,
                            read && best && BEST_BAND[position.turn],
                        )}
                    >
                        <span className={cn("shrink-0", columns.name, strong && "font-semibold")}>
                            <span
                                className={cn(
                                    "block",
                                    named.text,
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
                        {origin === null && value === null && !read ? (
                            <span className="shrink-0 text-xs">{labels.outside}</span>
                        ) : (
                            <span className={cn(NUMBER_COLUMN, columns.value)}>
                                {value === null ? (
                                    <BookNoValue
                                        label={origin === null ? labels.outside : labels.noValue}
                                    />
                                ) : (
                                    <span
                                        className={cn(
                                            scoreSize(
                                                value,
                                                columns.pair - textWidth(name, named.px),
                                            ).text,
                                            changed && CHANGED_CLASS,
                                        )}
                                    >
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
                        !(columns === SLIM && read) && columns.ahead[0],
                    )}
                    // 続きを出さない行では、右端のボタンに回す。
                    style={{ marginInlineEnd: rem(hasAhead || columns === SLIM ? columns.end : 0) }}
                >
                    {ahead && hasAhead && !(open && whole) && (
                        <RowAhead {...{ ahead, position, room, labels }} />
                    )}
                </div>
                {action && (
                    // 字の長い言語では、残りの幅に詰める。右端から切れない。
                    <div
                        className="relative flex min-w-0 justify-end"
                        style={{ width: rem(action.width), marginInlineEnd: rem(ACTION_GAP) }}
                    >
                        {action.node}
                    </div>
                )}
                {hasAhead && (
                    <div className="flex self-stretch" style={{ width: rem(columns.toggle) }}>
                        {folds && (
                            <BookAheadToggle
                                open={open}
                                label={labels.open(name)}
                                width={columns.toggle}
                                onPress={() => props.onOpen(usi)}
                            />
                        )}
                    </div>
                )}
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
            <span className={cn("shrink-0", columns.mark)} />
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
    /** 続きの手の列の名前。続きのある行が無ければ省く。 */
    ahead?: string;
    /** 順位と手の名前の上に置くもの。 */
    lead?: ReactNode;
    /** 検討の間、右の空きに置くもの。空きの幅を渡す。 */
    children?: (room: number) => ReactNode;
}

export const BOOK_COLUMNS_HEIGHT = 28;

/** 続きの列の名前の、左右の間。 */
const AROUND_AHEAD = 16;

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
    const hasAhead = ahead !== undefined && showsAhead(width, read !== undefined);
    const room = width - columns.names - (hasAhead ? textWidth(ahead, 12) + AROUND_AHEAD : 0);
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
            {hasAhead && <span className={columns.ahead[1]}>{ahead}</span>}
            <span
                className={cn(
                    "flex min-w-0 flex-1 justify-end",
                    columns === SLIM ? "pe-1" : "pe-2",
                )}
            >
                {read !== undefined && children?.(room)}
            </span>
        </div>
    );
}

interface BookToRowProps {
    /** 行は、見えている所より下にある。 */
    down?: boolean;
    className?: string;
    onPress: () => void;
    children: ReactNode;
}

/** 列の名前の行に置く、いま見えていない行へ表を送る札。手は進まない。 */
export function BookToRow({ down = false, className, onPress, children }: BookToRowProps) {
    return (
        <button
            type="button"
            data-book-to-row=""
            className={cn(
                "relative flex h-5 w-max cursor-pointer items-center gap-1 rounded-md bg-wafuu-washi-warm px-1 text-xs whitespace-nowrap text-wafuu-sumi after:absolute after:-inset-x-1 after:-inset-y-2.5 focus-visible:focus-ring",
                className,
            )}
            onMouseDown={(event) => event.preventDefault()}
            onClick={onPress}
        >
            {children}
            <ChevronIcon expanded={!down} className="size-3.5" />
        </button>
    );
}

interface BookToBestReadProps
    extends Omit<BookReadScoreProps, "score">,
        Pick<BookToRowProps, "down" | "onPress"> {
    /** `☖4四歩`。 */
    name: string;
    turn: PositionState["turn"];
    /** 読み上げで、手の名前の前に付ける言葉。 */
    label: string;
    /** 省くと、手の名前だけを書く。 */
    score: StudyScore | null;
}

/** 今の読みで最善の手と値。その行が見えないときに出し、押すと、そこまで表を送る。 */
export function BookToBestRead(props: BookToBestReadProps) {
    const { name, turn, label, down, onPress, score, mate } = props;
    return (
        <BookToRow down={down} className={BEST_BAND[turn]} onPress={onPress}>
            <BookArrowMark turn={turn} />
            <span className="sr-only">{label}</span>
            <span className="font-semibold">{name}</span>
            {score && <BookReadScore score={score} mate={mate} />}
        </BookToRow>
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
            className="flex h-full w-full cursor-pointer items-center justify-center gap-1 bg-wafuu-washi px-1 text-sm text-wafuu-sumi hover:bg-wafuu-washi-warm focus-visible:focus-ring-inset"
            onClick={onPress}
        >
            {label}
            <ChevronIcon expanded={open} />
        </button>
    );
}
