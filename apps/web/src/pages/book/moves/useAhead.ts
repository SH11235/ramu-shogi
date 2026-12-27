import type { AdditionsState, AheadMove, BookLine } from "@shogi/book-client";
import { useEffect, useEffectEvent, useState } from "react";
import { useBookViewer, type ViewerPosition } from "../viewer/context";

interface Result {
    move: AheadMove;
    /** 調べたときの足した手。変わったら調べ直すが、届くまでは前の結果を出しておく。 */
    additions: AdditionsState;
}

/** 手順の上の局面と、その先を調べる手。 */
interface Wanted extends Pick<ViewerPosition, "ply" | "sfen"> {
    moves: readonly string[];
}

const NONE: ReadonlyMap<string, Result> = new Map();
const keyOf = (ply: number, usi: string) => `${ply} ${usi}`;

/** 手順の上の局面の、候補手の先。頼まれた順に調べ、頼むものが替わったら止める。 */
export function useAheads(
    wanted: readonly Wanted[],
): (ply: number, usi: string) => AheadMove | undefined {
    const { book, state, view, line, settled } = useBookViewer();
    const { additions } = state;
    const shown: BookLine = { ...view.line, moves: line.flatMap(({ move }) => move ?? []) };
    // 合流するかは手順によって変わるので、同じ局面でも手順が替わったら調べ直す。
    const on = `${shown.start} ${shown.moves.join(" ")}`;
    const [found, setFound] = useState({ on: "", results: NONE });
    const results = found.on === on ? found.results : NONE;
    const asked = settled
        ? JSON.stringify(wanted.map(({ ply, sfen, moves }) => ({ ply, sfen, moves })))
        : "";

    const request = useEffectEvent(
        async (now: AdditionsState, all: Wanted[], signal: AbortSignal) => {
            for (const { ply, sfen, moves } of all) {
                const missing = moves.filter(
                    (usi) => results.get(keyOf(ply, usi))?.additions !== now,
                );
                if (missing.length === 0) continue;
                const onMove = (move: AheadMove) => {
                    if (signal.aborted) return;
                    setFound((old) => {
                        const next = new Map(old.on === on ? old.results : NONE);
                        return {
                            on,
                            results: next.set(keyOf(ply, move.usi), { move, additions: now }),
                        };
                    });
                };
                try {
                    await book.ahead({ sfen, moves: missing, line: shown, ply }, onMove, signal);
                } catch {
                    // 先が出なくても候補手は使える。読めなくなったことは手順の側が知らせる。
                    return;
                }
                if (signal.aborted) return;
            }
        },
    );
    useEffect(() => {
        if (!asked) return;
        const controller = new AbortController();
        void request(additions, JSON.parse(asked), controller.signal);
        return () => controller.abort();
    }, [on, asked, additions]);

    return (ply, usi) => results.get(keyOf(ply, usi))?.move;
}

/** 1 つの局面の、見えている候補手の先。 */
export function useAhead(
    { ply, sfen }: ViewerPosition,
    visible: readonly string[],
): (usi: string) => AheadMove | undefined {
    const ahead = useAheads([{ ply, sfen, moves: visible }]);
    return (usi) => ahead(ply, usi);
}
