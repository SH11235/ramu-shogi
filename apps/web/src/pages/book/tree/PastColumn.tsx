import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { BOOK_COLUMNS_HEIGHT, BookMoreRow } from "@shogi/ui/components/book/BookCandidate";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { formatBookMove, withTurnMark } from "@shogi/ui/notation/moveDisplay";
import { type ReactNode, useState } from "react";
import { fittingMoves, moreHeight, RANKED_COLUMN, rem, unitPx } from "../layout";
import { shortlist } from "../moves/shortlist";
import { TurnMark } from "../moves/TurnMark";
import { useAhead } from "../moves/useAhead";
import { useLandings } from "../moves/useLandings";
import { MoreBelow } from "../moves/VirtualRows";
import { kifuMoveAt } from "../view";
import { useBookViewer } from "../viewer/context";
import { startName } from "../viewer/values";
import { PastRow, StartRow } from "./PastRow";
import { type PastMove, pastMoves } from "./past";
import type { TreeView } from "./useTreeView";

/** 見える所の上下に、余分に描く行の数。 */
const OVERSCAN = 4;

interface ColumnSize {
    width: number;
    /** 列の見出しも含めた高さ。 */
    height: number;
}

interface PastColumnProps extends ColumnSize {
    /** 手順の何番目の局面へ進んだ手の列か。 */
    index: number;
    restOf: TreeView["restOf"];
}

