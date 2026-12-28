import type { PositionState } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import {
    convertPvToDisplay,
    type MoveDisplayNotation,
    pvMoveText,
} from "../../notation/moveDisplay";
import { ChevronIcon } from "../chevron-icon";
import { textWidth } from "./textWidth";

/** 候補手の先。1 位の手だけをたどったもの。 */
export interface BookAhead {
    usi: string;
    /** 続く手。`end` が `limit` なら、その先にもまだ続く。 */
    replies: readonly string[];
    end: "stop" | "limit" | "repetition";
    /** 続きの初めの `count` 手を指すと、上に並ぶ手 `usi` か、その続きと同じ局面になる。 */
    merge?: { usi: string; count: number };
}

export interface BookAheadLabels {
    /** 先が無い。 */
    none: string;
    repetition: string;
    /** 続きの途中で、ここから先は上に並ぶ手 `move` の続きと同じになる。 */
    same: (move: string) => string;
    /** 続きを開く・畳むボタン。 */
    open: (move: string) => string;
    ply: (ply: number) => string;
    move: (ply: number, move: string) => string;
}

/** 続きの手の名前。`usi` を指した後から並べる。 */
export const replyNames = (
    position: PositionState,
    usi: string,
    replies: readonly string[],
    notation: MoveDisplayNotation,
): string[] =>
    convertPvToDisplay([usi, ...replies], position, notation)
        .slice(1)
        .map(({ displayText }) => pvMoveText(displayText));

const LETTER = 12;
const widthOf = (text: string) => textWidth(text, LETTER);
/** 続きの手の間。 */
const REPLY_GAP = 6;
const DOTS = 14;
/** 棋譜の行と同じ書き方の、手数とその右の間。 */
const plyWidth = (ply: number) => widthOf(`${ply}`) + 4;
/** 開いた続きの、字の左右の余白。 */
const CELL_PAD = 6;

/** 行の右側に出すもの。 */
interface AheadPlace {
    /** 頭から並べる数。 */
    shown: number;
    /** 頭の後に、省いた手がある。 */
    dots: boolean;
    /** 最後の手か、最後の手の代わりの言葉も出す。 */
    last: boolean;
}

interface PlaceAheadOptions {
    /** 初めの続きの手の手数。 */
    ply: number;
    room: number;
    /** 最後の手の代わりに書く言葉。 */
    ending?: string;
    /** 最後の手の先にも、まだ続く。 */
    more?: boolean;
    /** 頭と最後の手を、2 段に分ける。 */
    stacked?: boolean;
}

/** `room` に、字を切らずに入るだけの続きの頭と、最後の手を選ぶ。 */
export function placeAhead(
    names: readonly string[],
    { ply, room, ending, more = false, stacked = false }: PlaceAheadOptions,
): AheadPlace {
    const total = names.length;
    const wide = names.map((name) => widthOf(name) + REPLY_GAP);
    const all = wide.reduce((sum, width) => sum + width, 0);
    const after = more ? DOTS : 0;
    const closing = ending === undefined ? 0 : widthOf(ending);
    if (all + closing + after <= room) return { shown: total, dots: false, last: closing > 0 };

    const heads = (left: number) => {
        let used = 0;
        const over = wide.findIndex((width) => {
            used += width;
            return used > left;
        });
        return over === -1 ? total : over;
    };
    const tail =
        (closing || plyWidth(ply + total - 1) + widthOf(names[total - 1] ?? "")) + after + DOTS;
    const shown = heads(stacked ? room : room - tail);
    if (shown > 0 && tail <= room) {
        return { shown, dots: shown < total - (closing > 0 ? 0 : 1), last: true };
    }
    const only = heads(room - DOTS);
    return { shown: only, dots: only > 0, last: false };
}

/** 開いた続きの 1 段。手の並びか、手と手の間に書く言葉。 */
type WholeLine =
    /** `skip` は、どの段も同じ側の手で始めるために空ける、頭の升の数。 */
    { from: number; to: number; skip: number } | { text: string };

export interface BookWhole {
    /** 続きの全部。`names` は手の名前。 */
    replies: readonly string[];
    names: readonly string[];
    lines: readonly WholeLine[];
    /** 頭の手数、1 手、1 行の幅と、1 行に並べる数。 */
    head: number;
    cell: number;
    per: number;
    height: number;
}

const WHOLE_PAD = 8;

interface PlaceWholeOptions {
    /** 候補手の手数。 */
    ply: number;
    width: number;
    line: number;
    /** 続きの `count` 手目の後に書く言葉。 */
    same?: { count: number; text: string };
    /** 最後の手の後に書く言葉。 */
    ending?: string;
}

/** 開いた続きの並べ方。1 行の手を偶数にそろえ、どの行も同じ側の手で始める。 */
export function placeWhole(
    replies: readonly string[],
    names: readonly string[],
    { ply, width, line, same, ending }: PlaceWholeOptions,
    labels: Pick<BookAheadLabels, "ply">,
): BookWhole {
    const total = names.length;
    const head = widthOf(labels.ply(ply + total)) + CELL_PAD;
    const cell = Math.max(line, Math.max(0, ...names.map(widthOf)) + CELL_PAD);
    const fits = Math.floor((width - 2 * WHOLE_PAD - head) / cell);
    const per = Math.max(1, fits - (fits > 1 ? fits % 2 : 0));
    const lines: WholeLine[] = [];
    function push(start: number, end: number) {
        for (let from = start; from < end; ) {
            const skip = from % Math.min(per, 2);
            const to = Math.min(end, from + per - skip);
            lines.push({ from, to, skip });
            from = to;
        }
    }
    push(0, same?.count ?? total);
    if (same) {
        lines.push({ text: same.text });
        push(same.count, total);
    }
    if (ending !== undefined) lines.push({ text: ending });
    return {
        replies,
        names,
        lines,
        head,
        cell,
        per,
        height: lines.length * line + WHOLE_PAD,
    };
}

