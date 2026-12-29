import type {
    AdditionsState,
    BookProgress,
    OpenBook,
    SimilarPosition,
    SimilarQuery,
} from "@shogi/book-client";
import { useEffect, useState } from "react";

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

interface Request {
    query: SimilarQuery;
    /** 札にしない局面。 */
    exclude: readonly string[];
}

interface SimilarOptions {
    /** 始めてよいか。 */
    ready: boolean;
    exclude?: readonly string[];
    /** やめてあるか。足した手が替わっても、もう一度頼まれるまで始めない。 */
    stopped: boolean;
    setStopped(stopped: boolean): void;
}

/** `query` に似た局面を近い順に探す。足した手が替わったら、探し直す。 */
export function useSimilar(
    book: Pick<OpenBook, "similar">,
    additions: AdditionsState,
    query: SimilarQuery,
    { ready, exclude = NONE, stopped, setStopped }: SimilarOptions,
): SimilarSearch {
    const [attempt, setAttempt] = useState(0);
    const [result, setResult] = useState<Result | null>(null);
    // もう一度始めるときは、やめるまでの札と進みを見せない。
    const [wasStopped, setWasStopped] = useState(stopped);
    if (stopped !== wasStopped) {
        setWasStopped(stopped);
        if (!stopped) setResult(null);
    }
    const text = ready ? JSON.stringify({ query, exclude } satisfies Request) : null;
    const key = `${attempt} ${text}`;

    useEffect(() => {
        if (!text || stopped) return;
        const controller = new AbortController();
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
    }, [book, additions, text, key, stopped]);

    // 前の局面の札を、次の局面のものとして見せない。
    const isCurrent = result?.key === key && result.additions === additions;
    const progress = isCurrent ? result : STARTED;
    return {
        ...progress,
        ...(stopped && { status: "stopped" }),
        stop: () => setStopped(true),
        retry() {
            setStopped(false);
            setAttempt((n) => n + 1);
        },
    };
}
