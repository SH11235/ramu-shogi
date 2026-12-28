import type { PositionState } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import type { ReactNode } from "react";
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
    /** その手の後に続く手の数。 */
    count: number;
    end: "stop" | "limit" | "repetition";
    /** 続く手の、初めの何手か。 */
    replies: readonly string[];
    /** 上に並ぶ手の先と、同じ局面になる所。`count` は、そこまでに続く手の数。 */
    merge?: { usi: string; ply: number; count: number };
}

export interface BookAheadLabels {
    /** 続きの終わる手数。`31手目まで`。 */
    until: (ply: number) => string;
    /** 先が無い。 */
    none: string;
    /** 数えるのをやめた手数。その先にもまだ続く。 */
    beyond: (ply: number) => string;
    repetition: string;
    /** 上に並ぶ手 `move` と合流する手数。2 行に分けて書ける所で改行する。 */
    merge: (ply: number, move: string) => string;
    /** 続きを開く・畳むボタン。 */
    open: (move: string, until: string) => string;
    ply: (ply: number) => string;
    move: (ply: number, move: string) => string;
}

/** 候補の行に出す、続きの手の数。合流した先は、上の手の続きと同じになる。 */
export const aheadCount = ({ merge, count }: BookAhead) => merge?.count ?? count;

/** その手の先に、定跡がどこまであるか。`ply` はその手の手数、`nameOf` は同じ局面のほかの手の名前。 */
export function aheadText(
    { merge, end, count }: BookAhead,
    ply: number,
    nameOf: (usi: string) => string,
    labels: BookAheadLabels,
): string {
    if (merge) return labels.merge(merge.ply, nameOf(merge.usi));
    if (end === "repetition") return labels.repetition;
    if (count === 0) return labels.none;
    return end === "limit" ? labels.beyond(ply + count) : labels.until(ply + count);
}

export const oneLine = (text: string) => text.replace("\n", " ");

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
const widest = (texts: readonly string[]) => Math.max(0, ...texts.map(widthOf));
/** 行の中の続きの手の、左右の余白を合わせた幅。 */
const REPLY_PAD = 6;
export const DOTS = 14;
/** 開く印と、その左の間。 */
export const CHEVRON = 18;
/** 終わりの言葉の左に、続きの手を少なくともこの数だけ並べられるなら、言葉を 1 行で書く。 */
const FEW = 3;
/** 開いた続きの、字の左右の余白。 */
const CELL_PAD = 6;

/** 行の右側に出すもの。 */
interface AheadPlace {
    /** 続きの手を並べる数。 */
    shown: number;
    /** 続きの手がまだ先にある印。 */
    dots: boolean;
    /** 終わりの言葉。入らなければ空。 */
    lines: readonly string[];
}

/** `room` に、字を切らずに入るだけの続きの手と、終わりの言葉を選ぶ。 */
export function placeAhead(
    names: readonly string[],
    count: number,
    until: string,
    room: number,
): AheadPlace {
    const left = room - (count > 0 ? CHEVRON : 0);
    const place = (lines: readonly string[]): AheadPlace => {
        const wide = widest(lines);
        if (wide > left) return { shown: 0, dots: false, lines: [] };
        let shown = 0;
        let used = wide;
        for (const name of names.slice(0, count)) {
            used += widthOf(name) + REPLY_PAD;
            if (used + (shown + 1 < count ? DOTS : 0) > left) break;
            shown += 1;
        }
        return { shown, dots: shown > 0 && shown < count, lines };
    };
    const one = place([oneLine(until)]);
    const two = place(until.split("\n"));
    return one.lines.length > 0 && one.shown >= Math.min(FEW, two.shown) ? one : two;
}

/** 狭い行の右側。上の段に続きの頭、下の段に終わりの言葉を書く。 */
export function stackAhead(
    names: readonly string[],
    count: number,
    until: string,
    room: number,
): readonly string[] {
    const left = room - (count > 0 ? CHEVRON : 0);
    const fits = (text: string) => widthOf(text) <= left;
    if (!fits(oneLine(until))) {
        const lines = until.split("\n");
        return lines.every(fits) ? lines : [];
    }
    const heads = names.slice(0, count).map((_, i) => names.slice(0, i + 1).join(" "));
    return [heads.filter(fits).at(-1), oneLine(until)].filter((line) => line !== undefined);
}

