import type { AdditionsState, AheadMove, BookLine, LinePosition } from "@shogi/book-client";
import { useEffect, useEffectEvent, useState } from "react";
import { EXTEND } from "../useBookLine";
import { useBookViewer, type ViewerPosition } from "../viewer/context";

interface Result {
    move: AheadMove;
    /** 調べたときの足した手。変わったら調べ直すが、届くまでは前の結果を出しておく。 */
    additions: AdditionsState;
}

/** 先を調べる手と、それを指す局面。 */
interface Wanted extends Pick<ViewerPosition, "ply"> {
    sfen: string | undefined;
    moves: readonly string[];
}

const NONE: ReadonlyMap<string, Result> = new Map();
const keyOf = (sfen: string, usi: string) => `${sfen} ${usi}`;

/** 画面に出ている手順。延ばした先も含む。 */
function useShownLine(): BookLine {
    const { view, line } = useBookViewer();
    return { ...view.line, moves: line.flatMap(({ move }) => move ?? []) };
}

/**
 * 候補手の先。頼まれた順に調べ、頼むものが替わったら止める。`base` の先の局面に着く手は、合流にする。
 * 省くと、画面に出ている手順。null の間は調べない。
 */
export function useAheads(
    wanted: readonly Wanted[],
    base?: BookLine | null,
): (sfen: string, usi: string) => AheadMove | undefined {
    const { book, state, settled } = useBookViewer();
    const { additions } = state;
    const shown = useShownLine();
    const line = base === undefined ? shown : base;
    // 合流するかは手順によって変わるので、同じ局面でも手順が替わったら調べ直す。
    const on = line && `${line.start} ${line.moves.join(" ")}`;
    const [found, setFound] = useState<{ on: string | null; results: typeof NONE }>({
        on: null,
        results: NONE,
    });
    const results = on !== null && found.on === on ? found.results : NONE;
    const asked =
        settled && line
            ? JSON.stringify(wanted.map(({ ply, sfen, moves }) => ({ ply, sfen, moves })))
            : "";

    const request = useEffectEvent(
        async (now: AdditionsState, all: Wanted[], signal: AbortSignal) => {
            for (const { ply, sfen, moves } of all) {
                if (!sfen || !line) continue;
                const missing = moves.filter(
                    (usi) => results.get(keyOf(sfen, usi))?.additions !== now,
                );
                if (missing.length === 0) continue;
                const onMove = (move: AheadMove) => {
                    if (signal.aborted) return;
                    setFound((old) => {
                        const next = new Map(old.on === on ? old.results : NONE);
                        return {
                            on,
                            results: next.set(keyOf(sfen, move.usi), { move, additions: now }),
                        };
                    });
                };
                try {
                    await book.ahead({ sfen, moves: missing, line, ply }, onMove, signal);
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

    return (sfen, usi) => results.get(keyOf(sfen, usi))?.move;
}

/** 手順の局面のうち、合流した先が定跡にあるかを見るのに使う分。 */
export type BasePosition = Pick<LinePosition, "ply" | "sfen" | "known">;

/**
 * `at` までの手順を、1 位の手で延ばしたもの。先へ進んで戻っても同じ手順になるので、
 * 候補手の「何手目に合流」が、直前に見ていた手で替わらない。まだ引いていなければ null。
 */
function useBestLine(at: ViewerPosition) {
    const { book, state, line } = useBookViewer();
    const { additions } = state;
    const shown = useShownLine();
    const index = at.ply - shown.startPly;
    const isHere = line.at(index)?.sfen === at.sfen;
    // まだ先へ進んでいなければ、画面に出ている手順がそれに当たる。
    const wanted = isHere && line.at(index + 1)?.passed ? shown.moves.slice(0, index) : null;
    const key = wanted && `${shown.start} ${wanted.join(" ")}`;
    const [found, setFound] = useState<{
        key: string;
        additions: AdditionsState;
        positions: readonly BasePosition[];
        moves: string[];
    } | null>(null);
    const fetch = useEffectEvent(async (on: string, signal: AbortSignal) => {
        const request = { ...shown, moves: wanted ?? [] };
        const result = await book.line(request, { extend: EXTEND, signal }).catch(() => null);
        if (!result || signal.aborted) return;
        const { positions } = result;
        setFound({
            key: on,
            additions,
            positions,
            moves: positions.flatMap(({ move }) => move ?? []),
        });
    });
    const isMissing = key !== null && (found?.key !== key || found.additions !== additions);
    useEffect(() => {
        if (!isMissing || key === null) return;
        const controller = new AbortController();
        void fetch(key, controller.signal);
        return () => controller.abort();
    }, [isMissing, key, additions]);

    if (!isHere) return null;
    if (key === null) return { line: shown, positions: line as readonly BasePosition[] };
    if (found?.key !== key) return null;
    return { line: { ...shown, moves: found.moves }, positions: found.positions };
}

export interface Aheads {
    of: (usi: string) => AheadMove | undefined;
    /** 合流を見つけるのに使った手順。 */
    base: readonly BasePosition[];
}

/** 1 つの局面の、見えている候補手の先。 */
export function useAhead(at: ViewerPosition, visible: readonly string[]): Aheads {
    const best = useBestLine(at);
    const { ply, sfen } = at;
    const ahead = useAheads([{ ply, sfen, moves: visible }], best?.line ?? null);
    return { of: (usi) => ahead(sfen, usi), base: best?.positions ?? [] };
}
