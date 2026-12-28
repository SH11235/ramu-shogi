import type { AdditionsState, AheadMove, BookLine } from "@shogi/book-client";
import { useEffect, useEffectEvent, useRef } from "react";
import { type BookViewer, useBookViewer, type ViewerPosition } from "../viewer/context";
import { createShared } from "./createShared";

interface Result {
    move: AheadMove;
    /** 調べたときの足した手。変わったら調べ直すが、届くまでは前の結果を出しておく。 */
    additions: AdditionsState;
}

/** 覚えておく手の数。戻って来たときに、すぐ出せるようにする。 */
const KEPT = 2000;
const useResults = createShared<ReadonlyMap<string, Result>>(new Map());
/** 前の局面にいたのがこれより短ければ、キーを押し続けるなどして通り過ぎている。 */
const PASSING_MS = 150;
/** 通り過ぎている間は、止まったとみなすまで先を調べない。大きい定跡では、通る局面ごとに何百回も読む。 */
const STOPPED_MS = 120;
/** 手順の前の局面へ戻るかは来た道で変わるので、局面でなく手順ごとに覚える。 */
export const aheadKey = ({ start, moves }: BookLine, usi: string) =>
    [start, ...moves, usi].join(" ");

/** 画面に出ている手順の、`ply` 手目の局面まで。 */
export function lineTo({ view, line }: Pick<BookViewer, "view" | "line">, ply: number): BookLine {
    const passed = line.slice(0, ply - line[0].ply + 1);
    return { ...view.line, moves: passed.flatMap(({ move }) => move ?? []) };
}

/** `at` までの手順。移った局面が届くまで `at` は前の局面のままのことがあり、手順の上に無ければ null。 */
export function linePassing(viewer: BookViewer, at: ViewerPosition): BookLine | null {
    const { line } = viewer;
    return line.at(at.ply - line[0].ply)?.sfen === at.sfen ? lineTo(viewer, at.ply) : null;
}

/**
 * 1 つの局面の、見えている候補手の先。頼まれた順に調べ、頼むものが替わったら止める。`late` なら、次の手の表が頼んだ
 * 後に頼む。
 */
export function useAhead(
    at: ViewerPosition,
    visible: readonly string[],
    late = false,
): (usi: string) => AheadMove | undefined {
    const viewer = useBookViewer();
    const { book, state, settled } = viewer;
    const { additions } = state;
    const [results, setResults] = useResults(book);
    const line = linePassing(viewer, at);
    const asked =
        settled && line && visible.length > 0 ? JSON.stringify({ line, moves: visible }) : "";

    const request = useEffectEvent(
        async (now: AdditionsState, line: BookLine, moves: string[], signal: AbortSignal) => {
            const missing = moves.filter(
                (usi) => results.get(aheadKey(line, usi))?.additions !== now,
            );
            if (missing.length === 0) return;
            const onMove = (move: AheadMove) => {
                if (signal.aborted) return;
                setResults((old) => {
                    const next = new Map(old);
                    const [oldest] = next.keys();
                    if (next.size >= KEPT) next.delete(oldest);
                    return next.set(aheadKey(line, move.usi), { move, additions: now });
                });
            };
            try {
                await book.ahead({ line, moves: missing }, onMove, signal);
            } catch {
                // 先が出なくても候補手は使える。読めなくなったことは手順の側が知らせる。
            }
        },
    );
    const reached = useRef({ key: "", time: Number.NEGATIVE_INFINITY, passing: false });
    useEffect(() => {
        if (!asked) return;
        const controller = new AbortController();
        const { line, moves } = JSON.parse(asked);
        const key = JSON.stringify(line);
        const time = performance.now();
        if (reached.current.key !== key) {
            reached.current = { key, time, passing: time - reached.current.time < PASSING_MS };
        }
        const start = () => void request(additions, line, moves, controller.signal);
        let timer: ReturnType<typeof setTimeout> | undefined;
        if (late || reached.current.passing) timer = setTimeout(start, STOPPED_MS);
        else start();
        return () => {
            clearTimeout(timer);
            controller.abort();
        };
    }, [asked, additions, late]);

    return (usi) => (line ? results.get(aheadKey(line, usi))?.move : undefined);
}
