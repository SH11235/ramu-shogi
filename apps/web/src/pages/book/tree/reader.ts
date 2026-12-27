import type { AdditionsState, BookPosition, OpenBook } from "@shogi/book-client";
import { useEffect, useRef, useState } from "react";

/** 同時に読む局面の数。手順や候補手の読み込みを待たせない。 */
const AT_ONCE = 4;
/** 覚えておく局面の数。 */
const KEEP = 2000;

type Position = OpenBook["position"];

/** 局面を、頼まれた順に少しずつ読む。 */
export function createTreeReader(position: Position, onRead: (found: BookPosition) => void) {
    const running = new Map<string, AbortController>();
    /** 読めなかった局面。頼まれるたびに読み直さない。 */
    const failed = new Set<string>();
    let queue: string[] = [];

    function next() {
        while (running.size < AT_ONCE) {
            const sfen = queue.shift();
            if (sfen === undefined) return;
            const controller = new AbortController();
            const { signal } = controller;
            running.set(sfen, controller);
            position(sfen, signal)
                .then(
                    (found) => {
                        if (!signal.aborted) onRead(found);
                    },
                    () => {
                        if (!signal.aborted) failed.add(sfen);
                    },
                )
                .finally(() => {
                    if (signal.aborted) return;
                    running.delete(sfen);
                    next();
                });
        }
    }
    return {
        /** 頼む局面を入れ替える。もう頼まれていない読み込みはやめる。 */
        want(sfens: readonly string[]) {
            for (const [sfen, controller] of running) {
                if (sfens.includes(sfen)) continue;
                running.delete(sfen);
                controller.abort();
            }
            queue = sfens.filter((sfen) => !running.has(sfen) && !failed.has(sfen));
            next();
        },
        /** 読みかけの分だけを終わらせる。 */
        hold() {
            queue = [];
        },
    };
}

export type TreeReads = ReadonlyMap<string, BookPosition>;
const NONE: TreeReads = new Map();

/** 手順の外の局面。足した手が変わると、値が替わりうるので読み直す。 */
export function useTreeReads(book: OpenBook, additions: AdditionsState) {
    const [reads, setReads] = useState({ of: additions, found: NONE });
    const reader = useRef<ReturnType<typeof createTreeReader>>(null);
    const wanted = useRef<readonly string[]>([]);
    useEffect(() => {
        const made = createTreeReader(
            (sfen, signal) => book.position(sfen, signal),
            (read) =>
                setReads(({ of, found }) => ({
                    of: additions,
                    found: new Map([
                        ...(of === additions ? [...found].slice(1 - KEEP) : []),
                        [read.sfen, read],
                    ]),
                })),
        );
        reader.current = made;
        made.want(wanted.current);
        return () => made.want([]);
    }, [book, additions]);
    /** 読む局面を入れ替える。null の間は、新しく読み始めない。 */
    const [request] = useState(() => (sfens: readonly string[] | null) => {
        wanted.current = sfens ?? [];
        if (sfens) reader.current?.want(sfens);
        else reader.current?.hold();
    });
    return { reads: reads.of === additions ? reads.found : NONE, request };
}
