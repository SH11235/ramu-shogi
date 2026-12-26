import type { BookErrorCode, PositionSfen } from "./types";

export interface BookFailure {
    code: BookErrorCode;
    /** `mutualCheck` のとき、循環の中の 1 局面。 */
    position?: PositionSfen;
}

export interface BookError extends Error, Readonly<BookFailure> {}

const CODES: Record<BookErrorCode, true> = {
    notBook: true,
    truncated: true,
    unsorted: true,
    permission: true,
    gone: true,
    network: true,
    tooLittleMemory: true,
    tooLittleStorage: true,
    noOpfs: true,
    mutualCheck: true,
    outOfRange: true,
    tooLarge: true,
    readOnly: true,
    notSaved: true,
    replaced: true,
    badRequest: true,
    crashed: true,
};

const DOM_ERRORS: Record<string, BookErrorCode> = {
    NotReadableError: "gone",
    NotFoundError: "gone",
    NotAllowedError: "permission",
    SecurityError: "permission",
    QuotaExceededError: "tooLittleStorage",
};

export function createBookError(code: BookErrorCode, position?: PositionSfen): BookError {
    // 例外の文は画面の外 (ログや送信) へ出ることがあるので、ファイル名や局面を入れない。
    return Object.assign(
        new Error(`Book error: ${code}`),
        { name: "BookError", code },
        position === undefined ? null : { position },
    );
}

export function isBookError(error: unknown): error is BookError {
    return error instanceof Error && error.name === "BookError";
}

export const createAbortError = () => new DOMException("Book request cancelled", "AbortError");

const isAbortError = (error: unknown) =>
    error instanceof DOMException && error.name === "AbortError";

function parseThrown(error: unknown): unknown {
    if (typeof error !== "string") return error;
    try {
        return JSON.parse(error);
    } catch {
        return null;
    }
}

/** Wasm・ファイル・端末の保存が投げたものを符号にする。見分けられなければ `crashed`。 */
export function toBookFailure(error: unknown): BookFailure {
    const thrown = parseThrown(error);
    if (typeof thrown !== "object" || thrown === null) return { code: "crashed" };
    const { code, name, position } = thrown as Record<string, unknown>;
    if (typeof code === "string" && Object.hasOwn(CODES, code)) {
        const known = code as BookErrorCode;
        return typeof position === "string" ? { code: known, position } : { code: known };
    }
    return { code: (typeof name === "string" && DOM_ERRORS[name]) || "crashed" };
}

/** 端末の保存やファイルの読み取りの失敗を `BookError` にして投げ直す。中止はそのまま通す。 */
export function rethrow(error: unknown): never {
    if (isAbortError(error) || isBookError(error)) throw error;
    const { code, position } = toBookFailure(error);
    throw createBookError(code, position);
}
