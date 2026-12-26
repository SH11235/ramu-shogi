import { t } from "@shogi/i18n";
import {
    BookLineCell,
    type BookLineMove,
    BookLineRow,
} from "@shogi/ui/components/book/BookLineRow";
import { formatBookMove, type MoveDisplayNotation } from "@shogi/ui/notation/moveDisplay";
import type { ReactNode } from "react";
import type { BookLayout } from "../layout";
import { BOOK_ROW_HEIGHT } from "../layout";
import { type BookView, previousMoveAt } from "../view";
import type { BookViewer, ViewerPosition } from "../viewer/context";
import { lineLabels } from "./labels";
import type { VirtualRow } from "./VirtualRows";

/** 比べる候補の無い、定跡の外で 1 行に並べる手の数。 */
const PLIES_PER_ROW = 4;
const DIVIDER_HEIGHT = 24;

interface LineRowsOptions {
    line: readonly ViewerPosition[];
    /** いま盤に出ている手数。 */
    ply: number;
    columns: BookLayout["columns"];
    notation: MoveDisplayNotation;
    /** 列の見出しが無いので、左端を `8手目` と書く。 */
    namesPly?: boolean;
    /** 出す手数の範囲。 */
    from: number;
    to: number;
    /** 似た局面から来た手順なら、探した元の手順。別の手の破線は付かない。 */
    view?: BookView;
    /** `usi` は手数 `ply` に指す手。 */
    onSelect: (ply: number, usi: string) => void;
    onMore: (ply: number) => void;
    keyPrefix?: string;
}

const Bordered = ({ children }: { children: ReactNode }) => (
    <div className="h-full border-b border-border">{children}</div>
);

/** `at` の局面の候補手。名前を付けるのは、升に出るものだけ。 */
function movesAt(
    { position, moves, known }: ViewerPosition,
    passed: string,
    { columns, notation }: Pick<LineRowsOptions, "columns" | "notation">,
): BookLineMove[] {
    const nameOf = (usi: string) => formatBookMove(position, usi, notation);
    const shown: BookLineMove[] = moves.map(({ usi, value, loss, origin }, i) => ({
        usi,
        loss,
        unscored: value === null,
        added: origin !== "book",
        name: i < columns || usi === passed ? nameOf(usi) : "",
    }));
    if (shown.some(({ usi }) => usi === passed)) return shown;
    return [...shown, { usi: passed, loss: null, unranked: known !== null, name: nameOf(passed) }];
}

/** 手順の欄の行。手数ごとに、指した手と別の手を並べる。 */
export function lineRows({
    line,
    ply: currentPly,
    columns,
    notation,
    namesPly,
    from,
    to,
    view,
    onSelect,
    onMore,
    keyPrefix = "",
}: LineRowsOptions): VirtualRow[] {
    const start = line[0].ply;
    const end = line[line.length - 1].ply;
    const labels = lineLabels();
    const row = (key: string, node: () => ReactNode): VirtualRow => ({
        key: `${keyPrefix}${key}`,
        height: BOOK_ROW_HEIGHT,
        node,
    });

    const single = (ply: number) => {
        const passed = line[ply - start].move ?? "";
        return row(`ply ${ply}`, () => (
            <Bordered>
                <BookLineRow
                    ply={ply}
                    columns={columns}
                    namesPly={namesPly}
                    moves={movesAt(line[ply - start - 1], passed, { columns, notation })}
                    passed={passed}
                    previous={(view && previousMoveAt(view, ply)) ?? undefined}
                    current={ply === currentPly}
                    onSelect={(usi) => onSelect(ply, usi)}
                    onMore={() => onMore(ply)}
                    labels={labels}
                />
            </Bordered>
        ));
    };
    // 列の少ない狭い欄では、手数と手が升に入る数まで減らす。
    const perRow = Math.min(columns, PLIES_PER_ROW);
    const packed = (plies: number[]) =>
        row(`ply ${plies[0]} ${plies.length}`, () => (
            <Bordered>
                <div
                    className="grid h-10 items-center text-wafuu-sumi"
                    style={{ gridTemplateColumns: `repeat(${perRow},minmax(0,1fr))` }}
                >
                    {plies.map((ply) => {
                        const usi = line[ply - start].move ?? "";
                        const name = formatBookMove(line[ply - start - 1].position, usi, notation);
                        return (
                            <BookLineCell
                                key={ply}
                                move={{ usi, loss: null, name }}
                                label={labels.move(ply, null, name)}
                                ply={ply}
                                passed
                                current={ply === currentPly}
                                previous={false}
                                addedLabel={labels.added}
                                onSelect={() => onSelect(ply, usi)}
                            />
                        );
                    })}
                </div>
            </Bordered>
        ));

    const isOutside = (ply: number) => {
        const { known, moves } = line[ply - start - 1];
        return known !== null && moves.length === 0;
    };
    const rows: VirtualRow[] = [];
    const last = Math.min(end, to);
    let ply = Math.max(start + 1, from);
    while (ply <= last) {
        if (!isOutside(ply)) {
            rows.push(single(ply));
            ply++;
            continue;
        }
        rows.push(dividerRow(`${keyPrefix}outside ${ply}`, t("bookPage.line.outside")));
        while (ply <= last && isOutside(ply)) {
            const plies: number[] = [];
            while (plies.length < perRow && ply <= last && isOutside(ply)) plies.push(ply++);
            rows.push(packed(plies));
        }
    }
    return rows;
}

const dividerRow = (key: string, text: string): VirtualRow => ({
    key,
    height: DIVIDER_HEIGHT,
    node: () => (
        <div className="flex h-full items-center border-b border-border px-2 text-xs text-wafuu-sumi-light">
            {text}
        </div>
    ),
});

interface OriginRowsOptions extends Pick<LineRowsOptions, "columns" | "notation" | "namesPly"> {
    /** 似た局面を探した元の局面までの手順。 */
    origin: readonly ViewerPosition[];
    actions: Pick<BookViewer["actions"], "backToOrigin" | "chooseInOrigin">;
}

/** 似た局面の手順の上に出す、探した元の手順。似た局面から来た手順でなければ空。 */
export function originRows({
    origin,
    columns,
    notation,
    namesPly,
    actions,
}: OriginRowsOptions): VirtualRow[] {
    if (origin.length === 0) return [];
    return [
        ...lineRows({
            line: origin,
            ply: -1,
            columns,
            notation,
            namesPly,
            from: origin[0].ply,
            to: Infinity,
            onSelect: (ply, usi) => actions.chooseInOrigin(usi, ply - 1),
            onMore: (ply) => actions.backToOrigin(ply - 1),
            keyPrefix: "origin ",
        }),
        dividerRow("similar", t("bookPage.line.similar")),
    ];
}

/** 途中に指せない手があったときの、最後の行。 */
export const brokenRow = (brokenAt: number) =>
    dividerRow("broken", t("bookPage.line.readUntil", { n: brokenAt - 1 }));

/** 手数 `ply` の行が始まる高さ。無ければ null。 */
export function topOfPly(rows: readonly VirtualRow[], ply: number): number | null {
    let top = 0;
    for (const { key, height } of rows) {
        const [kind, first, count = "1"] = key.split(" ");
        const from = Number(first);
        if (kind === "ply" && from <= ply && ply < from + Number(count)) return top;
        top += height;
    }
    return null;
}
