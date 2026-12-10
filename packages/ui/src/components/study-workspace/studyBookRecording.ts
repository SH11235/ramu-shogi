import {
    createStudyAnalysisCollector,
    type StudyBookReading,
    type StudyLayerRef,
    type StudyPlayer,
    studyBookScore,
} from "@shogi/app-core";
import type { EngineClient, EngineInfoEvent } from "@shogi/engine-client";
import { t } from "@shogi/i18n";
import { formatEngineOperationError } from "../engineOperationMessage";
import { readStoredValue } from "../shogi-match/hooks/useLocalStorage";
import { studyErrorText } from "./studyErrorText";

export const STUDY_BOOK_ENABLED = "shogi:studyBookRecording";

const applied = new WeakMap<EngineClient, Record<string, string>>();
export function trackStudyEngine(client: EngineClient): EngineClient {
    const options: Record<string, string> = {};
    const wrapped: EngineClient = {
        ...client,
        async init(settings) {
            await client.init(settings);
            for (const key of Object.keys(options)) delete options[key];
        },
        async setOption(name, value) {
            await client.setOption(name, value);
            options[name] = String(value);
        },
    };
    applied.set(wrapped, options);
    return wrapped;
}

export interface BookRun {
    push(info: EngineInfoEvent): void;
    finish(
        completion: "completed" | "aborted",
        bestmove?: string,
        totals?: { nodes: number; timeMs: number },
    ): void;
}

export type StartBookRun = (
    client: EngineClient,
    layer: StudyLayerRef,
    node: string,
    side: StudyPlayer,
    time: number | null,
) => BookRun | undefined;

export function studyBookRecorder(
    save: ((reading: StudyBookReading, runId: string) => Promise<void>) | undefined,
    onError: (text: string) => void,
    onWrite?: (write: Promise<void>) => void,
    reported = new Set<string>(),
): StartBookRun {
    return (client, layer, node, sideToMove, time) => {
        if (!save || !readStoredValue(STUDY_BOOK_ENABLED, false)) return;
        const { spec, runtime } = layer;
        const runId = crypto.randomUUID();
        const collect = createStudyAnalysisCollector({
            runId,
            sideToMove,
            fullPv: true,
        });
        const sent = { ...applied.get(client) };
        const actualThreads = client.getThreadInfo?.().activeThreads;
        const resolveCondition = async (): Promise<StudyBookReading["condition"]> => {
            const meta = await client.getBookEngineInfo?.();
            if (!meta) throw new Error(t("study.bookRecording.engineIdentityError"));
            const options = { ...sent, ...meta.options };
            if (runtime.request.kind === "wasm" && actualThreads)
                options.Threads = String(actualThreads);
            if (runtime.request.kind === "external" && !meta.evalSha256)
                throw new Error(t("study.bookRecording.externalEvaluationError"));
            const values = { ...meta.defaults, ...options };
            const number = (name: string) => {
                const text = values[name];
                if (!text?.trim() || !Number.isInteger(Number(text)))
                    throw new Error(t("study.bookRecording.effectiveOptionError", { name }));
                return Number(text);
            };
            return {
                engine: {
                    kind: runtime.request.kind,
                    name: meta.name ?? runtime.engineName,
                    version: meta.version ?? runtime.request.build,
                    sha256: meta.sha256,
                },
                eval_sha256: meta.evalSha256 ?? spec.evaluation.nnueSha256,
                usi_options: options,
                stop: runtime.nodesLimit === null ? "time" : "nodes",
                nodes_limit: runtime.nodesLimit,
                time_limit_ms: runtime.nodesLimit === null ? time : null,
                multipv: runtime.request.kind === "external" ? 0 : number("MultiPV"),
                threads: number("Threads"),
                hash_mb: number("USI_Hash"),
                draw_value_black: number("DrawValueBlack"),
                draw_value_white: number("DrawValueWhite"),
            };
        };
        const condition = resolveCondition().catch((error) => {
            const key = JSON.stringify([spec.engine, String(error)]);
            if (!reported.has(key)) {
                reported.add(key);
                onError(
                    t("study.bookRecording.conditionsError", {
                        detail: formatEngineOperationError(error),
                    }),
                );
            }
            return null;
        });
        let nodes = 0,
            timeMs = 0,
            depth = 0,
            seldepth = 0;
        let observedMultiPv = 0;
        let terminal = false;
        let pending = Promise.resolve();
        return {
            push(info) {
                if (info.scoreMate === 0) terminal = true;
                if (info.multipv !== undefined || info.pv?.length) {
                    observedMultiPv = Math.max(observedMultiPv, info.multipv ?? 1);
                }
                collect.push(info);
                nodes = info.nodes ?? nodes;
                timeMs = info.timeMs ?? timeMs;
                depth = info.depth ?? depth;
                seldepth = info.seldepth ?? seldepth;
            },
            finish(completion, bestmove, totals) {
                if (terminal || !readStoredValue(STUDY_BOOK_ENABLED, false)) return;
                const result = collect.finish(completion);
                const readAt = new Date().toISOString();
                const externalMultiPv =
                    runtime.request.kind === "external" ? observedMultiPv : null;
                if (externalMultiPv === 0) return;
                const measured = {
                    nodes: totals?.nodes ?? nodes,
                    time_ms: totals?.timeMs ?? timeMs,
                    depth,
                    seldepth,
                };
                const persist = async () => {
                    const captured = await condition;
                    if (!captured || !readStoredValue(STUDY_BOOK_ENABLED, false)) return;
                    await save(
                        {
                            node,
                            read_at: readAt,
                            condition: {
                                ...captured,
                                multipv: externalMultiPv ?? captured.multipv,
                            },
                            result: {
                                completion,
                                ...measured,
                                bestmove: bestmove ?? null,
                                multipv: (result?.candidates ?? []).flatMap((c) => {
                                    const score = studyBookScore(c.score);
                                    const move = c.pv[0];
                                    return move && score
                                        ? [{ move, score, depth: c.depth, pv: c.pv }]
                                        : [];
                                }),
                            },
                        },
                        runId,
                    );
                };
                pending = pending
                    .then(persist)
                    .catch((error) =>
                        onError(
                            t("study.bookRecording.saveError", { detail: studyErrorText(error) }),
                        ),
                    );
                onWrite?.(pending);
            },
        };
    };
}
