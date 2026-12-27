import { cn } from "@shogi/design-system";
import { useState } from "react";
import { SHOWN_MOVES } from "../layout";
import { useBookViewer } from "../viewer/context";
import { candidateRows } from "./candidateRows";
import { moveRowFocus } from "./moveRowFocus";
import { shortlist } from "./shortlist";
import { UnreadableBook } from "./UnreadableBook";
import { useAhead } from "./useAhead";
import type { ShownPosition } from "./useShownPosition";
import { rowsHeight, VirtualRows } from "./VirtualRows";

/** 「ほか n」を押した所から下に、少なくとも見せる行の数。端数で、まだ続くと分かるようにする。 */
const REVEALED = 3.5;

export interface OpenedMoves {
    sfen: string;
    /** 表の「ほか n」を押した。棋譜から開いたときは、上から見せる。 */
    reveals: boolean;
}

interface CandidatePanelProps extends ShownPosition {
    /** 使える高さ。行が少なければ、欄はこれより低くなる。 */
    height: number;
    /** 全部の手を出している局面。 */
    opened: OpenedMoves | null;
    onOpen: () => void;
}

/** 次の手の表。 */
export function CandidatePanel({ at, next, played, height, opened, onOpen }: CandidatePanelProps) {
    const { layout, loading, failure, actions, setPreview } = useBookViewer();
    const [visible, setVisible] = useState<string[]>([]);
    const ahead = useAhead(
        at,
        at.moves.map(({ usi }) => usi).filter((usi) => visible.includes(usi)),
    );
    if (failure) return <UnreadableBook />;
    const full = opened?.sfen === at.sfen;
    const brief = shortlist(at.moves, SHOWN_MOVES, [next, played]);
    const firstHidden = at.moves.findIndex((move) => !brief.includes(move));
    const rows = candidateRows({
        at,
        next,
        played,
        shown: full ? at.moves : brief,
        height: layout.moveRow,
        ahead,
        // 読み込んでいる間は、前の局面の行が残っている。
        onSelect: (usi) => !loading && actions.choose(usi),
        onPreview: setPreview,
        onOpen,
    });
    return (
        <VirtualRows
            rows={rows}
            height={Math.min(height, rowsHeight(rows))}
            top={
                full && opened.reveals
                    ? Math.max(0, (firstHidden + REVEALED) * layout.moveRow - height)
                    : 0
            }
            anchor={at.sfen}
            contain={layout.pageHeight === layout.h}
            // すぐ届くときは、薄くしてちらつかせない。
            className={cn(
                loading && "pointer-events-none opacity-60 transition-opacity duration-0 delay-100",
            )}
            onVisible={setVisible}
            onKeyDown={moveRowFocus}
        />
    );
}
