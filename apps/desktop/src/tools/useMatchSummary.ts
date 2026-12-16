import { useEffect, useState } from "react";
import { useToolsRuntime } from "./client";
import { errorDetail } from "./format";
import type { MatchSummary } from "./types";

/** 実行中の対局の集計を取り直す間隔。 */
const REFRESH_MS = 30_000;

export interface MatchSummaryState {
    summary: MatchSummary | null;
    loading: boolean;
    error: string | null;
    refresh(): void;
}

/**
 * 対局評価のジョブの集計を読む。開いたとき・状態が変わったとき (終わったとき) に 1 回読み、
 * 動いている間は間を置いて読み直す。読むだけの command なので、effect から呼んでよい。
 */
export function useMatchSummary(
    jobId: string,
    enabled: boolean,
    live: boolean,
    stateKey: string,
): MatchSummaryState {
    const { client } = useToolsRuntime();
    const [state, setState] = useState<{
        summary: MatchSummary | null;
        loading: boolean;
        error: string | null;
    }>({ summary: null, loading: false, error: null });
    const [round, setRound] = useState(0);

    useEffect(() => {
        if (!enabled) return;
        // 状態が変わったら (stateKey)、利用者が頼んだら (round) 読み直す。
        void stateKey;
        void round;
        let current = true;
        const load = () => {
            setState((previous) => ({ ...previous, loading: true }));
            client.tools_match_summary({ jobId }).then(
                (summary) => {
                    if (current) setState({ summary, loading: false, error: null });
                },
                (error: unknown) => {
                    if (current) {
                        setState((previous) => ({
                            summary: previous.summary,
                            loading: false,
                            error: errorDetail(error),
                        }));
                    }
                },
            );
        };
        load();
        const timer = live ? setInterval(load, REFRESH_MS) : null;
        return () => {
            current = false;
            if (timer !== null) clearInterval(timer);
        };
    }, [client, jobId, enabled, live, stateKey, round]);

    return { ...state, refresh: () => setRound((value) => value + 1) };
}
