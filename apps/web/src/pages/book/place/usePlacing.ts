import { type SetStateAction, useState } from "react";
import { type BookView, isOnPlaced } from "../view";
import { type Placing, returnTo } from "./placement";

interface Boards {
    now: Placing;
    /** 見つかった局面を開いたときの盤。開いた局面の印 (`given`) ごとに持つ。 */
    sources: ReadonlyMap<string, Placing>;
}

/** 並べている盤。見つかった局面を開いた後に並べ直しても、その局面を見つけた盤へ戻れるようにする。 */
export function usePlacing(initial: () => Placing) {
    const [{ now, sources }, setBoards] = useState<Boards>(() => ({
        now: initial(),
        sources: new Map(),
    }));
    const setPlacing = (next: SetStateAction<Placing>) =>
        setBoards((old) => ({ ...old, now: typeof next === "function" ? next(old.now) : next }));
    return {
        placing: now,
        setPlacing,
        /** `view` を、いまの盤から見つかった局面として開いた。 */
        opened({ opened: { given } }: BookView) {
            if (!given) return;
            setBoards((old) => ({ ...old, sources: new Map(old.sources).set(given, old.now) }));
        },
        /** `view` の局面を見つけた盤。見つかった局面の手順の上にいなければ null。 */
        sourceOf(view: BookView): Placing | null {
            const { given } = view.opened;
            const source = given && isOnPlaced(view) ? sources.get(given) : undefined;
            return source?.found ? source : null;
        },
        goBackTo: (source: Placing) => setPlacing((now) => returnTo(now, source)),
    };
}
