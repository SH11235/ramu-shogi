import { t } from "@shogi/i18n";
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
import { rem } from "../layout";
import { unlisted } from "../similar/outside";
import type { ViewerPosition } from "../viewer/context";
import { moveKey } from "../viewer/values";
import { lineLabels } from "./labels";
import type { VirtualRow } from "./VirtualRows";

const CONTINUED_GAP = 12;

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
    /** 評価値がいま替わった手 (`moveKey`)。 */
    changed: ReadonlySet<string>;
    onSelect: (ply: number) => void;
    /** 手数 `ply` で指せる手の一覧を、`button` のそばに開く。省くと、開くボタンを出さない。 */
    onMore?: (ply: number, button: HTMLElement) => void;
    /** 一覧を開いている手数。 */
    opened?: number | null;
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
    changed,
    onSelect,
    onMore,
    opened = null,
    keyPrefix = "",
}: LineRowsOptions): VirtualRow[] {
    const labels = lineLabels();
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
            const { sfen, position, moves, move: before } = line[i - 1];
            const name = formatBookMove(position, move, notation, before);
            const found = moves.find(({ usi }) => usi === move);
            const outside = unlisted(line, i);
            /** 候補手に無い手でも、着いた局面が定跡にあれば、その局面の値を書く。 */
            const landed = outside === "returns" ? line[i].moves[0].value : undefined;
            return (
                <BookLineRow
                    {...shared}
                    ply={ply}
                    name={withTurnMark(position.turn, name)}
                    value={found ? found.value : landed}
                    note={outside === "outside" ? t("bookPage.line.outside") : undefined}
                    repeats={unlisted(line, i - 1) === "outside"}
                    changed={changed.has(moveKey(sfen, move))}
                    added={found?.origin === "added"}
                    extended={!passed}
                    more={moves.length - (found ? 1 : 0)}
                    opensMore={ply === opened}
                    onMore={onMore && ((button) => onMore(ply, button))}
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

/** 棋譜を途中で止めた手。 */
export const stopRow = (
    stop: { ply: number; name: string; note: string },
    height: number,
): VirtualRow => ({
    key: "stop",
    height,
    node: () => <BookLineStop {...stop} />,
});

/** 棋譜か、通った手の後に続く定跡の手。まだ指していないと分かるように、間を空けて、別の地の色にまとめる。 */
export function continuedRows(rows: readonly VirtualRow[], height: number): VirtualRow[] {
    const heading: VirtualRow = {
        key: "continued",
        height: height + CONTINUED_GAP,
        node: () => (
            <div className="h-full" style={{ paddingTop: rem(CONTINUED_GAP) }}>
                <div className="h-full bg-wafuu-washi">
                    <BookLineHeading>{t("bookPage.line.continued")}</BookLineHeading>
                </div>
            </div>
        ),
    };
    return [
        heading,
        ...rows.map((row) => ({
            ...row,
            node: () => <div className="h-full bg-wafuu-washi">{row.node()}</div>,
        })),
    ];
}
