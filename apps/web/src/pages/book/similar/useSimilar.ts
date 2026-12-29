import type {
    AdditionsState,
    BookProgress,
    OpenBook,
    SimilarPosition,
    SimilarQuery,
} from "@shogi/book-client";
import { useEffect, useRef, useState } from "react";

/** 札の数。 */
export const SHOWN = 3;
/** これより長くかかる探しにだけ、進みと、やめるボタンを出す。短い探しで出すと、ちらつく。 */
const SLOW_MS = 2000;
const NONE: readonly string[] = [];

interface Progress {
    /** 届いた順。渡したものは後から変わらない。 */
    found: SimilarPosition[];
    status: "searching" | "done" | "failed" | "stopped";
    /** 長くかかっているか。 */
    slow: boolean;
    /** 済んだ割合。全体の量が分からない間は null。 */
    percent: number | null;
}

export interface SimilarSearch extends Progress {
    stop(): void;
    /** 初めから探し直す。 */
    retry(): void;
}

interface Result extends Progress {
    /** どの局面の、何度目の探しか。 */
    key: string;
    additions: AdditionsState;
}

const STARTED: Progress = { found: [], status: "searching", slow: false, percent: null };
const STOPPED: Progress = { ...STARTED, status: "stopped" };

interface Request {
    query: SimilarQuery;
    /** 札にしない局面。 */
    exclude: readonly string[];
}

/** 似た局面を近い順に探す。`query` が null の間は探さない。足した手が替わったら、探し直す。 */
export function useSimilar(
    book: Pick<OpenBook, "similar">,
    additions: AdditionsState,
    query: SimilarQuery | null,
    exclude = NONE,
): SimilarSearch {
    const [attempt, setAttempt] = useState(0);
    const [result, setResult] = useState<Result | null>(null);
    const running = useRef<AbortController>(null);
    const text = query && JSON.stringify({ query, exclude } satisfies Request);
    const key = `${attempt} ${text}`;
    // 前の局面の札を、次の局面のものとして見せない。
    const last = result?.key === key ? result : null;
    const current = last?.additions === additions ? last : null;
    // やめた探しは、足した手が替わっても、もう一度頼まれるまで始めない。
    const isStopped = last?.status === "stopped";

    useEffect(() => {
        if (!text || isStopped) return;
        const controller = new AbortController();
        running.current = controller;
        const { signal } = controller;
        const { query, exclude }: Request = JSON.parse(text);
        const started = performance.now();
        let latest = STARTED;
        const update = (change: Partial<Progress>) => {
            if (signal.aborted) return;
            latest = { ...latest, ...change };
            setResult({ ...latest, key, additions });
        };
        // 近さと、言葉にした違いの数は、順がずれることがある。長くかかって札を見せた後は、動かさない。
        const finish = (found = latest.found) =>
            update({
                found: latest.slow ? found : [...found].sort((a, b) => a.changes - b.changes),
                status: "done",
            });
        const onFound = (position: SimilarPosition) => {
            if (signal.aborted || exclude.includes(position.sfen)) return;
            const found = [...latest.found, position];
            if (found.length < SHOWN) return update({ found });
            finish(found);
            controller.abort();
        };
        const onProgress = ({ done, total }: BookProgress) => {
            if (performance.now() - started < SLOW_MS) return;
            update({ slow: true, percent: total > 0 ? Math.floor((100 * done) / total) : null });
        };
        // 除く分だけ多く頼み、そろったところで止める。
        const count = SHOWN + exclude.length;
        book.similar(query, onFound, { count, signal, onProgress }).then(
            () => finish(),
            () => update({ status: "failed" }),
        );
        return () => controller.abort();
    }, [book, additions, text, key, isStopped]);

    const progress = current ?? (isStopped ? STOPPED : STARTED);
    return {
        ...progress,
        stop() {
            running.current?.abort();
            setResult({ ...progress, key, additions, status: "stopped" });
        },
        retry: () => setAttempt((n) => n + 1),
    };
}
