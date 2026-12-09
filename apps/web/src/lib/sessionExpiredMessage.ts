/** 状態コードを持たせて投げたエラー（syncProfileDisplayNameIfNeeded など）のうち、401 のもの */
export function isUnauthorizedError(error: unknown): boolean {
    return error instanceof Error && "status" in error && error.status === 401;
}
