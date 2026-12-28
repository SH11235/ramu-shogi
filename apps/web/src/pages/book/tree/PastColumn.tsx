import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { BOOK_COLUMNS_HEIGHT } from "@shogi/ui/components/book/BookCandidate";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { formatBookMove, withTurnMark } from "@shogi/ui/notation/moveDisplay";
import { type ReactNode, useState } from "react";
import { rem, unitPx } from "../layout";
import { kifuMoveAt } from "../view";
import { useBookViewer } from "../viewer/context";
import { moveNameAt, startName } from "../viewer/values";
import { ColumnHead } from "./ColumnHead";
import { PastRow, POKE, StartRow } from "./PastRow";
import { type PastMove, pastMoves } from "./past";
import type { TreeView } from "./useTreeView";

/** 見える所の上下に、余分に描く行の数。 */
const OVERSCAN = 4;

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
            <Column width={width} head={null}>
                <li style={{ width: rem(width - POKE), height: rem(row) }}>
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
    const pathTop = path * row;
    const isAbove = pathTop < top - 1;
    const isBelow = pathTop + row > top + room + 1;

    const rowOf = (move: PastMove, i: number) => {
        const isChosen = i === path;
        const name = formatBookMove(from.position, move.usi, notation, from.move);
        return (
            <li
                key={move.usi}
                className={cn("shrink-0", isChosen ? "sticky top-0 bottom-0 z-2" : "relative")}
                style={{ width: rem(width - POKE), height: rem(row) }}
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
                    unknown={from.known === null}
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
        </Column>
    );
}

/** 端に残した行と、送って隠れた行の間。順位が飛んでいることを示す。 */
const Skipped = ({ className }: { className: string }) => (
    <span
        aria-hidden="true"
        className={cn(
            "pointer-events-none absolute inset-x-0 h-3 border-border bg-background text-center text-xs leading-2 text-wafuu-sumi-light",
            className,
        )}
    >
        …
    </span>
);

interface ColumnProps {
    width: number;
    head: ReactNode;
    /** 縦に送った長さを知らせる。 */
    onScroll?: (top: number) => void;
    children: ReactNode;
}

function Column({ width, head, onScroll, children }: ColumnProps) {
    return (
        <div className="flex h-full flex-col" style={{ width: rem(width) }}>
            <div className="h-7 shrink-0">{head}</div>
            <ul
                className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-y-contain [scrollbar-width:none]"
                onScroll={({ currentTarget }) => onScroll?.(currentTarget.scrollTop / unitPx())}
            >
                {children}
            </ul>
        </div>
    );
}
