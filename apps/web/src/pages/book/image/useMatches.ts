import type { AdditionsState, BookRoute, OpenBook, SimilarPosition } from "@shogi/book-client";
import { useEffect, useState } from "react";
import { walkLine } from "../positions";
import { createKept } from "../similar/kept";
import { useBookViewer } from "../viewer/context";

/** 盤が同じで、手番か持ち駒の違う局面のうち、出す数の上限。 */
const SHOWN = 8;

/** 盤の駒がどれも同じ、定跡の局面。`sfen` は `line` の終わりの局面。 */
export type Match = BookRoute & Pick<SimilarPosition, "sfen" | "turn" | "best">;

interface Lookup {
    board: string;
    /** 盤を読み取った画像の結果。 */
    source: object;
    additions: AdditionsState;
    /** 探せなかったら null。 */
    matches: Match[] | null;
}

/** 盤ごとの、見つかった局面。 */
const kept = createKept<Match[]>();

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

/**
 * 定跡の中の、盤の駒がどれも同じ局面。画像に写らない手番と持ち駒は問わない。`source` は、同じ画像の盤を直している
 * 間、替わらない物。
 */
export function useMatches(board: string, source: object) {
    const { book, state } = useBookViewer();
    const { additions } = state;
    const [lookup, setLookup] = useState<Lookup | null>(null);
    const before = kept.useResult(book, additions, board);
    const isCurrent =
        lookup?.board === board && lookup.additions === additions && lookup.source === source;
    const latest: Lookup | null =
        before && !isCurrent ? { board, source, additions, matches: before } : lookup;
    const done = isCurrent || before !== undefined;
    // 次の盤の分が届くまで、最後に届いた分を返せるように覚える。
    if (latest !== lookup) setLookup(latest);
    useEffect(() => {
        if (done) return;
        const controller = new AbortController();
        const settle = (matches: Match[] | null) => {
            if (controller.signal.aborted) return;
            if (matches) kept.set(book, additions, board, matches);
            setLookup({ board, source, additions, matches });
        };
        lookUp(book, board, controller.signal).then(settle, () => settle(null));
        return () => controller.abort();
    }, [book, additions, board, source, done]);
    return {
        /** 見つかった局面。次の盤の分が届くまでは、前の盤のもの。まだ何も届いていなければ null。 */
        matches: latest?.matches ?? null,
        /** `matches` は、いまの画像を読む前のもの。 */
        outdated: !done && latest?.source !== source,
        checking: !done,
        failed: done && latest?.matches === null,
        retry: () => setLookup(null),
    };
}
