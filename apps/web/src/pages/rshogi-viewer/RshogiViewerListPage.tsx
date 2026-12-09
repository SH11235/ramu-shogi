import { t } from "@shogi/i18n";
import type { RshogiGameListPage } from "@shogi/match-client";
import {
    normalizeRshogiGameBrowserSearch,
    RshogiCsaGameBrowser,
    type RshogiGameBrowserChangeOptions,
    type RshogiGameBrowserSearch,
} from "@shogi/ui/components/rshogi-csa-game-browser";
import { getRouteApi, useLocation, useNavigate, useRouter } from "@tanstack/react-router";
import { type ReactElement, useEffect, useRef, useState } from "react";
import { HeaderNav } from "../../components/HeaderNav";
import { PageContainer } from "../../components/PageContainer";
import { PageHeader } from "../../components/PageHeader";

const resolveApiBaseUrl = (): string | undefined => {
    const raw = import.meta.env.VITE_RSHOGI_API_BASE as string | undefined;
    return raw?.trim() || undefined;
};

const routeApi = getRouteApi("/rshogi-viewer");

let lastOpenedGame: { entryKey: string; gameId: string; live: boolean } | undefined;

// 開き直した一覧は新着を取り直し、履歴を戻ったときだけ追加取得済みの棋譜を戻す。
let expandedRecent:
    | {
          entryKey: string;
          apiBaseUrl?: string;
          page: RshogiGameListPage;
      }
    | undefined;

/**
 * rshogi viewer の一覧ページ。進行中の対局と終局済みの棋譜を 1 ページに出す。
 *
 * 絞り込み条件 (対局場所・イベント・名前・結果・終了日) は URL のクエリに置く。
 * `/rshogi-viewer?event=WCSC36` のようなリンクで同じ絞り込みを再現できる。
 * クエリの検証は router の `validateSearch` (不正な値は捨てる)。
 */
export default function RshogiViewerListPage(): ReactElement {
    const navigate = useNavigate();
    const router = useRouter();
    const search = routeApi.useSearch();
    const apiBaseUrl = resolveApiBaseUrl();
    const entryKey = useLocation().state.__TSR_key;
    const [returnTo] = useState(() => lastOpenedGame);
    useEffect(() => {
        if (returnTo && returnTo.entryKey === entryKey && lastOpenedGame === returnTo) {
            lastOpenedGame = undefined;
        }
    }, [returnTo, entryKey]);
    const restoredFocus = useRef(false);
    const restoreFocus = (element: HTMLElement | null) => {
        if (!element || restoredFocus.current) return;
        restoredFocus.current = true;
        if (document.activeElement === document.body) element.focus();
    };
    const openGame = (gameId: string, live: boolean) => {
        if (entryKey) lastOpenedGame = { entryKey, gameId, live };
        void navigate({
            to: live ? "/rshogi-viewer/live/$gameId" : "/rshogi-viewer/$gameId",
            params: { gameId },
        });
    };

    const handleSearchChange = (
        next: RshogiGameBrowserSearch,
        options?: RshogiGameBrowserChangeOptions,
    ): void => {
        // ルーターの search には未知のキーや不正な値が残り得るので、遷移先と同じ形に揃えてから比べる。
        const { page: _currentPage, ...currentConditions } = normalizeRshogiGameBrowserSearch({
            ...search,
        });
        const { page: _nextPage, ...nextConditions } = next;
        const isPageOnlyChange =
            JSON.stringify(currentConditions) === JSON.stringify(nextConditions);
        void navigate({
            to: "/rshogi-viewer",
            search: next,
            ...(options?.replace ? { replace: true } : {}),
            // ページ送りと自動の補正では、一覧側が表示位置を決める。ルーターに先頭へ戻させない。
            // 条件を外したときは一覧側が結果欄へフォーカスを移している。
            ...(isPageOnlyChange || options?.replace || options?.keepScroll
                ? { resetScroll: false }
                : {}),
        });
    };

    return (
        <>
            <PageHeader
                items={[
                    { label: t("seo.siteName"), to: "/" },
                    { label: t("seo.record.viewer.label") },
                ]}
                right={<HeaderNav />}
            />
            <PageContainer>
                {/* 一覧をすぐ見せるため、見出しは画面には出さない (現在地はパンくずにある)。 */}
                <h1 className="sr-only">{t("seo.record.viewer.label")}</h1>

                <RshogiCsaGameBrowser
                    returnFocus={
                        returnTo && returnTo.entryKey === entryKey
                            ? { ...returnTo, ref: restoreFocus }
                            : undefined
                    }
                    apiBaseUrl={apiBaseUrl}
                    initialRecentGames={
                        expandedRecent &&
                        expandedRecent.entryKey === entryKey &&
                        expandedRecent.apiBaseUrl === apiBaseUrl
                            ? expandedRecent.page
                            : undefined
                    }
                    onExpandRecentGames={(page) => {
                        if (entryKey) expandedRecent = { entryKey, apiBaseUrl, page };
                    }}
                    search={search}
                    onSearchChange={handleSearchChange}
                    onSelectGame={(gameId) => openGame(gameId, false)}
                    getGameHref={(gameId) =>
                        router.buildLocation({ to: "/rshogi-viewer/$gameId", params: { gameId } })
                            .href
                    }
                    onSelectLiveGame={(gameId) => openGame(gameId, true)}
                />
            </PageContainer>
        </>
    );
}
