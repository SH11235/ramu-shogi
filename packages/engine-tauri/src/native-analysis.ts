import type {
    AnalysisBudget,
    AnalysisClient,
    AnalysisFinished,
    EngineEvent,
    EngineInfoEvent,
} from "@shogi/engine-client";
import { Channel } from "@tauri-apps/api/core";
import { normalizeEngineEvent } from "./engine-event";

type Message =
    | { type: "info"; value: EngineEvent }
    | { type: "finished"; value: AnalysisFinished }
    | { type: "error"; value: string };

export function createNativeAnalysis(
    invoke: <T>(operation: string, args?: Record<string, unknown>) => Promise<T>,
    available: () => boolean,
): AnalysisClient {
    let generation = 0;

    const run = async (
        resume: boolean,
        sessionId: string,
        budget: AnalysisBudget,
        onInfo: (info: EngineInfoEvent) => void,
    ) => {
        const token = ++generation;
        let resolve!: (value: AnalysisFinished) => void;
        let reject!: (reason: Error) => void;
        const finished = new Promise<AnalysisFinished>((yes, no) => {
            resolve = yes;
            reject = no;
        });
        // ネイティブ側は開始応答が届く前に終了することがある。
        void finished.catch(() => undefined);
        const events = new Channel<Message>((message) => {
            if (message.type === "finished") resolve(message.value);
            else if (message.type === "error") reject(new Error(message.value));
            else if (generation === token) {
                const event = normalizeEngineEvent(message.value);
                if (event.type === "info") onInfo(event);
            }
        });
        const runId = await invoke<number>("analysis_start", {
            sessionId,
            resume,
            budget,
            events,
        }).catch((error: unknown) => {
            if (
                resume &&
                (error === "Analysis session is no longer available" ||
                    error === "EvaluationChanged" ||
                    error === "GenerationExhausted")
            ) {
                throw new DOMException(
                    "解析に使っていた評価関数または探索状態が変わりました",
                    "InvalidStateError",
                );
            }
            throw error;
        });
        return {
            sessionId,
            runId,
            finished,
            pause: async () => {
                await invoke("analysis_pause", { sessionId, runId });
                return finished;
            },
        };
    };

    return {
        available,
        start: (id, budget, onInfo) => run(false, id, budget, onInfo),
        resume: (id, budget, onInfo) => run(true, id, budget, onInfo),
        release: async () => {
            generation++;
            await invoke("analysis_release");
        },
    };
}
