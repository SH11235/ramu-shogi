import type { AddedGroup, ExportEstimate, OpenBook } from "@shogi/book-client";
import { useEffect, useState } from "react";
import { blockedFailure, type ExportFailure, failureOf } from "./failure";

interface Estimated {
    key: string;
    estimate: ExportEstimate | null;
    failure: ExportFailure | null;
}

/** 書き出しの見込み。足した手が変わるたびに取り直し、待っている間は null。 */
export function useEstimate(book: OpenBook, groups: readonly AddedGroup[]): Estimated | null {
    const key = groups.map(({ id }) => id).join(" ");
    const [found, setFound] = useState<Estimated | null>(null);
    useEffect(() => {
        const controller = new AbortController();
        const { signal } = controller;
        book.estimateExport(signal).then(
            (estimate) => {
                if (signal.aborted) return;
                setFound({ key, estimate, failure: blockedFailure(estimate) });
            },
            async (error: unknown) => {
                if (signal.aborted) return;
                const failure = await failureOf(error);
                if (signal.aborted) return;
                // 見込みが出せないだけなら、書き出しは試せる。
                const fatal = failure.code !== "crashed" && failure.code !== "badRequest";
                setFound({ key, estimate: null, failure: fatal ? failure : null });
            },
        );
        return () => controller.abort();
    }, [book, key]);
    return found?.key === key ? found : null;
}
