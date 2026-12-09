import { EngineOperationError, type EngineOperationNotice } from "@shogi/app-core";
import type { EngineErrorCode, EngineEvent } from "@shogi/engine-client";
import { type SimpleMessageId, t } from "@shogi/i18n";

const OPERATION_ERRORS = {
    analysisBusy: "core.wasm.analysisBusy",
    mateBusy: "core.wasm.mateBusy",
    searchBeforeAnalysis: "core.wasm.searchBeforeAnalysis",
    mateBeforeAnalysis: "core.wasm.mateBeforeAnalysis",
    searchBeforeMate: "core.wasm.searchBeforeMate",
    mateUnavailable: "core.wasm.mateUnavailable",
    mateCancelledBeforeStart: "core.wasm.mateCancelledBeforeStart",
    engineBytesUnavailable: "core.wasm.engineBytesUnavailable",
    engineErrorState: "core.wasm.engineErrorState",
} satisfies Record<EngineOperationError["code"], SimpleMessageId>;

const OPERATION_NOTICES = {
    analysisStateLost: "core.wasm.analysisStateLost",
    positionResetAfterRecovery: "core.wasm.positionResetAfterRecovery",
} satisfies Record<EngineOperationNotice, SimpleMessageId>;

export function formatEngineOperationError(error: unknown): string {
    return error instanceof EngineOperationError ? t(OPERATION_ERRORS[error.code]) : String(error);
}

export function formatEngineErrorMessage(message: string, code?: EngineErrorCode): string {
    return code === "ENGINE_ERROR_STATE" ? t("core.wasm.engineErrorState") : message;
}

export function formatEngineErrorEvent(event: Extract<EngineEvent, { type: "error" }>): string {
    const notice = "operationNotice" in event ? event.operationNotice : undefined;
    if (notice === "analysisStateLost" || notice === "positionResetAfterRecovery") {
        return t(OPERATION_NOTICES[notice]);
    }
    return formatEngineErrorMessage(event.message, event.code);
}
