import {
    BookLineFold,
    BookLineHeading,
    BookLineRow,
    BookLineStop,
} from "@shogi/ui/components/book/BookLineRow";
import {
    formatBookMove,
    type MoveDisplayNotation,
    withTurnMark,
} from "@shogi/ui/notation/moveDisplay";
import { outsideMark } from "../similar/outside";
import type { ViewerPosition } from "../viewer/context";
import { lineLabels } from "./labels";
import type { VirtualRow } from "./VirtualRows";

interface LineRowsOptions {
    line: readonly ViewerPosition[];
    /** いま盤に出ている手数。この手順の外にいるなら null。 */
    ply: number | null;
    /** 手順の始まりは、どんな局面か。 */
    start: string;
    /** 手順をたどって来たのでない局面から始まる。始まりの行に手数を書かない。 */
    loose?: boolean;
    notation: MoveDisplayNotation;
    height: number;
    onSelect: (ply: number) => void;
    /** 手数 `ply` の、ほかの候補を全部見る。 */
    onMore: (ply: number) => void;
    keyPrefix?: string;
}

/** 棋譜の行。先頭は手順の始まりの局面で、`line` の添字と行の番号がそろう。 */
export function lineRows({
    line,
    ply: currentPly,
    start,
    loose = false,
    notation,
    height,
    onSelect,
    onMore,
    keyPrefix = "",
}: LineRowsOptions): VirtualRow[] {
    const labels = lineLabels();
    /** 手順の `i` 番目の手。候補手に無ければ undefined。 */
    const moveAt = (i: number) =>
        i > 0 ? line[i - 1].moves.find(({ usi }) => usi === line[i].move) : undefined;
    return line.map(({ ply, move, passed }, i) => ({
        key: `${keyPrefix}${ply}`,
        height,
        node() {
            const shared = {
                current: ply === currentPly,
                onSelect: () => onSelect(ply),
                labels,
            };
            if (i === 0 || move === null) {
                return <BookLineRow {...shared} ply={loose ? undefined : ply} name={start} />;
            }
            const { position, moves, move: before } = line[i - 1];
            const name = formatBookMove(position, move, notation, before);
            const found = moveAt(i);
            const mark = outsideMark(line, i);
            return (
                <BookLineRow
                    {...shared}
                    ply={ply}
                    name={withTurnMark(position.turn, name)}
                    value={found?.value}
                    note={mark ? labels[mark] : undefined}
                    added={found?.origin === "added"}
                    extended={!passed}
                    steady={found !== undefined && found.value === moveAt(i - 1)?.value}
                    more={moves.length - (found ? 1 : 0)}
                    onMore={() => onMore(ply)}
                />
            );
        },
    }));
}

/** 手順が何かに替わる所の見出し。 */
export const headingRow = (key: string, text: string, height: number): VirtualRow => ({
    key,
    height,
    node: () => <BookLineHeading>{text}</BookLineHeading>,
});

/** 畳んである手順の見出し。 */
export const foldRow = (
    key: string,
    { text, ...fold }: { text: string; open: boolean; onPress: () => void },
    height: number,
): VirtualRow => ({ key, height, node: () => <BookLineFold {...fold}>{text}</BookLineFold> });

/** 棋譜に書いてあったが、盤には進められない手。 */
export const stopRow = (
    stop: { ply: number; name: string; note: string },
    height: number,
): VirtualRow => ({ key: "stop", height, node: () => <BookLineStop {...stop} /> });
