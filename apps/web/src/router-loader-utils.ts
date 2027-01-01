import { t } from "@shogi/i18n";
import { notFound, redirect } from "@tanstack/react-router";
import { dispatchAuthSessionSyncEvent } from "./hooks/useAuthSession";
import { sanitizeReturnPath } from "./lib/loginReturn";
import { rateLimitedMessage } from "./lib/rateLimitMessage";

type LoaderResponseStatus = "ok" | "needs_auth";

interface HandleLoaderResponseOptions {
    errorMessage: string;
    /** 見つからないときに「見つかりません」の画面を出す。ID の形の誤り（400）も同じに扱う。 */
    notFound?: boolean;
    onUnauthorized?: "return_needs_auth" | "throw" | "redirect_to_auth";
    unauthorizedMessage?: string;
    /**
     * `redirect_to_auth` でログインの画面へ送るときの、ログイン後の戻り先
     * （開こうとしていたページのパス + クエリ + ハッシュ）。
     */
    returnTo?: string;
}

export function handleLoaderResponse(
    response: Pick<Response, "ok" | "status">,
    options: HandleLoaderResponseOptions,
): LoaderResponseStatus {
    if (response.status === 401) {
        if (options.onUnauthorized === "return_needs_auth") {
            return "needs_auth";
        }
        if (options.onUnauthorized === "redirect_to_auth") {
            // サーバーから見ると未ログイン。画面の認証状態が古い（ログイン中のまま）と、ログインの
            // 画面にログインのボタンが出ず、戻り先が使われない。取り直しを頼んでから送る。
            dispatchAuthSessionSyncEvent();
            throw redirect({
                to: "/auth",
                search: { next: sanitizeReturnPath(options.returnTo) ?? undefined },
            });
        }
        throw new Error(options.unauthorizedMessage ?? t("app.router.loginRequiredError"));
    }

    if (response.status === 429) {
        throw new Error(rateLimitedMessage());
    }

    if ((response.status === 404 || response.status === 400) && options.notFound) {
        throw notFound();
    }

    if (!response.ok) {
        throw new Error(options.errorMessage);
    }

    return "ok";
}
