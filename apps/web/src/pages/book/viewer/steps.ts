import { t } from "@shogi/i18n";
import { recordEnd } from "../give/receive";
import { originOf } from "../view";
import type { BookViewer } from "./context";

/** 手送りの「10 手」と、Shift を押したときに進む手数。 */
export const PLIES_AT_ONCE = 10;

export interface Steps {
    canGoBack: boolean;
    canGoForward: boolean;
    /** いまの手数の書き方。 */
    position: string;
    toStart(): void;
    toEnd(): void;
    /** 戻るときは負の数。 */
    by(plies: number): void;
}

/** 手送り。盤の下のボタンとキーで、同じ所へ動かす。 */
export function stepsOf({
    view,
    line,
    current: { ply },
    actions,
}: Pick<BookViewer, "view" | "line" | "current" | "actions">): Steps {
    const first = line[0].ply;
    const last = line[line.length - 1].ply;
    const end = recordEnd(view);
    // 棋譜の終わりで 1 度止める。その先は、棋譜の手ではない。
    const onRecord = end !== null && ply <= end;
    const stop = onRecord && ply < end ? end : last;
    // 似た局面の前には、探した元の手順が続いている。
    const origin = ply === first ? originOf(view) : null;
    return {
        canGoBack: ply > first || origin !== null,
        canGoForward: ply < last,
        // 棋譜でない手順は、1 位の手で延ばした所までの長さになる。総数に見えないように、手数だけを書く。
        position: onRecord ? `${ply} / ${end}` : t("bookPage.viewer.ply", { n: ply }),
        toStart: () => (origin ? actions.backToOrigin(origin.line.startPly) : actions.goTo(first)),
        toEnd: () => actions.goTo(stop),
        by(plies) {
            if (origin && plies < 0) return actions.backToOrigin(origin.ply + plies + 1);
            actions.goTo(Math.min(ply + plies, stop));
        },
    };
}
