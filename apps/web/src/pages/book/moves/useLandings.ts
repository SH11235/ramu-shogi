import { listLegalMoves } from "@shogi/app-core";
import type { AdditionsState } from "@shogi/book-client";
import { useEffect, useEffectEvent } from "react";
import { sfenAfter } from "../positions";
import { useBookViewer, type ViewerPosition } from "../viewer/context";
import { createShared } from "./createShared";

interface Found {
    /** 足した手が変わったら調べ直すが、届くまでは前の結果を出しておく。 */
    additions: AdditionsState;
    values: ReadonlyMap<string, number | null>;
}

export interface Landings {
    /** 手 `usi` を指すと着く定跡の局面の、評価値。足すと、読んだ値でなくこの値になる。着かないか、まだ調べていなければ null。 */
    of: (usi: string) => number | null;
    /** 足した手が変わってから、まだ調べ直していないか、値を伝え直している。`of` の値は、このあと替わることがある。 */
    outdated: boolean;
    /** 候補手の無い局面で、1 手指すと定跡の局面に戻る手。良い順。まだ調べ終えていなければ null。 */
    returning: readonly string[] | null;
}

/** 覚えておく局面の数。 */
const KEPT = 50;
const useFound = createShared<ReadonlyMap<string, Found>>(new Map());

/** 一度に頼む数。頼んだ分が終わるまで、ほかの読み出しは待つ。 */
const AT_ONCE = 24;

/** 局面 `at` の候補手に無い手が、指すと定跡の局面に着くか。候補手が無ければ全部の手を、あれば `usis` だけを調べる。 */
export function useLandings(at: ViewerPosition, usis: readonly string[]): Landings {
    const { book, state, settled } = useBookViewer();
    const { additions } = state;
    const [found, setFound] = useFound(book);
    const known = found.get(at.sfen) ?? null;
    const isEmpty = at.known !== null && at.moves.length === 0;
    const wanted = isEmpty ? listLegalMoves(at.position) : usis;
    const isMissing = (usi: string) => known?.additions !== additions || !known.values.has(usi);
    const missing = settled ? wanted.filter(isMissing).join(" ") : "";
    const look = useEffectEvent(async (moves: readonly string[], signal: AbortSignal) => {
        const values: (readonly [string, number | null])[] = [];
        for (let i = 0; i < moves.length; i += AT_ONCE) {
            const asked = moves.slice(i, i + AT_ONCE).map(async (usi) => {
                const next = await book.position(sfenAfter(at.position, usi), signal);
                return [usi, next.moves.at(0)?.value ?? null] as const;
            });
            const some = await Promise.all(asked).catch(() => null);
            if (signal.aborted) return;
            if (!some) {
                // 前の結果を残すと、足した手が替わったまま、いつまでも待つことになる。
                setFound((old) => new Map([...old].filter(([sfen]) => sfen !== at.sfen)));
                return;
            }
            values.push(...some);
        }
        setFound((old) => {
            const known = old.get(at.sfen);
            const kept = known?.additions === additions ? known.values : [];
            const next = new Map(old);
            next.delete(at.sfen);
            const [oldest] = next.keys();
            if (next.size >= KEPT) next.delete(oldest);
            return next.set(at.sfen, { additions, values: new Map([...kept, ...values]) });
        });
    });
    useEffect(() => {
        if (!missing) return;
        const controller = new AbortController();
        void look(missing.split(" "), controller.signal);
        return () => controller.abort();
    }, [missing]);

    const values = known?.values;
    const of = (usi: string) => values?.get(usi) ?? null;
    const sign = at.position.turn === "sente" ? 1 : -1;
    const lands = (values ? [...values] : []).flatMap(([usi, value]) =>
        value === null ? [] : { usi, worth: sign * value },
    );
    return {
        of,
        outdated:
            known !== null && (known.additions !== additions || additions.values === "pending"),
        returning:
            isEmpty && (values || wanted.length === 0)
                ? lands.sort((a, b) => b.worth - a.worth).map(({ usi }) => usi)
                : null,
    };
}