export interface BookWhole {
    /** 続きの全部。`names` は手の名前。 */
    replies: readonly string[];
    names: readonly string[];
    /** 頭の手数、1 手、1 行の幅と、1 行に並べる数。 */
    head: number;
    cell: number;
    per: number;
    height: number;
}

const WHOLE_PAD = 8;

/** 開いた続きの並べ方。1 行の手を偶数にそろえ、どの行も同じ側の手で始める。 */
export function placeWhole(
    replies: readonly string[],
    names: readonly string[],
    { ply, width, line }: { ply: number; width: number; line: number },
    labels: Pick<BookAheadLabels, "ply">,
): BookWhole {
    const head = widthOf(labels.ply(ply + names.length)) + CELL_PAD;
    const cell = Math.max(line, widest(names) + CELL_PAD);
    const fits = Math.floor((width - 2 * WHOLE_PAD - head) / cell);
    const per = Math.max(1, fits - (fits > 1 ? fits % 2 : 0));
    const height = Math.ceil(names.length / per) * line + WHOLE_PAD;
    return { replies, names, head, cell, per, height };
}

export const rem = (length: number) => `${length / 16}rem`;

/** 押すとそこまでの全部の手が進むので、手前の手もまとめて色を付ける。 */
const REPLY =
    "shrink-0 cursor-pointer text-center text-xs text-wafuu-sumi focus-visible:focus-ring-inset active:bg-wafuu-washi-warm has-[~[data-book-reply]:active]:bg-wafuu-washi-warm [@media(hover:hover)]:hover:bg-wafuu-washi-warm [@media(hover:hover)]:has-[~[data-book-reply]:hover]:bg-wafuu-washi-warm";

interface BookReplyProps {
    /** その手の手数。 */
    ply: number;
    name: string;
    width: number;
    inRow?: boolean;
    /** 押すと開く続きに同じ手があるので、行の中の手には Tab で止まらない。 */
    repeats?: boolean;
    onSelect: () => void;
    label: BookAheadLabels["move"];
}

export function BookReply(props: BookReplyProps) {
    const { ply, name, width, inRow, repeats, onSelect, label } = props;
    return (
        <button
            type="button"
            data-book-reply=""
            data-press="other"
            aria-label={label(ply, name)}
            tabIndex={repeats ? -1 : undefined}
            className={cn(REPLY, inRow && "relative self-stretch")}
            style={{ width: rem(width) }}
            onClick={onSelect}
        >
            {name}
        </button>
    );
}

export const replyWidth = (name: string) => widthOf(name) + REPLY_PAD;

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
    const { replies, names, head, cell, per } = whole;
    return (
        <div
            className="grid items-stretch px-2 pb-2"
            style={{
                gridTemplateColumns: `${rem(head)} repeat(${per}, ${rem(cell)})`,
                gridAutoRows: rem(line),
            }}
        >
            {names.flatMap((name, i) => {
                const at = ply + 1 + i;
                const reply = (
                    <BookReply
                        key={at}
                        ply={at}
                        name={name}
                        width={cell}
                        onSelect={() => onSelect(replies.slice(0, i + 1))}
                        label={labels.move}
                    />
                );
                if (i % per !== 0) return [reply];
                return [
                    <span
                        key={`${at} head`}
                        className="flex items-center text-xs whitespace-nowrap text-wafuu-sumi-light"
                    >
                        {labels.ply(at)}
                    </span>,
                    reply,
                ];
            })}
        </div>
    );
}

interface BookAheadButtonProps {
    /** 続きを開いている。 */
    open: boolean;
    label: string;
    onPress: () => void;
    children: ReactNode;
}

/** 行の「…」から終わりの言葉までを 1 つにしたボタン。押すと、行の下に続きの全部を開く。 */
export function BookAheadButton({ open, label, onPress, children }: BookAheadButtonProps) {
    return (
        <button
            type="button"
            data-book-ahead=""
            aria-expanded={open}
            aria-label={label}
            className="relative flex min-w-0 flex-1 cursor-pointer items-center justify-end self-stretch whitespace-nowrap focus-visible:focus-ring-inset active:bg-wafuu-washi-warm [@media(hover:hover)]:hover:bg-wafuu-washi-warm"
            onClick={({ detail }) => {
                // 2 度続けて押したときに、開いてすぐ畳まない。
                if (detail <= 1) onPress();
            }}
        >
            {children}
            <ChevronIcon expanded={open} className="ms-0.5" />
        </button>
    );
}
