/**
 * NNUE エラーコード
 */
type NnueErrorCode =
    | "NNUE_NOT_FOUND"
    | "NNUE_INVALID_FORMAT"
    | "NNUE_INCOMPATIBLE"
    | "NNUE_ALREADY_LOADED"
    | "NNUE_DOWNLOAD_FAILED"
    | "NNUE_DOWNLOAD_IN_PROGRESS"
    | "NNUE_DOWNLOAD_STALLED"
    | "NNUE_NOT_DOWNLOADED"
    | "NNUE_RESOLVE_FAILED"
    | "NNUE_STORAGE_FULL"
    | "NNUE_SIZE_MISMATCH"
    | "NNUE_HASH_MISMATCH"
    | "NNUE_STORAGE_FAILED"
    | "NNUE_DELETE_FAILED"
    | "NNUE_SIZE_EXCEEDED"
    | "NNUE_VALIDATOR_UNAVAILABLE";

/**
 * NNUE エラー
 */
export class NnueError extends Error {
    readonly code: NnueErrorCode;
    readonly cause?: unknown;

    constructor(code: NnueErrorCode, message: string, cause?: unknown) {
        super(message);
        this.name = "NnueError";
        this.code = code;
        this.cause = cause;
    }
}
