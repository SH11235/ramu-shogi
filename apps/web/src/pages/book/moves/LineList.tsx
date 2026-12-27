import { t } from "@shogi/i18n";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { recordEnd } from "../give/receive";
import { cutMoveName } from "../give/useConclusion";
import { useBookViewer } from "../viewer/context";
import { startName } from "../viewer/values";
import { lineRows, noteRow } from "./lineRows";
import { rowsHeight, type VirtualRow, VirtualRows } from "./VirtualRows";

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
    const end = recordEnd(view);
    const moves = lineRows({
        ...shared,
        line,
        ply: view.ply,
        start: startName(view.from),
        onSelect: actions.goTo,
        onMore(ply) {
            onOpen(beforeOf(line, ply));
            actions.goTo(ply - 1);
        },
        recordEnd: end,
    });
    const passed = end === null ? moves.length : end - line[0].ply + 1;
    const notes: VirtualRow[] = [];
    if (end !== null && view.opened.cut) {
        const n = end + 1;
        const move = cutMoveName({ view, line }, notation);
        const text = move
            ? t("bookPage.line.illegal", { n, move })
            : t("bookPage.line.unreadable", { n });
        notes.push(noteRow("cut", text, row));
    }
    if (passed < moves.length) {
        notes.push(noteRow("continued", t("bookPage.line.continued"), row));
    }
    if (brokenAt !== null) {
        const text = t("bookPage.line.readUntil", { n: brokenAt - 1 });
        notes.push(noteRow("broken", text, row));
    }
    const rows = [...before, ...moves.slice(0, passed), ...notes, ...moves.slice(passed)];
    const room = height - 2 * PADDING;
    const index = view.ply - line[0].ply;
    const current = (before.length + index + (index < passed ? 0 : notes.length)) * row;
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
