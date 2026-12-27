import type { AdditionsState, AheadMove, BookLine } from "@shogi/book-client";
import { useEffect, useEffectEvent, useState } from "react";
import { type BookViewer, useBookViewer, type ViewerPosition } from "../viewer/context";

interface Result {
    move: AheadMove;
    /** 調べたときの足した手。変わったら調べ直すが、届くまでは前の結果を出しておく。 */
    additions: AdditionsState;
}

/** 先を調べる手と、それを指す局面までの手順。 */
interface Wanted {
    line: BookLine;
    moves: readonly string[];
}

/** 覚えておく手の数。戻って来たときに、すぐ出せるようにする。 */
const KEPT = 2000;
/** 手順の前の局面へ戻るかは来た道で変わるので、局面でなく手順ごとに覚える。 */
const keyOf = ({ start, moves }: BookLine, usi: string) => [start, ...moves, usi].join(" ");

/** 候補手の先。頼まれた順に調べ、頼むものが替わったら止める。 */
export function useAheads(
    wanted: readonly Wanted[],
): (line: BookLine, usi: string) => AheadMove | undefined {
    const { book, state, settled } = useBookViewer();
    const { additions } = state;
    const [results, setResults] = useState<ReadonlyMap<string, Result>>(new Map());
    const asked = settled ? JSON.stringify(wanted) : "";

    const request = useEffectEvent(
        async (now: AdditionsState, all: Wanted[], signal: AbortSignal) => {
            for (const { line, moves } of all) {
                const missing = moves.filter(
                    (usi) => results.get(keyOf(line, usi))?.additions !== now,
                );
                if (missing.length === 0) continue;
                const onMove = (move: AheadMove) => {
                    if (signal.aborted) return;
                    setResults((old) => {
                        const next = new Map(old);
                        const [oldest] = next.keys();
                        if (next.size >= KEPT) next.delete(oldest);
                        return next.set(keyOf(line, move.usi), { move, additions: now });
                    });
                };
                try {
                    await book.ahead({ line, moves: missing }, onMove, signal);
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
    }, [asked, additions]);

    return (line, usi) => results.get(keyOf(line, usi))?.move;
}

/** 画面に出ている手順の、`ply` 手目の局面まで。 */
export function lineTo({ view, line }: Pick<BookViewer, "view" | "line">, ply: number): BookLine {
    const passed = line.slice(0, ply - line[0].ply + 1);
    return { ...view.line, moves: passed.flatMap(({ move }) => move ?? []) };
}

/** 1 つの局面の、見えている候補手の先。 */
export function useAhead(
    at: ViewerPosition,
    visible: readonly string[],
): (usi: string) => AheadMove | undefined {
    const viewer = useBookViewer();
    const line = lineTo(viewer, at.ply);
    // 移った局面が届くまで、`at` は前の局面のままのことがある。
    const isOnLine = viewer.line.at(at.ply - viewer.line[0].ply)?.sfen === at.sfen;
    const ahead = useAheads(isOnLine ? [{ line, moves: visible }] : []);
    return (usi) => (isOnLine ? ahead(line, usi) : undefined);
}
