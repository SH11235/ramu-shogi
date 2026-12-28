import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { BOOK_COLUMNS_HEIGHT } from "@shogi/ui/components/book/BookCandidate";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { formatBookMove, withTurnMark } from "@shogi/ui/notation/moveDisplay";
import { type ReactNode, useState } from "react";
import { rem, unitPx } from "../layout";
import { MoreBelow } from "../moves/VirtualRows";
import { unlisted } from "../similar/outside";
import { kifuMoveAt } from "../view";
import { useBookViewer } from "../viewer/context";
import { moveNameAt, startName } from "../viewer/values";
import { ColumnHead } from "./ColumnHead";
import { PastRow, StartRow } from "./PastRow";
import { type PastMove, pastMoves } from "./past";
import type { TreeView } from "./useTreeView";

/** 見える所の上下に、余分に描く行の数。 */
const OVERSCAN = 4;
/** 端に残した指した手と、送って隠れた行の間に置く「…」の高さ。 */
const SKIPPED = 12;

interface PastColumnProps {
    /** 列の手の手数。手順の始まりの局面なら、その手数。 */
    ply: number;
    width: number;
    /** 列の見出しも含めた高さ。 */
    height: number;
    restOf: TreeView["restOf"];
}

/** ある手数で指せる手を全部並べた列。指した手を面で示し、縦に送っても端に残す。 */
export function PastColumn({ ply, width, height, restOf }: PastColumnProps) {
    const { line, view, layout, current, actions } = useBookViewer();
    // 右端の列の行と、横にそろえる。
    const row = layout.moveRow;
    const notation = useMoveDisplayNotation();
    const [top, setTop] = useState(0);
    const index = ply - line[0].ply;
    const isNow = ply === current.ply;
    const room = height - BOOK_COLUMNS_HEIGHT;
    if (index === 0) {
        return (
            <Column width={width} height={room} head={null}>
                <li style={{ height: rem(row) }}>
                    <StartRow current={isNow} onSelect={() => actions.goTo(ply)}>
                        {startName(view)}
                    </StartRow>
                </li>
            </Column>
        );
    }
    const from = line[index - 1];
    const { move: chosen } = line[index];
    const moves = chosen === null ? [] : pastMoves(from, chosen, kifuMoveAt(view, from.ply));
    const path = moves.findIndex(({ usi }) => usi === chosen);
    const first = Math.max(0, Math.floor(top / row) - OVERSCAN);
    const last = Math.min(moves.length - 1, Math.ceil((top + room) / row) + OVERSCAN);
    const drawn = moves.flatMap((_, i) => ((i >= first && i <= last) || i === path ? i : []));
    const total = moves.length * row;
    const ending = total > room ? Math.ceil((total - room) / row) * row + room - total : 0;
    const pathTop = path * row;
    const isAbove = pathTop < top - 1;
    const isBelow = pathTop + row > top + room + 1;

    const rowOf = (move: PastMove, i: number) => {
        const isChosen = i === path;
        const name = formatBookMove(from.position, move.usi, notation, from.move);
        return (
            <li
                key={move.usi}
                className={cn("snap-start", isChosen && "sticky top-0 bottom-0 z-2")}
                style={{ height: rem(row) }}
            >
                {isChosen && isBelow && <Skipped className="bottom-full border-t" />}
                <PastRow
                    move={move}
                    name={name}
                    title={t("bookPage.line.move", {
                        n: ply,
                        move: withTurnMark(from.position.turn, name),
                    })}
                    width={width}
                    chosen={isChosen}
                    current={isChosen && isNow}
                    unlisted={
                        isChosen
                            ? unlisted(line, index)
                            : move.book || from.known === null
                              ? null
                              : "outside"
                    }
                    onSelect={() => {
                        if (isChosen) return actions.goTo(ply);
                        actions.choose(move.usi, from.ply, [], restOf(line, from.ply, move.usi));
                    }}
                />
                {isChosen && isAbove && <Skipped className="top-full border-b" />}
            </li>
        );
    };
    /** 描かない行の分を空ける。 */
    const gap = (key: string, rows: number) =>
        rows > 0 && <li key={key} aria-hidden style={{ height: rem(rows * row) }} />;
    return (
        <Column
            width={width}
            height={room}
            // 上の端に残した手の分だけ、送って止まる所を下げる。
            skipped={isAbove ? row + SKIPPED : 0}
            hidden={isBelow ? 0 : total - top - room}
            head={
                <ColumnHead
                    parent={index > 1 ? moveNameAt(line, index - 1, notation, true) : null}
                    ply={ply}
                    room={width}
                />
            }
            onScroll={(scrolled) => setTop(Math.floor(scrolled / row) * row)}
        >
            {drawn.map((i, at) => [
                gap(`before ${i}`, i - (drawn[at - 1] ?? -1) - 1),
                rowOf(moves[i], i),
            ])}
            {gap("after", moves.length - 1 - (drawn.at(-1) ?? -1))}
            {/* 下端まで送っても、上端の行を途中から見せない。 */}
            <li aria-hidden style={{ height: rem(ending) }} />
        </Column>
    );
}

/** 端に残した行と、送って隠れた行の間。順位が飛んでいることを示す。 */
const Skipped = ({ className }: { className: string }) => (
    <span
        aria-hidden="true"
        className={cn(
            "pointer-events-none absolute inset-x-0 border-border bg-background text-center text-xs leading-2 text-wafuu-sumi-light",
            className,
        )}
        style={{ height: rem(SKIPPED) }}
    >
        …
    </span>
);

interface ColumnProps {
    width: number;
    height: number;
    head: ReactNode;
    /** 上の端に残した行の高さ。 */
    skipped?: number;
    /** 下に隠れている高さ。 */
    hidden?: number;
    /** 縦に送った長さを知らせる。 */
    onScroll?: (top: number) => void;
    children: ReactNode;
}

function Column({ width, height, head, skipped, hidden = 0, onScroll, children }: ColumnProps) {
    return (
        <div className="shrink-0" style={{ width: rem(width) }}>
            <div className="h-7">{head}</div>
            <div className="relative">
                <ul
                    className="snap-y snap-mandatory overflow-x-hidden overflow-y-auto overscroll-y-contain [scrollbar-width:none]"
                    style={{ height: rem(height), scrollPaddingTop: rem(skipped ?? 0) }}
                    onScroll={({ currentTarget }) => onScroll?.(currentTarget.scrollTop / unitPx())}
                >
                    {children}
                </ul>
                {hidden > SKIPPED && <MoreBelow />}
            </div>
        </div>
    );
}
