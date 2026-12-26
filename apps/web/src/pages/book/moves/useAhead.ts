import type { AdditionsState, AheadMove, BookLine } from "@shogi/book-client";
import { useEffect, useEffectEvent, useState } from "react";
import { useBookViewer, type ViewerPosition } from "../viewer/context";

interface Result {
    move: AheadMove;
    /** 調べたときの足した手。変わったら調べ直すが、届くまでは前の結果を出しておく。 */
    additions: AdditionsState;
}

const NONE: ReadonlyMap<string, Result> = new Map();

/**
 * 候補手の「この先」。見えている手のうちまだ調べていないものだけを頼み、局面が替わったら止める。
 */
export function useAhead(
    { ply, sfen }: ViewerPosition,
    visible: readonly string[],
): (usi: string) => AheadMove | undefined {
    const { book, state, view, line, settled } = useBookViewer();
    const { additions } = state;
    const shown: BookLine = { ...view.line, moves: line.flatMap(({ move }) => move ?? []) };
    // 合流するかは手順によって変わるので、同じ局面でも手順が替わったら調べ直す。
    const at = `${ply} ${sfen} ${shown.moves.join(" ")}`;
    const [found, setFound] = useState({ at: "", results: NONE });
    const results = found.at === at ? found.results : NONE;
    const wanted = settled ? visible.join(" ") : "";

    const request = useEffectEvent(
        (key: string, now: AdditionsState, usis: string[], signal: AbortSignal) => {
            const moves = usis.filter((usi) => results.get(usi)?.additions !== now);
            if (moves.length === 0) return;
            const onMove = (move: AheadMove) => {
                if (signal.aborted) return;
                setFound((old) => {
                    const next = new Map(old.at === key ? old.results : NONE);
                    return { at: key, results: next.set(move.usi, { move, additions: now }) };
                });
            };
            // 「この先」が出なくても候補手は使える。読めなくなったことは手順の側が知らせる。
            book.ahead({ sfen, moves, line: shown, ply }, onMove, signal).catch(() => undefined);
        },
    );
    useEffect(() => {
        if (!wanted) return;
        const controller = new AbortController();
        request(at, additions, wanted.split(" "), controller.signal);
        return () => controller.abort();
    }, [at, wanted, additions]);

    return (usi) => results.get(usi)?.move;
}