/** ある手数で指せる手を並べた列。次の手の表と同じ手を初めに出し、残りは「ほか n」で開く。 */
export function PastColumn({ index, width, height, restOf }: PastColumnProps) {
    const { line, view, layout, current, actions } = useBookViewer();
    // 右端の列の行と、横にそろえる。
    const row = layout.moveRow;
    const notation = useMoveDisplayNotation();
    const [top, setTop] = useState(0);
    const [full, setFull] = useState(false);
    const from = line[index - 1];
    const { ply, move } = line[index];
    const chosen = move ?? "";
    const isNow = ply === current.ply;
    const played = kifuMoveAt(view, from.ply);
    const isListed = (usi: string) => from.moves.some((listed) => listed.usi === usi);
    const landings = useLandings(
        from,
        [chosen, played ?? ""].filter((usi) => usi !== "" && !isListed(usi)),
    );
    const all = pastMoves(from, chosen, played, landings.returning ?? []);
    const outside = all.filter(({ book }) => book === null).length;

    const room = height - BOOK_COLUMNS_HEIGHT;
    const brief = shortlist(from.moves, fittingMoves(layout, room - outside * row), [
        chosen,
        played,
    ]);
    const hidden = from.moves.length - brief.length;
    const opens = full && hidden > 0;
    const moves = opens ? all : all.filter(({ book }) => book === null || brief.includes(book));
    const path = moves.findIndex(({ usi }) => usi === chosen);
    const first = Math.max(0, Math.floor(top / row) - OVERSCAN);
    const last = Math.min(moves.length - 1, Math.ceil((top + room) / row) + OVERSCAN);
    const drawn = moves.flatMap((_, i) => ((i >= first && i <= last) || i === path ? i : []));
    const more = hidden > 0 ? moreHeight(row, room - (moves.length + 1) * row) : 0;
    const total = moves.length * row + more;
    const ending = total > room ? Math.ceil((total - room) / row) * row + room - total : 0;
    const pathTop = path * row;
    const isAbove = pathTop < top - 1;
    const isBelow = pathTop + row > top + room + 1;
    const ahead = useAhead(
        from,
        drawn.map((i) => moves[i].usi).filter((usi) => usi !== chosen && isListed(usi)),
        true,
    );

    const rowOf = (move: PastMove, i: number) => {
        const isChosen = i === path;
        const name = formatBookMove(from.position, move.usi, notation, from.move);
        const known = isChosen ? undefined : ahead(move.usi);
        return (
            <li
                key={move.usi}
                className={cn(
                    "snap-start",
                    isChosen && "sticky top-0 bottom-0 z-2",
                    // 端に残した行の先は、順位が飛んでいる。
                    isChosen && isAbove && "border-b border-border",
                    isChosen && isBelow && "border-t border-border",
                )}
                style={{ height: rem(row) }}
            >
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
                    landed={landings.of(move.usi)}
                    outside={
                        move.book === null &&
                        from.known !== null &&
                        !(isChosen && line[index].moves.length > 0)
                    }
                    end={known?.replies.length === 0 ? known.end : null}
                    onSelect={() => {
                        if (isChosen) return actions.goTo(ply);
                        actions.choose(move.usi, from.ply, [], restOf(line, from.ply, move.usi));
                    }}
                />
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
            covered={isAbove ? row : 0}
            hidden={isBelow ? 0 : total - top - room}
            head={
                <>
                    <span className="font-semibold text-wafuu-sumi">
                        {t("bookPage.viewer.ply", { n: ply })}
                    </span>{" "}
                    <TurnMark turn={from.position.turn} />
                </>
            }
            onScroll={(scrolled) => setTop(Math.floor(scrolled / row) * row)}
        >
            {drawn.map((i, at) => [
                gap(`before ${i}`, i - (drawn[at - 1] ?? -1) - 1),
                rowOf(moves[i], i),
            ])}
            {gap("after", moves.length - 1 - (drawn.at(-1) ?? -1))}
            {hidden > 0 && (
                <li style={{ height: rem(more) }}>
                    <BookMoreRow
                        label={
                            opens
                                ? t("bookPage.moves.fold")
                                : t("bookPage.line.moreCount", { n: hidden })
                        }
                        name={
                            opens
                                ? t("bookPage.moves.fold")
                                : t("bookPage.line.moreAt", { n: ply, more: hidden })
                        }
                        open={opens}
                        onPress={() => setFull(!full)}
                    />
                </li>
            )}
            {/* 下端まで送っても、上端の行を途中から見せない。 */}
            <li aria-hidden style={{ height: rem(ending) }} />
        </Column>
    );
}

/** 手順の始まりの局面の列。 */
export function StartColumn({ width, height }: ColumnSize) {
    const { line, view, layout, current, actions } = useBookViewer();
    const [{ ply }] = line;
    return (
        <Column width={width} height={height - BOOK_COLUMNS_HEIGHT}>
            <li style={{ height: rem(layout.moveRow) }}>
                <StartRow current={ply === current.ply} onSelect={() => actions.goTo(ply)}>
                    {startName(view)}
                </StartRow>
            </li>
        </Column>
    );
}

interface ColumnProps extends ColumnSize {
    head?: ReactNode;
    /** 上の端に残した行の高さ。 */
    covered?: number;
    /** 下に隠れている高さ。 */
    hidden?: number;
    /** 縦に送った長さを知らせる。 */
    onScroll?: (top: number) => void;
    children: ReactNode;
}

function Column({ width, height, head, covered = 0, hidden = 0, onScroll, children }: ColumnProps) {
    return (
        <div className="h-full shrink-0 border-e border-border" style={{ width: rem(width) }}>
            <p
                className={cn(
                    "h-7 border-b border-border text-xs leading-7 whitespace-nowrap",
                    width < RANKED_COLUMN ? "ps-1" : "ps-2",
                )}
            >
                {head}
            </p>
            <div className="relative">
                <ul
                    className="snap-y snap-mandatory overflow-x-hidden overflow-y-auto overscroll-y-contain [scrollbar-width:none]"
                    style={{ height: rem(height), scrollPaddingTop: rem(covered) }}
                    onScroll={({ currentTarget }) => onScroll?.(currentTarget.scrollTop / unitPx())}
                >
                    {children}
                </ul>
                {hidden > 1 && <MoreBelow />}
            </div>
        </div>
    );
}
