import { t } from "@shogi/i18n";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { useState } from "react";
import { recordEnd } from "../give/receive";
import { cutReason, cutText } from "../give/useConclusion";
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
    // 棋譜の手か、通った手まで。その先は、まだ指していない定跡の手。
    const played =
        end === null ? line.filter(({ passed }) => passed).length : end - line[0].ply + 1;
    const passed = played + (branchPly(view) === null ? 0 : 1);
    const ends: VirtualRow[] = [];
    if (end !== null && view.opened.cut) {
        const n = end + 1;
        const text = view.opened.cut.written;
        const reason = cutReason({ view, line });
        // 狭い欄で途中から切れないように、読めないことは下の理由に書く。
        const title = text
            ? t("bookPage.line.written", { n, text })
            : cutText({ view, line }, n, notation);
        const why = reason ? t("bookPage.line.stoppedBy", { reason }) : t("bookPage.line.stopped");
        ends.push(stopRow({ title, why }, row));
    }
    if (passed < moves.length) ends.push(...continuedRows(moves.slice(passed), row));
    if (brokenAt !== null) {
        const text = t("bookPage.line.readUntil", { n: brokenAt - 1 });
        ends.push(headingRow("broken", text, row));
    }
    const rows = [...before, ...moves.slice(0, passed), ...ends];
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
