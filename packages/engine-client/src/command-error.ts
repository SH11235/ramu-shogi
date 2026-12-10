/**
 * ネイティブのエンジンのコマンドが、失敗の種類として返すコード。
 * 処理を分けるときは、文言ではなくこのコードを見る（文言は訳したり言い換えたりする）。
 */
export type EngineCommandErrorCode = "evaluatorInUse" | "analysisSessionUnavailable";

export interface EngineCommandError extends Error {
    readonly code: string;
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
        toString: () => message,
    });
    error.name = "EngineCommandError";
    return error;
}

/** 例外とその cause をたどり、コマンドが返したコードを探す（ワーカーの起動の失敗は cause に包まれて届く）。 */
export function engineCommandErrorCode(error: unknown): string | undefined {
    let current = error;
    for (let depth = 0; depth < 4 && isRecord(current); depth++) {
        if (
            current instanceof Error &&
            current.name === "EngineCommandError" &&
            "code" in current &&
            typeof current.code === "string"
        ) {
            return current.code;
        }
        current = current.cause;
    }
    return undefined;
}

export function isEngineCommandError(error: unknown, code: EngineCommandErrorCode): boolean {
    return engineCommandErrorCode(error) === code;
}