export const rem = (length: number) => `${length / 16}rem`;

interface BookAheadTextProps {
    names: readonly string[];
    place: AheadPlace;
    /** 初めの続きの手の手数。 */
    ply: number;
    ending?: string;
    more?: boolean;
    stacked?: boolean;
}

/** 閉じた行の続き。入るだけの頭と、最後の手を棋譜の行と同じ書き方で出す。 */
export function BookAheadText({ names, place, ply, ending, more, stacked }: BookAheadTextProps) {
    const { shown, dots, last } = place;
    const lastPly = ply + names.length - 1;
    const mark = (
        <span className="shrink-0 text-center text-wafuu-sumi-light" style={{ width: rem(DOTS) }}>
            …
        </span>
    );
    const plies = names.map((name, i) => ({ at: ply + i, name }));
    const heads = plies.slice(0, shown).map(({ at, name }) => (
        <span key={at} className="shrink-0" style={{ width: rem(widthOf(name) + REPLY_GAP) }}>
            {name}
        </span>
    ));
    const closing = last && (
        <>
            {ending ?? (
                <>
                    <span
                        className="shrink-0 font-mono text-wafuu-sumi-light"
                        style={{ width: rem(plyWidth(lastPly)) }}
                    >
                        {lastPly}
                    </span>
                    {names.at(-1)}
                </>
            )}
            {more && mark}
        </>
    );
    if (stacked) {
        return (
            <span className="min-w-0 text-xs leading-4 whitespace-nowrap">
                <span className="flex">
                    {heads}
                    {!last && (dots || more) && mark}
                </span>
                {last && (
                    <span className="flex">
                        {dots && mark}
                        {closing}
                    </span>
                )}
            </span>
        );
    }
    return (
        <span className="flex min-w-0 flex-1 items-center text-xs whitespace-nowrap">
            {heads}
            {dots && mark}
            {last ? (
                <span className={cn("flex items-center", dots && "ms-auto")}>{closing}</span>
            ) : (
                more && !dots && mark
            )}
        </span>
    );
}

/** 押すとそこまでの全部の手が進むので、手前の手もまとめて色を付ける。 */
const REPLY =
    "shrink-0 cursor-pointer text-center text-xs text-wafuu-sumi focus-visible:focus-ring-inset active:bg-wafuu-washi-warm has-[~[data-book-reply]:active]:bg-wafuu-washi-warm [@media(hover:hover)]:hover:bg-wafuu-washi-warm [@media(hover:hover)]:has-[~[data-book-reply]:hover]:bg-wafuu-washi-warm";

interface BookWholeAheadProps {
    whole: BookWhole;
    /** 候補手の手数。 */
    ply: number;
    line: number;
    onSelect: (then: readonly string[]) => void;
    labels: Pick<BookAheadLabels, "ply" | "move">;
}

/** 開いた続きの全部。頭に手数を付け、押すと、その手まで進む。 */
export function BookWholeAhead({ whole, ply, line, onSelect, labels }: BookWholeAheadProps) {
    const { replies, names, lines, head, cell, per } = whole;
    return (
        <div
            data-book-whole=""
            className="grid items-stretch bg-wafuu-washi px-2 pb-2"
            style={{
                gridTemplateColumns: `${rem(head)} repeat(${per}, ${rem(cell)})`,
                gridAutoRows: rem(line),
            }}
        >
            {lines.flatMap((row) => {
                if ("text" in row) {
                    return [
                        <span
                            key={row.text}
                            className="col-span-full flex items-center truncate text-xs text-wafuu-sumi-light"
                        >
                            {row.text}
                        </span>,
                    ];
                }
                const { from, to, skip } = row;
                return [
                    <span
                        key={`${from} head`}
                        className="flex items-center text-xs whitespace-nowrap text-wafuu-sumi-light"
                    >
                        {labels.ply(ply + 1 + from)}
                    </span>,
                    ...names.slice(from, to).map((name, i) => {
                        const at = from + i;
                        return (
                            <button
                                key={at}
                                type="button"
                                data-book-reply=""
                                data-press="other"
                                aria-label={labels.move(ply + 1 + at, name)}
                                className={REPLY}
                                style={i === 0 ? { gridColumnStart: 2 + skip } : undefined}
                                onClick={() => onSelect(replies.slice(0, at + 1))}
                            >
                                {name}
                            </button>
                        );
                    }),
                ];
            })}
        </div>
    );
}

interface BookAheadToggleProps {
    /** 続きを開いている。 */
    open: boolean;
    label: string;
    width: number;
    onPress: () => void;
}

/** 行の右端の、下に続きの全部を開くボタン。行を押すと 1 手進むので、線で仕切り、載せた色も分ける。 */
export function BookAheadToggle({ open, label, width, onPress }: BookAheadToggleProps) {
    return (
        <button
            type="button"
            data-book-ahead=""
            aria-expanded={open}
            aria-label={label}
            style={{ width: rem(width) }}
            className="relative flex shrink-0 cursor-pointer items-center justify-center self-stretch before:absolute before:inset-y-2 before:start-0 before:w-px before:bg-border focus-visible:focus-ring-inset active:bg-wafuu-washi-warm [@media(hover:hover)]:hover:bg-wafuu-washi-warm"
            onClick={({ detail }) => {
                // 2 度続けて押したときに、開いてすぐ畳まない。
                if (detail <= 1) onPress();
            }}
        >
            <ChevronIcon expanded={open} className="opacity-70" />
        </button>
    );
}
