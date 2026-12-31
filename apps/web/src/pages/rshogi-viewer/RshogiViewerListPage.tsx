import { t } from "@shogi/i18n";
import type { RshogiGameListPage } from "@shogi/match-client";
import {
    RshogiCsaGameBrowser,
    type RshogiGameBrowserChangeOptions,
    type RshogiGameBrowserSearch,
} from "@shogi/ui/game-viewer/browser";
import { getRouteApi, useLocation, useNavigate, useRouter } from "@tanstack/react-router";
import { type ReactElement, useEffect, useRef, useState } from "react";
import { HeaderNav } from "../../components/HeaderNav";
import { PageContainer } from "../../components/PageContainer";
import { PageHeader } from "../../components/PageHeader";
import { useListReturn } from "../../hooks/useListReturn";

const resolveApiBaseUrl = (): string | undefined => {
    const raw = import.meta.env.VITE_RSHOGI_API_BASE as string | undefined;
    return raw?.trim() || undefined;
};

const routeApi = getRouteApi("/rshogi-viewer");

// 進行中の対局と終局済みの棋譜は同じ ID を持ち得るので、戻る行を分けて覚える。
const LIVE_ROW_PREFIX = "live/";

// 開き直した一覧は新着を取り直し、履歴を戻ったときだけ追加取得済みの棋譜を戻す。
let expandedRecent:
    | {
          entryKey: string;
          apiBaseUrl?: string;
          page: RshogiGameListPage;
      }
    | undefined;

/**
 * rshogi viewer の一覧ページ。終局済みの棋譜と進行中の対局を切り替えて出す。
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
    const { pathname, state } = useLocation();
    const entryKey = state.__TSR_key;
    const [listPathname] = useState(pathname);
    const { selectedId, remember, restore } = useListReturn();
    const [initialRecentGames] = useState(() =>
        expandedRecent?.entryKey === entryKey && expandedRecent?.apiBaseUrl === apiBaseUrl
            ? expandedRecent?.page
            : undefined,
    );
    const recentPage = useRef(initialRecentGames);
    // 進行中の対局との切り替えは履歴の同じ場所を置き換え、キーだけが変わる。追加取得済みの棋譜を新しいキーで持ち直す。
    // 行を開くと、一覧が消える前に行き先のキーに変わるので、この一覧の間だけ書く。
    useEffect(() => {
        if (entryKey && pathname === listPathname && recentPage.current)
            expandedRecent = { entryKey, apiBaseUrl, page: recentPage.current };
    }, [entryKey, apiBaseUrl, pathname, listPathname]);
    const openGame = (gameId: string, live: boolean, element: HTMLElement) => {
        remember(live ? `${LIVE_ROW_PREFIX}${gameId}` : gameId, element);
        void navigate({
            to: live ? "/rshogi-viewer/live/$gameId" : "/rshogi-viewer/$gameId",
            params: { gameId },
        });
    };
    const returnsToLive = selectedId?.startsWith(LIVE_ROW_PREFIX) ?? false;

    const handleSearchChange = (
        next: RshogiGameBrowserSearch,
        options?: RshogiGameBrowserChangeOptions,
    ): void => {
        void navigate({
            to: "/rshogi-viewer",
            search: next,
            ...(options?.replace ? { replace: true } : {}),
            // 一覧の中の操作では、一覧側が表示位置を決める。ルーターに先頭へ戻させない。
            ...(options?.replace || options?.keepScroll ? { resetScroll: false } : {}),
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
            <PageContainer fill>
                {/* 一覧をすぐ見せるため、見出しは画面には出さない (現在地はパンくずにある)。 */}
                <h1 className="sr-only">{t("seo.record.viewer.label")}</h1>

                <RshogiCsaGameBrowser
                    returnFocus={
                        selectedId === undefined
                            ? undefined
                            : {
                                  gameId: returnsToLive
                                      ? selectedId.slice(LIVE_ROW_PREFIX.length)
                                      : selectedId,
                                  live: returnsToLive,
                                  ref: restore,
                              }
                    }
                    apiBaseUrl={apiBaseUrl}
                    initialRecentGames={initialRecentGames}
                    onExpandRecentGames={(page) => {
                        recentPage.current = page;
                        if (entryKey) expandedRecent = { entryKey, apiBaseUrl, page };
                    }}
                    search={search}
                    onSearchChange={handleSearchChange}
                    onSelectGame={(gameId, element) => openGame(gameId, false, element)}
                    getGameHref={(gameId) =>
                        router.buildLocation({ to: "/rshogi-viewer/$gameId", params: { gameId } })
                            .href
                    }
                    onSelectLiveGame={(gameId, element) => openGame(gameId, true, element)}
                />
            </PageContainer>
        </>
    );
}
