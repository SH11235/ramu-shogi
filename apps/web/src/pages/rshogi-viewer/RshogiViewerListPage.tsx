import { t } from "@shogi/i18n";
import {
    RshogiCsaGameBrowser,
    type RshogiGameBrowserChangeOptions,
    type RshogiGameBrowserSearch,
    type RshogiReadGameLists,
} from "@shogi/ui/game-viewer/browser";
import { getRouteApi, useLocation, useNavigate, useRouter } from "@tanstack/react-router";
import { type ReactElement, useEffect, useRef, useState } from "react";
import { HeaderNav } from "../../components/HeaderNav";
import { PageContainer } from "../../components/PageContainer";
import { PageHeader } from "../../components/PageHeader";
import { PUBLIC_LIST_FRAMES } from "../../components/pageFrame";
import { useListReturn } from "../../hooks/useListReturn";
import { normalizePath } from "../../seo/route-meta";

const resolveApiBaseUrl = (): string | undefined => {
    const raw = import.meta.env.VITE_RSHOGI_API_BASE as string | undefined;
    return raw?.trim() || undefined;
};

const LIST_PATH = "/rshogi-viewer";
const routeApi = getRouteApi(LIST_PATH);

/** 行を開き始めると、一覧が消える前に行き先の URL に変わる。まだこの一覧にいるか。 */
const isListPath = (pathname: string): boolean => normalizePath(pathname) === LIST_PATH;

// 進行中の対局と終局済みの棋譜は同じ ID を持ち得るので、戻る行を分けて覚える。
const LIVE_ROW_PREFIX = "live/";

// 開き直した一覧は取り直し、履歴を戻ったときだけ、その場所で読んであった一覧を戻す。
const previousLists = new Map<number, { entryKey: string; lists: RshogiReadGameLists }>();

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
    const { __TSR_key: entryKey, __TSR_index: index } = state;
    const { selectedId, remember, restore } = useListReturn();
    const [initialLists] = useState<RshogiReadGameLists>(() => {
        const previous = previousLists.get(index);
        return previous && previous.entryKey === entryKey ? previous.lists : {};
    });
    const lists = useRef({ ...initialLists });
    // 進行中の対局との切り替えは履歴の同じ場所を置き換え、キーだけが変わるので、新しいキーで持ち直す。
    useEffect(() => {
        if (entryKey && isListPath(pathname))
            previousLists.set(index, { entryKey, lists: lists.current });
    }, [entryKey, index, pathname]);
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
        // 検索の応答によるページの直しは、行を開き始めた後にも届く。開くのを取り消さない。
        if (options?.replace && !isListPath(router.latestLocation.pathname)) return;
        void navigate({
            to: LIST_PATH,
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
            <PageContainer {...PUBLIC_LIST_FRAMES.viewer}>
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
                    initialRecentGames={initialLists.recent}
                    onExpandRecentGames={(page) => {
                        lists.current.recent = page;
                    }}
                    initialLiveGames={initialLists.live}
                    onLiveGamesChange={(snapshot) => {
                        lists.current.live = snapshot;
                    }}
                    initialDraft={initialLists.draft}
                    onDraftChange={(draft) => {
                        lists.current.draft = draft;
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
