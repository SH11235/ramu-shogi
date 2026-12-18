/**
 * ネイティブのエンジンのコマンドが、失敗の種類として返すコード。
 * 処理を分けるときも、画面に文を出すときも、文言ではなくこのコードを見る (`message` は開発者向けの
 * 英語の診断)。
 */
export type EngineCommandErrorCode =
    | "evaluatorInUse"
    | "evaluatorInUseByToolsJob"
    | "analysisSessionUnavailable"
    | "evaluatorNotReady"
    | "evaluatorNotRegistered"
    | "batchAnalysisRunning"
    | "batchConcurrencyLimit"
    | "batchEvaluatorMismatch"
    | "searchInProgress"
    | "embeddedRoutingConflict"
    | "csaGameRunning"
    | "engineNotFound"
    | "engineListUnreadable"
    | "fileOpenFailed"
    | "fileReadFailed"
    | "evalFileUnresolved"
    | "evalDirUnresolved"
    | "engineDirUnresolved"
    | "evalFileAmbiguous"
    | "loadedPathUnresolved"
    | "fileChangedAfterStart"
    | "optionNameContainsNewline"
    | "optionValueContainsNewline"
    | "processSpawnFailed"
    | "processExited"
    | "usiTimeout"
    | "readyTimeout"
    | "engineStopped"
    | "optionValueUnknown"
    | "engineNameUnknown"
    | "sessionNotFound"
    | "csaHostEmpty"
    | "csaPortInvalid"
    | "csaUserIdEmpty"
    | "csaEngineNotSelected"
    | "csaInternalError"
    | "csaSessionAlreadyRunning"
    | "csaConfigStoreFailed"
    | "csaConfigInvalid"
    | "csaConnectFailed"
    | "csaReloginFailed"
    | "csaLoginIncorrect"
    | "csaLoginFailed"
    | "csaEngineStartFailed"
    | "csaSessionFailed"
    | "csaIoError";

export interface EngineCommandError extends Error {
    readonly code: string;
    /** 訳さずに文へ添える値 (OS やエンジンの返した診断、オプション名など)。 */
    readonly detail?: string;
}

/** コマンドが返した失敗のコードと、文に添える値。 */
export interface EngineCommandErrorInfo {
    code: string;
    detail?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null;
}

/**
 * コマンドが返したコード付きのエラー（`{ code, message }`）を Error にする。それ以外はそのまま返す。
 * 文字列のエラーは、呼び出し側がそのまま文言として表示するので形を変えない。
 */
export function toEngineCommandError(reason: unknown): unknown {
    if (reason instanceof Error || !isRecord(reason) || typeof reason.code !== "string") {
        return reason;
    }
    const message = typeof reason.message === "string" ? reason.message : reason.code;
    // 呼び出し側は String() で表示に使うので、"EngineCommandError: " を付けず文言だけを返す。
    const error: EngineCommandError = Object.assign(new Error(message), {
        code: reason.code,
        ...(typeof reason.detail === "string" && { detail: reason.detail }),
        toString: () => message,
    });
    error.name = "EngineCommandError";
    return error;
}

/** 例外とその cause をたどり、コマンドが返した失敗を探す（ワーカーの起動の失敗は cause に包まれて届く）。 */
export function engineCommandErrorInfo(error: unknown): EngineCommandErrorInfo | undefined {
    let current = error;
    for (let depth = 0; depth < 4 && isRecord(current); depth++) {
        if (
            current instanceof Error &&
            current.name === "EngineCommandError" &&
            "code" in current &&
            typeof current.code === "string"
        ) {
            const detail = "detail" in current ? current.detail : undefined;
            return typeof detail === "string"
                ? { code: current.code, detail }
                : { code: current.code };
        }
        current = current.cause;
    }
    return undefined;
}

export function engineCommandErrorCode(error: unknown): string | undefined {
    return engineCommandErrorInfo(error)?.code;
}

export function isEngineCommandError(error: unknown, code: EngineCommandErrorCode): boolean {
    return engineCommandErrorCode(error) === code;
}
