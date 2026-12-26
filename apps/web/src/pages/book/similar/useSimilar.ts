import type { OpenBook, SimilarPosition, SimilarQuery } from "@shogi/book-client";
import { useEffect, useState } from "react";

/** 札の数。 */
const SHOWN = 3;
const NONE: readonly string[] = [];

export interface SimilarSearch {
    /** 届いた順。渡したものは後から変わらない。 */
    found: SimilarPosition[];
    status: "searching" | "done" | "failed";
    retry(): void;
}

interface Result {
    /** どの局面の、何度目の探しか。 */
    key: string;
    found: SimilarPosition[];
    status: "searching" | "done" | "failed";
}

interface Request {
    query: SimilarQuery;
    /** 札にしない局面。 */
    exclude: readonly string[];
}

/** 似た局面を近い順に探す。`query` が null の間は探さない。 */
export function useSimilar(
    book: Pick<OpenBook, "similar">,
    query: SimilarQuery | null,
    exclude = NONE,
): SimilarSearch {
    const [attempt, setAttempt] = useState(0);
    const [result, setResult] = useState<Result | null>(null);
    const text = query && JSON.stringify({ query, exclude } satisfies Request);
    const key = `${attempt} ${text}`;

    useEffect(() => {
        if (!text) return;
        const controller = new AbortController();
        const { signal } = controller;
        const { query, exclude }: Request = JSON.parse(text);
        let found: SimilarPosition[] = [];
        const update = (status: Result["status"]) => {
            if (!signal.aborted) setResult({ key, found, status });
        };
        const onFound = (position: SimilarPosition) => {
            if (signal.aborted || exclude.includes(position.sfen)) return;
            found = [...found, position];
            const full = found.length === SHOWN;
            update(full ? "done" : "searching");
            if (full) controller.abort();
        };
        // 除く分だけ多く頼み、そろったところで止める。
        const count = SHOWN + exclude.length;
        book.similar(query, onFound, { count, signal }).then(
            () => update("done"),
            () => update("failed"),
        );
        return () => controller.abort();
    }, [book, text, key]);

    // 前の局面の札を、次の局面のものとして見せない。
    const { found, status } =
        result?.key === key ? result : { found: [], status: "searching" as const };
    return { found, status, retry: () => setAttempt((n) => n + 1) };
}
