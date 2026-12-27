import { useEffect, useState } from "react";
import { kifuMoveAt } from "../view";
import { useBookViewer, type ViewerPosition } from "../viewer/context";

export interface ShownPosition {
    at: ViewerPosition;
    /** いまの手順で選んでいる手。1 位の手で延ばした先は含めない。 */
    next: string | null;
    /** 渡された棋譜で指した手。 */
    played: string | null;
}

/** 次の手の欄に出す局面。次の候補手が届くまでは、前の局面のまま。 */
export function useShownPosition(): ShownPosition {
    const { line, view, current, loading } = useBookViewer();
    const after = line.at(current.ply - line[0].ply + 1);
    const latest: ShownPosition = {
        at: current,
        next: after?.passed ? after.move : null,
        played: kifuMoveAt(view, current.ply),
    };
    const [kept, setKept] = useState(latest);
    const same =
        kept.at === latest.at && kept.next === latest.next && kept.played === latest.played;
    if (!loading && !same) setKept(latest);
    return loading ? kept : latest;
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
