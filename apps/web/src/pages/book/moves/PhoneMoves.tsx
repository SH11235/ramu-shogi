import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { useState } from "react";
import { BOOK_PHONE_HEADER_HEIGHT, BOOK_ROW_HEIGHT } from "../layout";
import { useBookViewer } from "../viewer/context";
import { CandidateHeader, UnreadableBook } from "./CandidateHeader";
import { staleClass } from "./CandidatePanel";
import { candidateRows } from "./candidateRows";
import { brokenRow, lineRows, originRows, topOfPly } from "./lineRows";
import { moveRowFocus } from "./moveRowFocus";
import { useAhead } from "./useAhead";
import type { ShownPosition } from "./useShownPosition";
import { rowsHeight, type VirtualRow, VirtualRows } from "./VirtualRows";

interface PhoneMovesProps extends ShownPosition {
    height: number;
    onMore: (ply: number) => void;
}

/**
 * スマホの、手順と候補手を 1 本にした送れる所。
 * いまの手までの行、候補手、その先の行の順に並び、いまの手の行を上端に合わせる。
 * 次の手が送らずに見える候補手の中に無ければ、その行を候補手の上に出す。
 */
export function PhoneMoves({ at, next, played, height, onMore }: PhoneMovesProps) {
    const { layout, loading, failure, line, origin, brokenAt, view, actions } = useBookViewer();
    const [visible, setVisible] = useState<string[]>([]);
    const candidates = new Set(at.moves.map(({ usi }) => usi));
    const ahead = useAhead(
        at,
        visible.filter((key) => candidates.has(key)),
    );
    const { columns } = layout;
    const notation = useMoveDisplayNotation();
    const shared = {
        line,
        ply: view.ply,
        columns,
        notation,
        namesPly: true,
        view,
        onMore,
        onSelect: (ply: number, usi: string) => actions.choose(usi, ply - 1),
    };
    const before: VirtualRow[] = [
        ...originRows({ origin, columns, notation, namesPly: true, actions }),
        ...lineRows({ ...shared, from: line[0].ply, to: view.ply }),
    ];
    const inSight = layout.moveRows - Math.ceil((layout.movesHeight - height) / BOOK_ROW_HEIGHT);
    const nextInSight = at.moves.slice(0, inSight).some(({ usi }) => usi === next);
    const rows: VirtualRow[] = [
        ...before,
        ...(next === null || nextInSight || loading
            ? []
            : lineRows({ ...shared, from: view.ply + 1, to: view.ply + 1 })),
        {
            key: "header",
            height: BOOK_PHONE_HEADER_HEIGHT,
            node: () => <CandidateHeader at={at} />,
        },
        ...(failure
            ? [{ key: "unreadable", height: 48, node: () => <UnreadableBook /> }]
            : candidateRows({
                  at,
                  next,
                  played,
                  ahead,
                  onSelect: (usi) => !loading && actions.choose(usi),
              }).map((row) => ({
                  ...row,
                  node: () => <div className={staleClass(loading)}>{row.node()}</div>,
              }))),
        // 次の手の行は、もう上に出ている。
        ...lineRows({ ...shared, from: view.ply + 2, to: Infinity }),
        ...(brokenAt === null ? [] : [brokenRow(brokenAt)]),
    ];
    return (
        <VirtualRows
            rows={rows}
            height={height}
            top={topOfPly(before, view.ply) ?? rowsHeight(before)}
            anchor={`${view.ply} ${line[view.ply - line[0].ply]?.sfen}`}
            fills
            snap
            contain={layout.pageHeight === layout.h}
            onVisible={setVisible}
            onKeyDown={moveRowFocus}
        />
    );
}
