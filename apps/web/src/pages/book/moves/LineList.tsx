import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { useBookViewer } from "../viewer/context";
import { startName } from "../viewer/values";
import { brokenRow, lineRows } from "./lineRows";
import { rowsHeight, VirtualRows } from "./VirtualRows";

/** 上下の余白。 */
const PADDING = 4;

interface LineListProps {
    /** 使える高さ。行が少なければ、これより低くなる。 */
    height: number;
    /** `sfen` の局面の候補を全部見せる。 */
    onOpen: (sfen: string) => void;
}

/** 棋譜。似た局面から来た手順なら、探した元の手順を上に続ける。 */
export function LineList({ height, onOpen }: LineListProps) {
    const { layout, line, origin, brokenAt, view, actions } = useBookViewer();
    const notation = useMoveDisplayNotation();
    const row = layout.lineRow;
    const shared = { notation, height: row };
    /** `ply` の手を選ぶ前の局面。 */
    const beforeOf = (of: typeof line, ply: number) => of[ply - 1 - of[0].ply].sfen;
    const before = view.similar
        ? lineRows({
              ...shared,
              line: origin,
              ply: null,
              start: startName(view.similar.from),
              onSelect: (ply) => actions.backToOrigin(ply),
              onMore(ply) {
                  onOpen(beforeOf(origin, ply));
                  actions.backToOrigin(ply - 1);
              },
              keyPrefix: "origin ",
          })
        : [];
    const rows = [
        ...before,
        ...lineRows({
            ...shared,
            line,
            ply: view.ply,
            start: startName(view.from),
            onSelect: actions.goTo,
            onMore(ply) {
                onOpen(beforeOf(line, ply));
                actions.goTo(ply - 1);
            },
        }),
        ...(brokenAt === null ? [] : [brokenRow(brokenAt, row)]),
    ];
    const room = height - 2 * PADDING;
    const current = (before.length + view.ply - line[0].ply) * row;
    const above = Math.floor((room / row - 1) / 2) * row;
    return (
        <div className="px-1.5 py-1">
            <VirtualRows
                rows={rows}
                height={Math.min(room, rowsHeight(rows))}
                top={Math.max(0, current - above)}
                anchor={String(view.ply)}
                keeps={{ top: current, height: row }}
                contain={layout.pageHeight === layout.h}
            />
        </div>
    );
}
