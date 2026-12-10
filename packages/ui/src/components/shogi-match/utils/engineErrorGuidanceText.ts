import type { EngineErrorGuidanceKind } from "@shogi/engine-client";
import { type SimpleMessageId, t } from "@shogi/i18n";

interface GuidanceMessages {
    message: SimpleMessageId;
    causes: readonly SimpleMessageId[];
    solutions: readonly SimpleMessageId[];
}

const GUIDANCE = {
    networkError: {
        message: "engineError.networkError.message",
        causes: ["engineError.networkError.cause1", "engineError.networkError.cause2"],
        solutions: ["engineError.networkError.solution1", "engineError.networkError.solution2"],
    },
    memoryError: {
        message: "engineError.memoryError.message",
        causes: ["engineError.memoryError.cause1", "engineError.memoryError.cause2"],
        solutions: ["engineError.memoryError.solution1", "engineError.memoryError.solution2"],
    },
    workerSpawnError: {
        message: "engineError.workerSpawnError.message",
        causes: ["engineError.workerSpawnError.cause1", "engineError.workerSpawnError.cause2"],
        solutions: [
            "engineError.workerSpawnError.solution1",
            "engineError.workerSpawnError.solution2",
        ],
    },
    initTimeout: {
        message: "engineError.initTimeout.message",
        causes: ["engineError.initTimeout.cause1", "engineError.initTimeout.cause2"],
        solutions: ["engineError.initTimeout.solution1", "engineError.initTimeout.solution2"],
    },
    initFailed: {
        message: "engineError.initFailed.message",
        causes: ["engineError.initFailed.cause1", "engineError.initFailed.cause2"],
        solutions: ["engineError.initFailed.solution1", "engineError.initFailed.solution2"],
    },
    threadsUnavailable: {
        message: "engineError.threadsUnavailable.message",
        causes: ["engineError.threadsUnavailable.cause1", "engineError.threadsUnavailable.cause2"],
        solutions: ["engineError.threadsUnavailable.solution1"],
    },
    threadsInitFailed: {
        message: "engineError.threadsInitFailed.message",
        causes: ["engineError.threadsInitFailed.cause1", "engineError.threadsInitFailed.cause2"],
        solutions: ["engineError.threadsInitFailed.solution1"],
    },
    errorState: {
        message: "engineError.errorState.message",
        causes: ["engineError.errorState.cause1"],
        solutions: ["engineError.errorState.solution1"],
    },
    unexpected: {
        message: "engineError.unexpected.message",
        causes: ["engineError.unexpected.cause1"],
        solutions: ["engineError.unexpected.solution1", "engineError.unexpected.solution2"],
    },
} satisfies Record<EngineErrorGuidanceKind, GuidanceMessages>;

export interface EngineErrorGuidanceText {
    message: string;
    causes: string[];
    solutions: string[];
}

export function engineErrorGuidanceText(kind: EngineErrorGuidanceKind): EngineErrorGuidanceText {
    const ids = GUIDANCE[kind];
    return {
        message: t(ids.message),
        causes: ids.causes.map((id) => t(id)),
        solutions: ids.solutions.map((id) => t(id)),
    };
}
