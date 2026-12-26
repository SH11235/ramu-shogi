import { useEffect, useState } from "react";
import { type BookView, kifuMoveAt } from "../view";
import { useBookViewer, type ViewerPosition } from "../viewer/context";

export interface ShownPosition {
    at: ViewerPosition;
    /** 手順で次に進む手。 */
    next: string | null;
    /** 棋譜で指した手。 */
    played: string | null;
}

export function positionOf(
    line: readonly ViewerPosition[],
    view: BookView,
    ply: number,
): ShownPosition {
    const index = ply - line[0].ply;
    return {
        at: line[index],
        next: line[index + 1]?.move ?? null,
        played: kifuMoveAt(view, ply),
    };
}

/** 候補手の欄に出す局面。次の候補手が届くまでは、前の局面のまま。 */
export function useShownPosition(): ShownPosition {
    const { line, view, current, loading } = useBookViewer();
    const latest = positionOf(line, view, current.ply);
    const [kept, setKept] = useState(latest);
    const same =
        kept.at === latest.at && kept.next === latest.next && kept.played === latest.played;
    if (!loading && !same) setKept(latest);
    return loading ? kept : latest;
}

/**
 * 手順の欄に出す行が無いか。`at` は、欄に出している局面。候補手がある局面は、手順がまだ届いていない
 * だけなので数えない。
 */
export function useLineless({ known, moves }: ViewerPosition): boolean {
    const { layout, line, origin, brokenAt } = useBookViewer();
    const empty = line.length === 1 && origin.length === 0 && brokenAt === null;
    return layout.kind !== "phone" && empty && known !== null && moves.length === 0;
}

/** `on` が `ms` ミリ秒続いたら true。 */
export function useSlow(on: boolean, ms = 300) {
    const [slow, setSlow] = useState(false);
    useEffect(() => {
        if (!on) return;
        const timer = setTimeout(() => setSlow(true), ms);
        return () => {
            clearTimeout(timer);
            setSlow(false);
        };
    }, [on, ms]);
    return on && slow;
}
