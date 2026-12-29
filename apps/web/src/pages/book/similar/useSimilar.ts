import type {
    AdditionsState,
    BookProgress,
    OpenBook,
    SimilarPosition,
    SimilarQuery,
} from "@shogi/book-client";
import { useEffect, useState } from "react";
import { createKept } from "./kept";

/** 札の数。 */
export const SHOWN = 3;
/** これより長くかかる探しにだけ、進みと、やめるボタンを出す。短い探しで出すと、ちらつく。 */
export const SLOW_MS = 2000;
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

/** 探しごとの、最後の進み。 */
const kept = createKept<Progress>();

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
    const text = ready ? JSON.stringify({ query, exclude } satisfies Request) : null;
    const key = `${attempt} ${text}`;
    // 終える前に離れた探しは、戻ると初めから探し直す。そのときの札と進みを見せない。
    const run = stopped ? null : key;
    const [lastRun, setLastRun] = useState(run);
    if (run !== lastRun) {
        setLastRun(run);
        if (run !== null) setResult(null);
    }

    useEffect(() => {
        if (!text || stopped || kept.get(book, additions, text)?.status === "done") return;
        const controller = new AbortController();
        const { signal } = controller;
        const { query, exclude }: Request = JSON.parse(text);
        let latest = STARTED;
        const update = (change: Partial<Progress>) => {
            if (signal.aborted) return;
            latest = { ...latest, ...change };
            kept.set(book, additions, text, latest);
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
            const percent = total > 0 ? Math.floor((100 * done) / total) : null;
            if (latest.slow) update({ percent });
            else latest = { ...latest, percent };
        };
        // 索引を作っている間は進みが届かないので、時間で測る。
        const timer = setTimeout(() => update({ slow: true }), SLOW_MS);
        signal.addEventListener("abort", () => clearTimeout(timer));
        // 除く分だけ多く頼み、そろったところで止める。
        const count = SHOWN + exclude.length;
        book.similar(query, onFound, { count, signal, onProgress })
            .then(
                () => finish(),
                () => update({ status: "failed" }),
            )
            .finally(() => clearTimeout(timer));
        return () => controller.abort();
    }, [book, additions, text, key, stopped]);

    // 前の局面の札を、次の局面のものとして見せない。
    const isCurrent = result?.key === key && result.additions === additions;
    const before = text ? kept.get(book, additions, text) : undefined;
    const progress = isCurrent
        ? result
        : before && (stopped || before.status === "done")
          ? before
          : STARTED;
    return {
        ...progress,
        ...(stopped && progress.status !== "done" && { status: "stopped" }),
        stop: () => setStopped(true),
        retry() {
            setStopped(false);
            setAttempt((n) => n + 1);
        },
    };
}
