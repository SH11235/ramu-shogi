import type { AdditionsState } from "@shogi/book-client";
import { useEffect, useEffectEvent, useState } from "react";
import { sfenAfter } from "../positions";
import { useBookViewer, type ViewerPosition } from "../viewer/context";

interface Landings {
    sfen: string;
    /** 足した手が変わったら調べ直すが、届くまでは前の結果を出しておく。 */
    additions: AdditionsState;
    values: ReadonlyMap<string, number | null>;
}

/**
 * 定跡に無い手 `usis` のうち、指すと別の手順の定跡の局面に戻る手の、そこでの評価値。
 * 足すと、読んだ値ではなくこの値になる。戻らない手と、まだ調べていない手は null。
 */
export function useLandings(at: ViewerPosition, usis: readonly string[]) {
    const { book, state } = useBookViewer();
    const { additions } = state;
    const [found, setFound] = useState<Landings | null>(null);
    const known = found?.sfen === at.sfen ? found : null;
    const missing = usis
        .filter((usi) => known?.additions !== additions || !known.values.has(usi))
        .join(" ");
    const look = useEffectEvent(async (moves: readonly string[], signal: AbortSignal) => {
        const values = await Promise.all(
            moves.map(async (usi) => {
                const next = await book.position(sfenAfter(at.position, usi), signal);
                return [usi, next.moves.at(0)?.value ?? null] as const;
            }),
        ).catch(() => null);
        if (!values || signal.aborted) return;
        setFound((old) => {
            const kept = old?.sfen === at.sfen && old.additions === additions ? old.values : [];
            return { sfen: at.sfen, additions, values: new Map([...kept, ...values]) };
        });
    });
    useEffect(() => {
        if (!missing) return;
        const controller = new AbortController();
        void look(missing.split(" "), controller.signal);
        return () => controller.abort();
    }, [missing]);
    return (usi: string) => known?.values.get(usi) ?? null;
}
