import { type SetStateAction, useState } from "react";
import { type BookView, isOnPlaced } from "../view";
import { type Placing, returnTo } from "./placement";

/** 見つかった局面を開いたときの盤と、開く直前の画面。 */
interface Source {
    placing: Placing;
    before: BookView;
}

interface Boards {
    now: Placing;
    /** 開いた局面の印 (`given`) ごとに持つ。 */
    sources: ReadonlyMap<string, Source>;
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
        /** `before` の画面から、`view` を、いまの盤から見つかった局面として開いた。 */
        opened({ opened: { given } }: BookView, before: BookView) {
            if (!given) return;
            setBoards((old) => ({
                ...old,
                sources: new Map(old.sources).set(given, { placing: old.now, before }),
            }));
        },
        /** `view` の局面を見つけた所。見つかった局面の手順の上にいなければ null。 */
        sourceOf(view: BookView): Source | null {
            const { given } = view.opened;
            const source = given && isOnPlaced(view) ? sources.get(given) : undefined;
            return source?.placing.found ? source : null;
        },
        goBackTo: ({ placing }: Source) => setPlacing((now) => returnTo(now, placing)),
    };
}
