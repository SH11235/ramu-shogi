import type { PlacedResult } from "@shogi/book-client";
import { useEffect, useState } from "react";
import { useBookViewer } from "../viewer/context";

export interface PlacedSearch {
    /** 最後に探し終えた結果。次を探している間も、前の結果のまま。 */
    result: PlacedResult | null;
    searching: boolean;
    failed: boolean;
    /** 済んだ割合。全体の量が分からない間は null。 */
    percent: number | null;
    retry: () => void;
}

/** 置いた駒を含む局面を探す。`board` は SFEN の盤の部分で、null の間は探さない。 */
export function usePlaced(board: string | null): PlacedSearch {
    const { book, state, placing, setPlacing } = useBookViewer();
    const { additions } = state;
    const [percent, setPercent] = useState<number | null>(null);
    const { found } = placing;
    const done = found !== null && found.board === board && found.additions === additions;
    useEffect(() => {
        if (board === null || done) return;
        const controller = new AbortController();
        const { signal } = controller;
        const settle = (result: PlacedResult | null) => {
            if (signal.aborted) return;
            setPercent(null);
            setPlacing((now) => ({ ...now, found: { board, additions, result }, scroll: 0 }));
        };
        book.placed(board, {
            signal,
            onProgress: ({ done, total }) => setPercent(Math.floor((100 * done) / total)),
        }).then(settle, () => settle(null));
        return () => {
            controller.abort();
            setPercent(null);
        };
    }, [book, board, additions, done, setPlacing]);
    return {
        result: board === null ? null : (found?.result ?? null),
        searching: board !== null && !done,
        failed: done && found.result === null,
        percent,
        retry: () => setPlacing((now) => ({ ...now, found: null })),
    };
}
