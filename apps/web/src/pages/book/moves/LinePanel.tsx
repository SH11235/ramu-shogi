import { t } from "@shogi/i18n";
import { bookLineColumns } from "@shogi/ui/components/book/BookLineRow";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { BOOK_HEADER_HEIGHT, BOOK_ROW_HEIGHT, BOOK_STACK_GAP } from "../layout";
import { useBookViewer } from "../viewer/context";
import { lineLabels } from "./labels";
import { brokenRow, lineRows, originRows, topOfPly } from "./lineRows";
import { rowsHeight, rowTopAt, VirtualRows } from "./VirtualRows";

/** いまの手の行の上に、少なくとも何行見せるか。 */
const ROWS_ABOVE = 4;

interface LinePanelProps {
    /** 手数 `ply` の、ほかの候補を全部見る。 */
    onMore: (ply: number) => void;
}

/** 手順の欄。幅 768px 以上の画面で使う。 */
export function LinePanel({ onMore }: LinePanelProps) {
    const { layout, line, origin, brokenAt, view, actions } = useBookViewer();
    const { columns } = layout;
    const notation = useMoveDisplayNotation();
    const labels = lineLabels();
    const rows = lineRows({
        line,
        ply: view.ply,
        columns,
        notation,
        from: line[0].ply,
        to: Infinity,
        view,
        onMore,
        onSelect: (ply, usi) => actions.choose(usi, ply - 1),
    });
    const before = originRows({ origin, columns, notation, actions });
    const all = [...before, ...rows, ...(brokenAt === null ? [] : [brokenRow(brokenAt)])];
    const current = topOfPly(all, view.ply) ?? rowsHeight(before);
    const top = rowTopAt(all, current - ROWS_ABOVE * BOOK_ROW_HEIGHT);
    const height =
        (layout.kind === "middle"
            ? layout.panelHeight - layout.movesHeight - BOOK_STACK_GAP
            : layout.panelHeight) - BOOK_HEADER_HEIGHT;
    return (
        <section className="flex h-full min-w-0 flex-col">
            <div
                className="grid h-9 shrink-0 items-center border-b border-border text-center text-xs text-wafuu-sumi-light"
                style={{ gridTemplateColumns: bookLineColumns(columns) }}
            >
                <h2 className="sr-only">{t("bookPage.line.title")}</h2>
                <span className="col-start-1">{t("bookPage.line.plies")}</span>
                {Array.from({ length: columns }, (_, i) => labels.rank(i + 1)).map((label, i) => (
                    <span key={label} style={{ gridColumnStart: i + 2 }}>
                        {label}
                    </span>
                ))}
                <span className="col-end-[-1]">{t("bookPage.line.more")}</span>
            </div>
            <VirtualRows
                rows={all}
                height={height}
                top={top}
                anchor={String(view.ply)}
                yields
                contain={layout.pageHeight === layout.h}
            />
        </section>
    );
}
