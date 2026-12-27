import { t } from "@shogi/i18n";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { useState } from "react";
import { recordEnd } from "../give/receive";
import { cutMoveName, cutReason } from "../give/useConclusion";
import { type BookRoute, branchPly, startsLoose } from "../view";
import { useBookViewer } from "../viewer/context";
import { startName } from "../viewer/values";
import { continuedRows, foldRow, headingRow, lineRows, stopRow } from "./lineRows";
import { rowsHeight, type VirtualRow, VirtualRows } from "./VirtualRows";

/** 上下の余白。 */
const PADDING = 4;

interface LineListProps {
    /** 使える高さ。行が少なければ、これより低くなる。 */
    height: number;
    /** `sfen` の局面の候補を全部見せる。 */
    onOpen: (sfen: string) => void;
}

/** 棋譜。似た局面から来た手順なら、探した元の手順を、続きに見えないように上に畳んでおく。 */
export function LineList({ height, onOpen }: LineListProps) {
    const { layout, line, origin, brokenAt, view, changed, actions } = useBookViewer();
    const notation = useMoveDisplayNotation();
    const [opensOrigin, setOpensOrigin] = useState(false);
    const row = layout.lineRow;

    /** 手順の行。開いた手順から分かれた所に、見出しをはさむ。 */
    function rowsOf(
        route: Pick<BookRoute, "line" | "from">,
        positions: typeof line,
        goTo: (ply: number) => void,
        about: { ply: number | null; keyPrefix?: string },
    ): VirtualRow[] {
        const rows = lineRows({
            ...about,
            line: positions,
            start: startName(route),
            loose: startsLoose(route),
            notation,
            height: row,
            changed,
            onSelect: goTo,
            onMore(ply) {
                onOpen(positions[ply - 1 - positions[0].ply].sfen);
                goTo(ply - 1);
            },
        });
        const branch = branchPly({ line: route.line, from: route.from, opened: view.opened });
        if (branch !== null) {
            const heading = headingRow("branched", t("bookPage.line.branched"), row);
            rows.splice(branch - route.line.startPly, 0, heading);
        }
        return rows;
    }

    const before: VirtualRow[] = [];
    if (view.similar) {
        const fold = {
            text: t("bookPage.line.origin"),
            open: opensOrigin,
            onPress: () => setOpensOrigin((open) => !open),
        };
        before.push(foldRow("origin", fold, row));
        if (opensOrigin) {
            const about = { ply: null, keyPrefix: "origin " };
            before.push(
                ...rowsOf(view.similar, origin, actions.backToOrigin, about),
                headingRow("apart", t("bookPage.line.apart"), row),
            );
        }
    }
    const moves = rowsOf(view, line, actions.goTo, { ply: view.ply });

    const end = recordEnd(view);
    const passed = end === null ? moves.length : end - line[0].ply + 1;
    const ends: VirtualRow[] = [];
    if (end !== null && view.opened.cut) {
        const n = end + 1;
        const move = cutMoveName({ view, line }, notation);
        const reason = cutReason({ view, line });
        const title = move
            ? t("bookPage.line.illegal", { n, move })
            : t("bookPage.line.unreadable", { n });
        const why = reason ? t("bookPage.line.stoppedBy", { reason }) : t("bookPage.line.stopped");
        ends.push(stopRow({ title, why }, row));
    }
    if (passed < moves.length) ends.push(...continuedRows(moves.slice(passed), row));
    if (brokenAt !== null) {
        const text = t("bookPage.line.readUntil", { n: brokenAt - 1 });
        ends.push(headingRow("broken", text, row));
    }
    const rows = [...before, ...moves.slice(0, passed), ...ends];
    // 下端の行を、字の途中で切らない。
    const room = Math.floor((height - 2 * PADDING) / row) * row;
    const current = rowsHeight(
        rows.slice(
            0,
            rows.findIndex(({ key }) => key === String(view.ply)),
        ),
    );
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
