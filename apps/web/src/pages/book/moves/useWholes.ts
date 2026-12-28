import type { AdditionsState, AheadMove, BookLine } from "@shogi/book-client";
import { useEffect, useEffectEvent, useState } from "react";
import { useBookViewer, type ViewerPosition } from "../viewer/context";
import { aheadKey, linePassing } from "./useAhead";

interface Whole {
    move: AheadMove;
    /** 読んだときの足した手。変わったら読み直すが、届くまでは前のものを出しておく。 */
    additions: AdditionsState;
}

/** 局面 `at` の手 `moves` の、`ahead` が調べるのをやめた所から先も入れた続き。まだ届いていない手は undefined。 */
export function useWholes(
    at: ViewerPosition,
    moves: readonly string[],
): (usi: string) => AheadMove | undefined {
    const viewer = useBookViewer();
    const { book, state } = viewer;
    const { additions } = state;
    const [wholes, setWholes] = useState<ReadonlyMap<string, Whole>>(new Map());
    const line = linePassing(viewer, at);
    const asked = line && moves.length > 0 ? JSON.stringify({ line, moves }) : "";

    const request = useEffectEvent(
        async (now: AdditionsState, line: BookLine, moves: string[], signal: AbortSignal) => {
            for (const usi of moves) {
                const key = aheadKey(line, usi);
                if (wholes.get(key)?.additions === now) continue;
                try {
                    const move = await book.continuation({ line, move: usi }, signal);
                    if (signal.aborted) return;
                    setWholes((old) => new Map(old).set(key, { move, additions: now }));
                } catch {
                    // 開けなくても、行の中の続きは読める。読めなくなったことは手順の側が知らせる。
                    return;
                }
            }
        },
    );
    useEffect(() => {
        if (!asked) return;
        const controller = new AbortController();
        const { line, moves } = JSON.parse(asked);
        void request(additions, line, moves, controller.signal);
        return () => controller.abort();
    }, [asked, additions]);

    return (usi) => (line ? wholes.get(aheadKey(line, usi))?.move : undefined);
}
