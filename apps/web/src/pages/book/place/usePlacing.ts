import { createInitialPositionState } from "@shogi/app-core";
import { type SetStateAction, useState } from "react";
import { type BookView, isOnFound } from "../view";
import { type Placing, returnTo, startPlacing } from "./placement";

/** 見つかった局面を開いたときの盤と、開く直前の画面。 */
interface Source {
    placing: Placing;
    before: BookView;
}

export interface Boards {
    now: Placing;
    /** 開いた局面の印 (`given`) ごとに持つ。 */
    sources: ReadonlyMap<string, Source>;
}

/** 開き直した定跡へ引き継ぐ盤。選び直したのが別の定跡のこともあるので、見つかっていた局面は出さずに探し直す。 */
export function carryOver({ now, sources }: Boards): Boards {
    // 同じ物でなければ、足した手が変わったときと同じに探し直す。
    const again = (placing: Placing): Placing =>
        placing.found
            ? {
                  ...placing,
                  found: {
                      ...placing.found,
                      additions: { ...placing.found.additions },
                      result: null,
                  },
              }
            : placing;
    return {
        now: again(now),
        sources: new Map(
            [...sources].map(([given, { placing, before }]) => [
                given,
                { placing: again(placing), before },
            ]),
        ),
    };
}

/** 入口からもう一度並べ始める盤。欄を閉じて開いたときと同じに、並べかけの続きから始める。 */
export function placeAgain(boards: Boards): Boards {
    const { now, sources } = carryOver(boards);
    const again = startPlacing(now, createInitialPositionState());
    return { now: { ...again, scroll: 0, listed: false }, sources };
}

/** 並べている盤。見つかった局面を開いた後に並べ直しても、その局面を見つけた盤へ戻れるようにする。 */
export function usePlacing(initial: () => Boards) {
    const [boards, setBoards] = useState(initial);
    const { now, sources } = boards;
    const setPlacing = (next: SetStateAction<Placing>) =>
        setBoards((old) => ({ ...old, now: typeof next === "function" ? next(old.now) : next }));
    return {
        placing: now,
        boards,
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
            const source = given && isOnFound(view, "placed") ? sources.get(given) : undefined;
            return source?.placing.found ? source : null;
        },
        goBackTo: ({ placing }: Source) => setPlacing((now) => returnTo(now, placing)),
    };
}
