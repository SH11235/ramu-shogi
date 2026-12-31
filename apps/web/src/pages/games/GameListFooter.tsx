import { t } from "@shogi/i18n";
import { ListFooterText, ListMoreButton } from "@shogi/ui/components/list-footer";
import { Button } from "@shogi/ui/primitives/button";
import { type ReactElement, useEffect, useRef } from "react";
import { buildLoginHref } from "../../lib/loginReturn";
import type { useGameListPages } from "./useGameListPages";

/** サーバーに保存した棋譜の一覧の足。件数か続きを読めなかった理由と、「もっと見る」を出す。 */
export function GameListFooter({
    pages: { games, nextCursor, isLoadingMore, failure, handleLoadMore },
    loginNextPath,
}: {
    pages: ReturnType<typeof useGameListPages>;
    /** ログインが切れていたとき、ログインし直した後に戻る先。 */
    loginNextPath: string;
}): ReactElement {
    if (failure === "expired") {
        return (
            <>
                <ListFooterText isError>{t("games.pagination.sessionExpiredError")}</ListFooterText>
                <SignInAgainLink nextPath={loginNextPath} />
            </>
        );
    }
    return (
        <>
            <ListFooterText isError={failure !== null}>
                {failure !== null
                    ? t("common.loadMoreError")
                    : games.length > 0 && t("games.list.visibleCount", { count: games.length })}
            </ListFooterText>
            <ListMoreButton
                hasMore={nextCursor !== null}
                isLoading={isLoadingMore}
                failed={failure !== null}
                onLoadMore={() => void handleLoadMore()}
            />
        </>
    );
}

/** 押した「もっと見る」と同じ場所に出すログイン。ボタンが入れ替わって外れたフォーカスを引き継ぐ。 */
function SignInAgainLink({ nextPath }: { nextPath: string }): ReactElement {
    const linkRef = useRef<HTMLAnchorElement>(null);
    useEffect(() => {
        if (document.activeElement === document.body) linkRef.current?.focus();
    }, []);
    return (
        <Button
            asChild
            variant="outline"
            size="sm"
            className="min-w-36 shrink-0 text-wafuu-sumi max-md:h-10"
        >
            <a ref={linkRef} href={buildLoginHref(nextPath)}>
                {t("games.pagination.signInAgainLink")}
            </a>
        </Button>
    );
}
