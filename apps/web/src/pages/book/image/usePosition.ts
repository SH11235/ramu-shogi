import { type PositionState, positionToBookKey } from "@shogi/app-core";
import type { OpenBook } from "@shogi/book-client";
import { useEffect, useState } from "react";
import { assess, boardPart, type Draft, matchesFor, resolvePosition } from "./reading";

interface Lookup {
    book: OpenBook;
    board: string;
    matches: PositionState[] | null;
}

export function usePosition(book: OpenBook, draft: Draft) {
    const board = boardPart(draft);
    const [lookup, setLookup] = useState<Lookup>();
    const [attempt, retry] = useState(0);
    useEffect(() => {
        const controller = new AbortController();
        const finish = (matches: PositionState[] | null) => {
            if (!controller.signal.aborted) setLookup({ book, board, matches });
        };
        book.withBoard(board, controller.signal)
            .then((results) => finish(matchesFor(board, results)))
            .catch(() => finish(null));
        return () => controller.abort();
    }, [book, board, attempt]);
    const results = lookup?.book === book && lookup.board === board ? lookup.matches : undefined;
    const matches = results ?? [];
    const position = resolvePosition(draft, matches);
    const assessment = assess(draft, position);
    const key = positionToBookKey(position);
    return {
        board,
        position,
        matches,
        key,
        ...assessment,
        /** 盤に駒が 1 つも無い。 */
        empty: draft.cells.every(({ piece }) => !piece),
        known: matches.some((p) => positionToBookKey(p) === key),
        loading: results === undefined,
        failed: results === null,
        retry: () => {
            setLookup(undefined);
            retry((n) => n + 1);
        },
    };
}
export type Result = ReturnType<typeof usePosition>;
