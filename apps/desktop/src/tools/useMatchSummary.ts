import { useEffect, useState } from "react";
import type { MatchSummary } from "./api";
import { type ToolsClient, useToolsRuntime } from "./client";
import { errorText } from "./errorText";
import { parseSelfplayAnalysis, type SelfplayAnalysis } from "./matchResult";

export interface MatchSummaryState {
    summary: MatchSummary | null;
    /** 結果の表に使える形だと確かめた集計。まだ無い・形が合わないときは null。 */
    analysis: SelfplayAnalysis | null;
    /** 集計は返ってきたが、表に使える形ではなかった (ツールの版が合わない)。 */
    shapeMismatch: boolean;
    /** 集計できる対局がまだ 1 局も無い (集計のツールは空の配列を出して失敗で終わる)。 */
    noGames: boolean;
    loading: boolean;
    error: string | null;
    refresh(): void;
}

const inFlight = new WeakMap<ToolsClient, Map<string, Promise<MatchSummary>>>();

/** 同じ集計の要求が重なったら 1 回にまとめる (StrictMode の 2 回の実行で、集計を 2 回走らせない)。 */
function requestSummary(client: ToolsClient, jobId: string, key: string): Promise<MatchSummary> {
    let pending = inFlight.get(client);
    if (!pending) {
        pending = new Map();
        inFlight.set(client, pending);
    }
    const existing = pending.get(key);
    if (existing) return existing;
    const requests = pending;
    const request = client.matchSummary(jobId).finally(() => requests.delete(key));
    requests.set(key, request);
    return request;
}

/**
 * 終わった対局評価のジョブの集計を読む。終わったジョブを開いたとき (開いている間に終わったとき) に
 * 自動で 1 回だけ集計し、あとは利用者が頼んだときだけ集計し直す。動いている間は集計しない。
 */
export function useMatchSummary(
    jobId: string,
    enabled: boolean,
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
        let current = true;
        setState((previous) => ({ ...previous, loading: true }));
        requestSummary(client, jobId, `${jobId}:${stateKey}:${round}`).then(
            (summary) => {
                if (current) setState({ summary, loading: false, error: null });
            },
            (error: unknown) => {
                if (current) {
                    setState((previous) => ({
                        summary: previous.summary,
                        loading: false,
                        error: errorText(error),
                    }));
                }
            },
        );
        return () => {
            current = false;
        };
    }, [client, jobId, enabled, stateKey, round]);

    const raw = state.summary?.analysis ?? null;
    const analysis = parseSelfplayAnalysis(raw);
    const noGames = Array.isArray(raw) && raw.length === 0;
    return {
        ...state,
        analysis,
        noGames,
        shapeMismatch: raw !== null && !noGames && analysis === null,
        refresh: () => setRound((value) => value + 1),
    };
}
