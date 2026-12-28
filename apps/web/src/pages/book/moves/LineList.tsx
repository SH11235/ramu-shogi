import { t } from "@shogi/i18n";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { useState } from "react";
import { recordEnd, stopsAtEnd } from "../give/receive";
import { cutMoveName } from "../give/useConclusion";
import { type BookView, branchPly, originOf, startsLoose } from "../view";
import { useBookViewer } from "../viewer/context";
import { startName } from "../viewer/values";
import { continuedRows, foldRow, headingRow, lineRows, stopRow } from "./lineRows";
import { type OpenedMove, OtherMoves } from "./OtherMoves";
import { rowsHeight, type VirtualRow, VirtualRows } from "./VirtualRows";

/** 上下の余白。 */
const PADDING = 4;

interface LineListProps {
    /** 使える高さ。行が少なければ、これより低くなる。 */
    height: number;
}

/** 棋譜。似た局面から来た手順なら、探した元の手順を、続きに見えないように上に畳んでおく。 */
export function LineList({ height }: LineListProps) {
    const { layout, line, origin, brokenAt, view, changed, actions } = useBookViewer();
    const notation = useMoveDisplayNotation();
    const [opensOrigin, setOpensOrigin] = useState(false);
    const [opened, setOpened] = useState<OpenedMove | null>(null);
    const row = layout.lineRow;

    /** 手順の行。開いた手順から分かれた所に、見出しをはさむ。 */
    function rowsOf(
        route: Pick<BookView, "line" | "from" | "opened">,
        positions: typeof line,
        goTo: (ply: number) => void,
        about: Partial<Parameters<typeof lineRows>[0]> & { ply: number | null },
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
        });
        const branch = branchPly(route);
        if (branch !== null) {
            const heading = headingRow("branched", t("bookPage.line.branched"), row);
            rows.splice(branch - route.line.startPly, 0, heading);
        }
        return rows;
    }

    const before: VirtualRow[] = [];
    const originView = originOf(view);
    if (originView) {
        const fold = {
            text: t("bookPage.line.origin"),
            open: opensOrigin,
            onPress: () => setOpensOrigin((open) => !open),
        };
        before.push(foldRow("origin", fold, row));
        if (opensOrigin) {
            const about = { ply: null, keyPrefix: "origin " };
            before.push(
                ...rowsOf(originView, origin, actions.backToOrigin, about),
                headingRow("apart", t("bookPage.line.apart"), row),
            );
        }
    }
    const moves = rowsOf(view, line, actions.goTo, {
        ply: view.ply,
        opened: opened?.ply,
        onMore: (ply, button) => setOpened({ ply, button }),
    });

    const end = recordEnd(view);
    const passed = line.filter(({ passed }) => passed).length;
    // 棋譜の手か、通った手まで。その先は、まだ指していない定跡の手。
    const played = end === null ? passed : end - line[0].ply + 1;
    let shown = played + (branchPly(view) === null ? 0 : 1);
    const whole = moves.slice(0, shown);
    if (end !== null && view.opened.cut) {
        // 止めたわけの全部は、欄の上の帯が言っている。
        const move = cutMoveName({ view, line }, notation);
        const stop = {
            ply: end + 1,
            name: move || (view.opened.cut.written ?? ""),
            note: move ? t("bookPage.line.illegalMove") : t("bookPage.line.unreadableNote"),
        };
        whole.push(stopRow(stop, row));
        if (passed > played) {
            // 止めた手の代わりに、自分で指した手。
            const heading = headingRow("branched", t("bookPage.line.branched"), row);
            whole.push(heading, ...moves.slice(shown, passed));
            shown = passed;
        }
    }
    if (!stopsAtEnd(view) && shown < moves.length) {
        whole.push(...continuedRows(moves.slice(shown), row));
    }
    if (brokenAt !== null) {
        const text = t("bookPage.line.readUntil", { n: brokenAt - 1 });
        whole.push(headingRow("broken", text, row));
    }
    const rows = [...before, ...whole];
    const room = height - 2 * PADDING;
    const current = rowsHeight(
        rows.slice(
            0,
            rows.findIndex(({ key }) => key === String(view.ply)),
        ),
    );
    const above = Math.floor((Math.floor(room / row) - 1) / 2) * row;
    const seen = Math.min(room, rowsHeight(rows));
    // 上端では、行を途中から見せない。
    const last = Math.ceil((rowsHeight(rows) - seen) / row) * row;
    const top = Math.max(0, Math.min(current - above, last));
    return (
        <div className="px-1.5 py-1">
            <VirtualRows
                rows={rows}
                height={seen}
                anchor={String(view.ply)}
                top={top}
                // 上に元の手順を開いても、先が 1 位の手で延びても、いまの手を見失わない。
                aim={String(top)}
                keeps={{ top: current, height: row }}
                contain={layout.pageHeight === layout.h}
            />
            <OtherMoves opened={opened} onClose={() => setOpened(null)} />
        </div>
    );
}
