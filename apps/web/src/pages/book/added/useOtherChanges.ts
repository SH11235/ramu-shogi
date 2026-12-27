import type { AdditionsState, BookLine, OpenBook } from "@shogi/book-client";
import { useEffect, useState } from "react";
import type { AddedMove } from "./entries";

const NONE: AddedMove[] = [];

const startsWith = (line: BookLine, short: BookLine) =>
    line.start === short.start &&
    line.startPly === short.startPly &&
    short.moves.every((move, i) => move === line.moves[i]);

/** 足した手までの手順。ほかの手順の途中にあるものは省く。 */
function waysOf({ groups }: AdditionsState): BookLine[] {
    const lines = groups.flatMap(({ line, used }) => (line && used.includes(true) ? [line] : []));
    const longest = [...lines].sort((a, b) => b.moves.length - a.moves.length);
    return longest.filter(
        (line, i) => !longest.slice(0, i).some((longer) => startsWith(longer, line)),
    );
}

async function changedOn(book: OpenBook, way: BookLine, signal: AbortSignal) {
    const { positions } = await book.line(way, { signal });
    return positions.flatMap(({ sfen, ply, moves }, i): AddedMove[] => {
        const usi = way.moves[i];
        const move = moves.find((move) => move.usi === usi);
        // 利用者が替えた値は、替えた値の一覧にある。
        if (move?.before === undefined || move.origin !== "book") return [];
        const { value, before } = move;
        return [
            {
                // 先から決まった値なので、読んだ深さは無い。
                step: { sfen, ply, usi, value, depth: 0 },
                status: { connected: true, known: true, value, before: { value: before } },
                line: { ...way, moves: way.moves.slice(0, i) },
            },
        ];
    });
}

const change = ({ status }: AddedMove) =>
    Math.abs((status?.value ?? 0) - (status?.before?.value ?? 0));

/** 足した手までの手順にある元の定跡の手のうち、足した手につられて値が変わったもの。変わり方の大きい順。 */
export function useOtherChanges(book: OpenBook, additions: AdditionsState): AddedMove[] {
    const [found, setFound] = useState(NONE);
    useEffect(() => {
        if (additions.values === "pending") return;
        const controller = new AbortController();
        const { signal } = controller;
        async function search() {
            const changed = new Map<string, AddedMove>();
            for (const way of additions.values === "ready" ? waysOf(additions) : []) {
                for (const move of await changedOn(book, way, signal)) {
                    changed.set(`${move.step.sfen} ${move.step.usi}`, move);
                }
            }
            if (signal.aborted) return;
            setFound(
                [...changed.values()].sort(
                    (a, b) => change(b) - change(a) || b.step.ply - a.step.ply,
                ),
            );
        }
        search().catch(() => {
            // 定跡を読めなくなったことは、いまの手順の側が知らせる。
            if (!signal.aborted) setFound(NONE);
        });
        return () => controller.abort();
    }, [book, additions]);
    return found;
}
