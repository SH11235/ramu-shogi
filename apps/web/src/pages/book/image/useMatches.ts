import type { BookRoute, BookState, OpenBook, SimilarPosition } from "@shogi/book-client";
import { useEffect, useState } from "react";
import { walkLine } from "../positions";
import { useBookViewer } from "../viewer/context";

/** 盤が同じで、手番か持ち駒の違う局面のうち、出す数の上限。 */
const SHOWN = 8;

/** 盤の駒がどれも同じ、定跡の局面。`sfen` は `line` の終わりの局面。 */
export type Match = BookRoute & Pick<SimilarPosition, "sfen" | "turn" | "best">;

interface Lookup {
    board: string;
    additions: BookState["additions"];
    matches: Match[] | null;
}

async function lookUp(book: OpenBook, board: string, signal: AbortSignal): Promise<Match[]> {
    const found = await book.withBoard(board, signal);
    return Promise.all(
        found.slice(0, SHOWN).map(async (at) => {
            const route = await book.route(at, signal);
            const points = walkLine(route.line);
            const { sfen } = points[points.length - 1];
            const { turn, moves } = await book.position(sfen, signal);
            return { ...route, sfen, turn, best: moves[0] ?? null };
        }),
    );
}

/** 定跡の中の、盤の駒がどれも同じ局面。画像に写らない手番と持ち駒は問わない。 */
export function useMatches(board: string) {
    const { book, state } = useBookViewer();
    const { additions } = state;
    const [lookup, setLookup] = useState<Lookup | null>(null);
    const done = lookup?.board === board && lookup.additions === additions;
    useEffect(() => {
        if (done) return;
        const controller = new AbortController();
        const settle = (matches: Match[] | null) => {
            if (!controller.signal.aborted) setLookup({ board, additions, matches });
        };
        lookUp(book, board, controller.signal).then(settle, () => settle(null));
        return () => controller.abort();
    }, [book, additions, board, done]);
    return {
        /** 探し終えるまでは null。 */
        matches: done ? lookup.matches : null,
        failed: done && lookup.matches === null,
        retry: () => setLookup(null),
    };
}
