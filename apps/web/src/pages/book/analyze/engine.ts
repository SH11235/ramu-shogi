import type {
    AnalysisBudget,
    AnalysisClient,
    AnalysisFinished,
    AnalysisRun,
    EngineClient,
    EngineInfoEvent,
} from "@shogi/engine-client";

/** 止めるまで続く 1 回の探索の長さ。 */
const UNBOUNDED_MS = 24 * 60 * 60 * 1000;

const finishedOf = (sessionId: string, reason: AnalysisFinished["reason"]): AnalysisFinished => ({
    sessionId,
    runId: 0,
    reason,
    resumable: false,
    completedDepth: 0,
    nodes: 0,
    timeMs: 0,
    totalNodes: 0,
    totalTimeMs: 0,
    workerDepths: [],
});

async function startSearch(
    client: EngineClient,
    sessionId: string,
    onInfo: (info: EngineInfoEvent) => void,
): Promise<AnalysisRun> {
    let settle = (_finished: AnalysisFinished) => {};
    let fail = (_error: Error) => {};
    const finished = new Promise<AnalysisFinished>((resolve, reject) => {
        settle = resolve;
        fail = reject;
    });
    const unsubscribe = client.subscribe((event) => {
        if (event.type === "info") return onInfo(event);
        if (event.type === "error" && event.severity === "warning") return;
        unsubscribe();
        if (event.type === "error") fail(new Error(event.message));
        else settle(finishedOf(sessionId, "depthReached"));
    });
    const handle = await client.search({ limits: { movetimeMs: UNBOUNDED_MS } });
    return {
        sessionId,
        runId: 0,
        finished,
        async pause() {
            unsubscribe();
            await handle.cancel();
            settle(finishedOf(sessionId, "paused"));
            return finished;
        },
    };
}

/** 続きから読める解析が使えないブラウザ (共有メモリが無い) では、普通の探索を同じ形で使う。 */
export function withAnalysis(client: EngineClient): EngineClient {
    const native = () => (client.analysis?.available() ? client.analysis : null);
    const begin =
        (kind: "start" | "resume"): AnalysisClient["start"] =>
        (sessionId: string, budget: AnalysisBudget, onInfo) =>
            native()?.[kind](sessionId, budget, onInfo) ?? startSearch(client, sessionId, onInfo);
    return {
        ...client,
        analysis: {
            available: () => true,
            start: begin("start"),
            resume: begin("resume"),
            release: async () => native()?.release(),
        },
    };
}
