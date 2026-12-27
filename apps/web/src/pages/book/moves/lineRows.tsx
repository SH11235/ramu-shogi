import { BookLineRow } from "@shogi/ui/components/book/BookLineRow";
import {
    formatBookMove,
    type MoveDisplayNotation,
    withTurnMark,
} from "@shogi/ui/notation/moveDisplay";
import type { ViewerPosition } from "../viewer/context";
import { lineLabels } from "./labels";
import type { VirtualRow } from "./VirtualRows";

interface LineRowsOptions {
    line: readonly ViewerPosition[];
    /** いま盤に出ている手数。この手順の外にいるなら null。 */
    ply: number | null;
    /** 手順の始まりは、どんな局面か。 */
    start: string;
    notation: MoveDisplayNotation;
    height: number;
    onSelect: (ply: number) => void;
    /** 手数 `ply` の、ほかの候補を全部見る。 */
    onMore: (ply: number) => void;
    /** 渡された棋譜の終わりの手数。そこより先は、進んでも棋譜の手にはならない。 */
    recordEnd?: number | null;
    keyPrefix?: string;
}

/** 棋譜の行。先頭は手順の始まりの局面で、`line` の添字と行の番号がそろう。 */
export function lineRows({
    line,
    ply: currentPly,
    start,
    notation,
    height,
    onSelect,
    onMore,
    recordEnd = null,
    keyPrefix = "",
}: LineRowsOptions): VirtualRow[] {
    const labels = lineLabels();
    return line.map(({ ply, move, passed }, i) => ({
        key: `${keyPrefix}${ply}`,
        height,
        node() {
            const shared = {
                ply,
                current: ply === currentPly,
                onSelect: () => onSelect(ply),
                labels,
            };
            if (i === 0 || move === null) return <BookLineRow {...shared} name={start} />;
            const { position, moves } = line[i - 1];
            const rank = moves.findIndex(({ usi }) => usi === move);
            const found = moves.at(rank === -1 ? moves.length : rank);
            return (
                <BookLineRow
                    {...shared}
                    name={withTurnMark(position.turn, formatBookMove(position, move, notation))}
                    rank={found && found.value !== null && rank > 0 ? rank + 1 : undefined}
                    value={found?.value}
                    outside={!found && moves.length > 0}
                    added={found !== undefined && found.origin !== "book"}
                    extended={recordEnd === null ? !passed : ply > recordEnd}
                    more={moves.length - (found ? 1 : 0)}
                    onMore={() => onMore(ply)}
                />
            );
        },
    }));
}

/** 手の行の間に入る、1 行の言葉。 */
export const noteRow = (key: string, text: string, height: number): VirtualRow => ({
    key,
    height,
    node: () => (
        <p className="flex h-full items-center border-b border-border px-3 text-xs text-wafuu-sumi">
            {text}
        </p>
    ),
});
