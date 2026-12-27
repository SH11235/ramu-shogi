import { EngineOperationError, type EngineOperationNotice } from "@shogi/app-core";
import {
    type EngineCommandErrorCode,
    type EngineCommandErrorInfo,
    type EngineErrorCode,
    type EngineEvent,
    engineCommandErrorInfo,
    toEngineCommandError,
} from "@shogi/engine-client";
import { type SimpleMessageId, t } from "@shogi/i18n";

const OPERATION_ERRORS = {
    analysisBusy: "core.wasm.analysisBusy",
    searchBeforeNnue: "core.wasm.searchBeforeNnue",
    nnueLoadCancelled: "core.wasm.nnueLoadCancelled",
    embeddedRoutingConflict: "core.nnue.embeddedRoutingConflict",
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

/** 文にネイティブ側の診断 (`detail`) を添えるコード。 */
type DetailCode =
    | "engineListUnreadable"
    | "fileOpenFailed"
    | "fileReadFailed"
    | "processSpawnFailed"
    | "optionValueUnknown"
    | "csaInternalError"
    | "csaConfigStoreFailed"
    | "csaConfigInvalid"
    | "csaConnectFailed"
    | "csaReloginFailed"
    | "csaLoginFailed"
    | "csaEngineStartFailed"
    | "csaSessionFailed"
    | "csaIoError";

const COMMAND_ERRORS = {
    embeddedRoutingConflict: "core.nnue.embeddedRoutingConflict",
    evaluatorInUse: "engine.commandError.evaluatorInUse",
    evaluatorInUseByToolsJob: "engine.commandError.evaluatorInUseByToolsJob",
    analysisSessionUnavailable: "engine.commandError.analysisSessionUnavailable",
    evaluatorNotReady: "engine.commandError.evaluatorNotReady",
    evaluatorNotRegistered: "engine.commandError.evaluatorNotRegistered",
    batchAnalysisRunning: "engine.commandError.batchAnalysisRunning",
    batchConcurrencyLimit: "engine.commandError.batchConcurrencyLimit",
    batchEvaluatorMismatch: "engine.commandError.batchEvaluatorMismatch",
    searchInProgress: "engine.commandError.searchInProgress",
    csaGameRunning: "engine.commandError.csaGameRunning",
    engineNotFound: "engine.commandError.engineNotFound",
    evalFileUnresolved: "engine.commandError.evalFileUnresolved",
    evalDirUnresolved: "engine.commandError.evalDirUnresolved",
    engineDirUnresolved: "engine.commandError.engineDirUnresolved",
    evalFileAmbiguous: "engine.commandError.evalFileAmbiguous",
    loadedPathUnresolved: "engine.commandError.loadedPathUnresolved",
    fileChangedAfterStart: "engine.commandError.fileChangedAfterStart",
    optionNameContainsNewline: "engine.commandError.optionNameContainsNewline",
    optionValueContainsNewline: "engine.commandError.optionValueContainsNewline",
    processExited: "engine.commandError.processExited",
    usiTimeout: "engine.commandError.usiTimeout",
    readyTimeout: "engine.commandError.readyTimeout",
    engineStopped: "engine.commandError.engineStopped",
    engineNameUnknown: "engine.commandError.engineNameUnknown",
    sessionNotFound: "engine.commandError.sessionNotFound",
    csaHostEmpty: "engine.commandError.csaHostEmpty",
    csaPortInvalid: "engine.commandError.csaPortInvalid",
    csaUserIdEmpty: "engine.commandError.csaUserIdEmpty",
    csaEngineNotSelected: "engine.commandError.csaEngineNotSelected",
    csaSessionAlreadyRunning: "engine.commandError.csaSessionAlreadyRunning",
    csaLoginIncorrect: "engine.commandError.csaLoginIncorrect",
} satisfies Record<Exclude<EngineCommandErrorCode, DetailCode>, SimpleMessageId>;

function describeWithDetail(code: DetailCode, detail: string): string {
    switch (code) {
        case "engineListUnreadable":
            return t("engine.commandError.engineListUnreadable", { detail });
        case "fileOpenFailed":
            return t("engine.commandError.fileOpenFailed", { detail });
        case "fileReadFailed":
            return t("engine.commandError.fileReadFailed", { detail });
        case "processSpawnFailed":
            return t("engine.commandError.processSpawnFailed", { detail });
        case "optionValueUnknown":
            return t("engine.commandError.optionValueUnknown", { detail });
        case "csaInternalError":
            return t("engine.commandError.csaInternalError", { detail });
        case "csaConfigStoreFailed":
            return t("engine.commandError.csaConfigStoreFailed", { detail });
        case "csaConfigInvalid":
            return t("engine.commandError.csaConfigInvalid", { detail });
        case "csaConnectFailed":
            return t("engine.commandError.csaConnectFailed", { detail });
        case "csaReloginFailed":
            return t("engine.commandError.csaReloginFailed", { detail });
        case "csaLoginFailed":
            return t("engine.commandError.csaLoginFailed", { detail });
        case "csaEngineStartFailed":
            return t("engine.commandError.csaEngineStartFailed", { detail });
        case "csaSessionFailed":
            return t("engine.commandError.csaSessionFailed", { detail });
        case "csaIoError":
            return t("engine.commandError.csaIoError", { detail });
    }
}

const DETAIL_CODES: ReadonlySet<string> = new Set<DetailCode>([
    "engineListUnreadable",
    "fileOpenFailed",
    "fileReadFailed",
    "processSpawnFailed",
    "optionValueUnknown",
    "csaInternalError",
    "csaConfigStoreFailed",
    "csaConfigInvalid",
    "csaConnectFailed",
    "csaReloginFailed",
    "csaLoginFailed",
    "csaEngineStartFailed",
    "csaSessionFailed",
    "csaIoError",
]);

/**
 * ネイティブのコマンドが返した失敗を、表示言語の文にする。知らないコード (新しい版のネイティブ側が
 * 返したものなど) は undefined を返し、呼び出し側が診断の文を出す。
 */
function describeEngineCommandError({ code, detail }: EngineCommandErrorInfo): string | undefined {
    if (DETAIL_CODES.has(code)) return describeWithDetail(code as DetailCode, detail ?? "");
    return Object.hasOwn(COMMAND_ERRORS, code)
        ? t(COMMAND_ERRORS[code as keyof typeof COMMAND_ERRORS])
        : undefined;
}

/**
 * 例外を、表示言語の文にする。コードの無い例外は `fallback`、無ければ `message` (Error でなければ
 * 文字列にした値)。
 */
export function engineErrorText(error: unknown, fallback?: string): string {
    if (error instanceof EngineOperationError) return t(OPERATION_ERRORS[error.code]);
    // `invoke` を直に呼んだ箇所の失敗は、コード付きのオブジェクトのまま届く。
    const coded = toEngineCommandError(error);
    const info = engineCommandErrorInfo(coded);
    const described = info && describeEngineCommandError(info);
    if (described !== undefined) return described;
    if (fallback !== undefined) return fallback;
    return coded instanceof Error ? coded.message : String(coded);
}

export function formatEngineOperationError(error: unknown): string {
    if (error instanceof EngineOperationError) return t(OPERATION_ERRORS[error.code]);
    const coded = toEngineCommandError(error);
    const info = engineCommandErrorInfo(coded);
    return (info && describeEngineCommandError(info)) ?? String(coded);
}

export function formatEngineErrorMessage(message: string, code?: EngineErrorCode): string {
    if (message === "NNUE_EMBEDDED_ROUTING_CONFLICT") return t("core.nnue.embeddedRoutingConflict");
    if (code === "ENGINE_ERROR_STATE") return t("core.wasm.engineErrorState");
    if (code === "ENGINE_PROCESS_EXITED") return t("engine.commandError.processExitedEvent");
    return message;
}

export function formatEngineErrorEvent(event: Extract<EngineEvent, { type: "error" }>): string {
    const notice = "operationNotice" in event ? event.operationNotice : undefined;
    if (notice === "analysisStateLost" || notice === "positionResetAfterRecovery") {
        return t(OPERATION_NOTICES[notice]);
    }
    return formatEngineErrorMessage(event.message, event.code);
}
