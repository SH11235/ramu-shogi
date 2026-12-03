/** プロフィール更新などがログイン切れ（401）で断られたときの案内 */
export const SESSION_EXPIRED_MESSAGE =
    "ログインの有効期限が切れました。ページを読み込み直して、ログインし直してください";

/** 状態コードを持たせて投げたエラー（syncProfileDisplayNameIfNeeded など）のうち、401 のもの */
export function isUnauthorizedError(error: unknown): boolean {
    return error instanceof Error && "status" in error && error.status === 401;
}
