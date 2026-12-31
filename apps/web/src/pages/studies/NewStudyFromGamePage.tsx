import type { GetGameResponse, ListGamesResponse } from "@shogi/api-contract";
import { cn } from "@shogi/design-system";
import { type SimpleMessageId, t } from "@shogi/i18n";
import { fetchRshogiGame } from "@shogi/match-client";
import { ChoiceGroup } from "@shogi/ui/components/choice-group";
import { ListFooterText, ListNotice } from "@shogi/ui/components/list-footer";
import { ListFrame } from "@shogi/ui/components/list-frame";
import { OverlayError, OverlayNotice } from "@shogi/ui/components/overlay-notice";
import {
    RshogiCsaGameBrowser,
    type RshogiGameBrowserSearch,
    type RshogiReadGameLists,
} from "@shogi/ui/game-viewer/browser";
import { ListRow, ListRows, listRowTargetClassName } from "@shogi/ui/primitives/list-row";
import { getRouteApi, useLocation, useNavigate } from "@tanstack/react-router";
import type { KeyboardEvent, ReactElement } from "react";
import { useEffect, useState } from "react";
import { AuthRequiredCard } from "../../components/AuthRequiredCard";
import { HeaderNav } from "../../components/HeaderNav";
import { LoginPromptRow } from "../../components/LoginPromptRow";
import { PageContainer } from "../../components/PageContainer";
import { PageHeader } from "../../components/PageHeader";
import { PAGE_TITLE_CLASS } from "../../components/PageHeading";
import { useAuthSession } from "../../hooks/useAuthSession";
import { useListReturn } from "../../hooks/useListReturn";
import { useLocalGames } from "../../hooks/useLocalGames";
import { useOpenStudy } from "../../hooks/useOpenStudy";
import { type LocalGame, localGamesInPlay, MAX_LOCAL_GAMES } from "../../lib/localGames";
import {
    canOpenGameRecordAsStudy,
    openStudyFromGameRecord,
    openStudyFromLocalGame,
    openStudyFromRshogiGame,
} from "../../lib/studyEntry";
import { normalizePath } from "../../seo/route-meta";
import { GameListFooter } from "../games/GameListFooter";
import { GameRecordSummaryContent } from "../games/GameRecordSummaryContent";
import { LocalGameRowText } from "../games/LocalGamesSection";
import { useGameListPages } from "../games/useGameListPages";

const routeApi = getRouteApi("/studies/new");

/** どこの棋譜から選ぶか。`rshogi` は観戦の棋譜、`games` はマイ棋譜。 */
export type NewStudySource = "rshogi" | "games";

const SOURCES: { id: NewStudySource; label: SimpleMessageId }[] = [
    { id: "rshogi", label: "studiesPage.fromGame.viewerTab" },
    { id: "games", label: "studiesPage.fromGame.savedGamesTab" },
];

type SavedGamesView = "account" | "local";

/** ノートを開いて履歴で戻ったときに戻す、一覧の見え方。リンクで開き直したときは使わない。 */
interface PickerState extends Pick<RshogiReadGameLists, "recent" | "draft"> {
    entryKey: string;
    search: RshogiGameBrowserSearch;
    savedView: SavedGamesView | null;
}
const previousPickers = new Map<number, PickerState>();

const resolveRshogiApiBaseUrl = (): string | undefined => {
    const raw = import.meta.env.VITE_RSHOGI_API_BASE as string | undefined;
    return raw?.trim() || undefined;
};

/**
 * 研究ノートで開く棋譜を選ぶ画面。選んだ棋譜は、棋譜を見る画面を経ずにそのまま研究ノートで開く
 * （同じ棋譜のノートがあればそれを開く）。研究ノートの一覧の「ほかの棋譜から作る」から来る。
 */
export default function NewStudyFromGamePage(): ReactElement {
    const { from } = routeApi.useSearch();
    const source: NewStudySource = from === "games" ? "games" : "rshogi";
    const navigate = useNavigate();
    const { openStudy, isBusy, error, dismissError } = useOpenStudy();
    // 絞り込みは、この画面の中だけで持つ（URL に置くのは、どちらの棋譜から選ぶかだけ）。
    const { pathname, state: historyState } = useLocation();
    const { __TSR_key: entryKey, __TSR_index: index } = historyState;
    const [initial] = useState(() => {
        const previous = previousPickers.get(index);
        return previous?.entryKey === entryKey ? previous : undefined;
    });
    const [rshogiSearch, setRshogiSearch] = useState<RshogiGameBrowserSearch>(
        initial?.search ?? {},
    );
    const [savedView, setSavedView] = useState<SavedGamesView | null>(initial?.savedView ?? null);
    const [recent, setRecent] = useState(initial?.recent);
    const [draft, setDraft] = useState(initial?.draft);
    // タブの切り替えは履歴の同じ場所を置き換え、キーだけが変わるので、新しいキーで持ち直す。ノートへ
    // 移り始めると行き先のキーに変わるので、この画面の間だけ書く。
    useEffect(() => {
        if (entryKey && normalizePath(pathname) === "/studies/new")
            previousPickers.set(index, {
                entryKey,
                search: rshogiSearch,
                recent,
                draft,
                savedView,
            });
    }, [entryKey, index, pathname, rshogiSearch, recent, draft, savedView]);
    const listReturn = useListReturn();
    const saved = useSavedGames(source === "games");
    // 観戦の棋譜やこの端末の対局へ切り替えても続きの行を失わないよう、一覧の外で持つ。
    const accountPages = useGameListPages(
        "/api/games",
        saved.account.status === "ready" ? saved.account.page : NO_GAMES,
    );
    const localGames = useLocalGames();
    const isLoginOnly = saved.needsLogin && localGames.games.length === 0;
    const suggestedView =
        localGames.games.length === 0 || saved.isAuthenticated
            ? "account"
            : saved.isCheckingLogin
              ? null
              : "local";
    // 選んでいない間の側は、最初に分かったログイン状態で決める。見ている途中で入れ替えない。
    const [defaultView, setDefaultView] = useState<SavedGamesView | null>(null);
    if (source === "games" && defaultView === null && suggestedView !== null)
        setDefaultView(suggestedView);
    const view = savedView ?? defaultView ?? suggestedView;
    const rshogiApiBaseUrl = resolveRshogiApiBaseUrl();

    const openRshogiGame = (gameId: string): void => {
        void openStudy(async () => {
            const game = await fetchRshogiGame(gameId, { baseUrl: rshogiApiBaseUrl }).catch(
                (failure: unknown) => {
                    console.error("棋譜の取得に失敗", failure);
                    throw new Error(t("studiesPage.fromGame.loadRecordError"));
                },
            );
            return openStudyFromRshogiGame(game);
        });
    };
    const openLocalGame = (game: LocalGame): void => {
        void openStudy(async () => {
            // 別のタブで指している対局は、一覧がまだ気づいていなくても途中でノートにしない。
            if ((await localGamesInPlay()).has(game.record.id)) {
                throw new Error(t("games.local.inPlayLabel"));
            }
            return openStudyFromLocalGame(game);
        });
    };
    const openOwnGame = (gameId: string): void => {
        void openStudy(async () => {
            const response = await fetch(`/api/games/${encodeURIComponent(gameId)}`, {
                credentials: "same-origin",
            });
            if (response.status === 401) {
                throw new Error(t("studiesPage.fromGame.sessionExpiredError"));
            }
            if (!response.ok) throw new Error(t("studiesPage.fromGame.loadRecordError"));
            const { game } = (await response.json()) as GetGameResponse;
            if (!canOpenGameRecordAsStudy(game)) {
                throw new Error(t("studiesPage.fromGame.emptyRecordError"));
            }
            return openStudyFromGameRecord(game);
        });
    };

    const selectSource = (id: NewStudySource) => {
        void navigate({
            to: "/studies/new",
            search: id === "games" ? { from: "games" } : {},
            replace: true,
        });
        document.getElementById(`new-study-tab-${id}`)?.focus();
    };
    const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
        const index = SOURCES.findIndex((item) => item.id === source);
        const next =
            event.key === "ArrowRight"
                ? (index + 1) % SOURCES.length
                : event.key === "ArrowLeft"
                  ? (index - 1 + SOURCES.length) % SOURCES.length
                  : event.key === "Home"
                    ? 0
                    : event.key === "End"
                      ? SOURCES.length - 1
                      : -1;
        if (next < 0) return;
        event.preventDefault();
        selectSource(SOURCES[next].id);
    };

    return (
        <>
            <PageHeader
                items={[
                    { label: t("seo.siteName"), to: "/" },
                    {
                        label: t("seo.feature.studies.label"),
                        to: "/studies",
                        yieldsToUserName: true,
                    },
                    { label: t("studiesPage.fromGame.breadcrumbLabel") },
                ]}
                right={<HeaderNav />}
            />
            <PageContainer fill className="landscape-phone:gap-2 landscape-phone:pt-2">
                <div className="flex shrink-0 flex-col gap-x-4 gap-y-1 md:flex-row md:items-baseline">
                    {/* 狭い幅と高さの無い画面では一覧を広く見せるため、現在地はパンくずに任せる。 */}
                    <h1 className={cn(PAGE_TITLE_CLASS, "max-sm:sr-only landscape-phone:sr-only")}>
                        {t("studiesPage.fromGame.heading")}
                    </h1>
                    <p className="text-xs text-wafuu-sumi-light sm:text-sm landscape-phone:sr-only">
                        {t("studiesPage.fromGame.description")}
                    </p>
                </div>

                <div className="flex shrink-0 flex-col gap-3 lg:flex-row lg:items-center lg:justify-between landscape-phone:flex-row landscape-phone:items-center landscape-phone:justify-between">
                    <div
                        role="tablist"
                        aria-label={t("studiesPage.fromGame.tabsLabel")}
                        className="grid grid-cols-2 gap-1 rounded-lg border border-border bg-wafuu-washi-warm p-1 sm:w-full sm:max-w-md landscape-phone:max-w-xs"
                    >
                        {SOURCES.map((item) => (
                            <button
                                key={item.id}
                                id={`new-study-tab-${item.id}`}
                                type="button"
                                role="tab"
                                aria-selected={source === item.id}
                                aria-controls="new-study-tabpanel"
                                tabIndex={source === item.id ? 0 : -1}
                                onClick={() => selectSource(item.id)}
                                onKeyDown={handleTabKeyDown}
                                className={cn(
                                    "h-10 rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                    source === item.id
                                        ? "bg-card text-wafuu-shu shadow-sm"
                                        : "text-wafuu-sumi-light hover:text-wafuu-sumi",
                                )}
                            >
                                {t(item.label)}
                            </button>
                        ))}
                    </div>

                    {source === "games" && !isLoginOnly && (
                        <div inert={isBusy}>
                            <ChoiceGroup
                                size="sm"
                                steadyWidth
                                value={view}
                                onChange={setSavedView}
                                optionClassName="max-md:min-h-10"
                                options={[
                                    { value: "account", label: t("games.local.accountHeading") },
                                    { value: "local", label: t("games.local.heading") },
                                ]}
                            />
                        </div>
                    )}
                </div>

                {isBusy && (
                    <OverlayNotice>
                        <output
                            aria-live="polite"
                            className="rounded-lg border border-border bg-card px-4 py-2 text-sm text-wafuu-sumi shadow-panel"
                        >
                            {t("studiesPage.fromGame.preparingMessage")}
                        </output>
                    </OverlayNotice>
                )}
                <OverlayError message={error} onDismiss={dismissError} />

                <div
                    id="new-study-tabpanel"
                    role="tabpanel"
                    aria-labelledby={`new-study-tab-${source}`}
                    inert={isBusy}
                    className={cn(
                        "flex flex-1 flex-col gap-3 page-fill:min-h-0 landscape-phone:gap-2",
                        isBusy && "opacity-60",
                    )}
                >
                    {source === "rshogi" ? (
                        <RshogiCsaGameBrowser
                            apiBaseUrl={rshogiApiBaseUrl}
                            search={rshogiSearch}
                            onSearchChange={setRshogiSearch}
                            initialRecentGames={recent}
                            onLoadRecentGames={setRecent}
                            onExpandRecentGames={setRecent}
                            initialDraft={draft}
                            onDraftChange={setDraft}
                            returnFocus={
                                listReturn.selectedId?.startsWith(RSHOGI_ROW_PREFIX)
                                    ? {
                                          gameId: listReturn.selectedId.slice(
                                              RSHOGI_ROW_PREFIX.length,
                                          ),
                                          live: false,
                                          ref: listReturn.restore,
                                      }
                                    : undefined
                            }
                            onSelectGame={(gameId, element) => {
                                listReturn.remember(`${RSHOGI_ROW_PREFIX}${gameId}`, element);
                                openRshogiGame(gameId);
                            }}
                        />
                    ) : isLoginOnly ? (
                        <AuthRequiredCard nextPath={SAVED_GAMES_PATH} />
                    ) : (
                        <>
                            {saved.needsLogin && <LoginPromptRow nextPath={SAVED_GAMES_PATH} />}
                            {view === "local" ? (
                                <LocalGamesFrame
                                    {...localGames}
                                    listReturn={listReturn}
                                    onSelectGame={openLocalGame}
                                />
                            ) : view === null || saved.account.status === "loading" ? (
                                <ListFrame footer={null}>
                                    <ListNotice>{t("common.loadingMessage")}</ListNotice>
                                </ListFrame>
                            ) : saved.account.status === "error" ? (
                                <ListFrame footer={null}>
                                    <ListNotice isError onRetry={saved.retry}>
                                        {t("studiesPage.fromGame.loadListError")}
                                    </ListNotice>
                                </ListFrame>
                            ) : saved.account.status === "needsAuth" ? (
                                <ListFrame footer={null}>
                                    <ListNotice>{t("games.list.accountLoginHint")}</ListNotice>
                                </ListFrame>
                            ) : (
                                <AccountGamesFrame
                                    pages={accountPages}
                                    listReturn={listReturn}
                                    onSelectGame={openOwnGame}
                                />
                            )}
                        </>
                    )}
                </div>
            </PageContainer>
        </>
    );
}

const SAVED_GAMES_PATH = "/studies/new?from=games";
// 観戦の棋譜とマイ棋譜は同じ ID を持ち得るので、戻る行を分けて覚える。
const RSHOGI_ROW_PREFIX = "rshogi/";
const ACCOUNT_ROW_PREFIX = "account/";
const LOCAL_ROW_PREFIX = "local/";
const NO_GAMES: ListGamesResponse = { games: [], nextCursor: null };

type AccountGames =
    | { status: "loading" }
    | { status: "needsAuth" }
    | { status: "error" }
    | { status: "ready"; page: ListGamesResponse };

const fetchFirstPage = async (signal: AbortSignal): Promise<AccountGames> => {
    const response = await fetch("/api/games", { credentials: "same-origin", signal });
    if (response.status === 401) return { status: "needsAuth" };
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return { status: "ready", page: (await response.json()) as ListGamesResponse };
};

/** アカウントの棋譜の最初のページと、ログインの案内が要るか。マイ棋譜の側を開いてから読む。 */
function useSavedGames(enabled: boolean) {
    const { session, isLoadingSession } = useAuthSession();
    const [account, setAccount] = useState<AccountGames>({ status: "loading" });
    const [attempt, setAttempt] = useState(0);
    const userId = session?.authenticated ? session.user.id : null;
    const [ownerId, setOwnerId] = useState(userId);
    if (userId !== null && userId !== ownerId) {
        setOwnerId(userId);
        // 別のアカウントに替わったら、前のアカウントの棋譜を残さない。
        if (ownerId !== null) {
            setAccount({ status: "loading" });
            setAttempt((count) => count + 1);
        }
    }
    // 読めた一覧は、側を切り替えて戻っても取り直さない。ログアウトが分かったら確かめ直す。
    const isLoaded = account.status === "ready" && session?.authenticated !== false;
    useEffect(() => {
        if (!enabled || isLoaded) return;
        const controller = new AbortController();
        fetchFirstPage(controller.signal)
            .then((result) => {
                if (!controller.signal.aborted) setAccount(result);
            })
            .catch(() => {
                if (!controller.signal.aborted) setAccount({ status: "error" });
            });
        return () => controller.abort();
    }, [enabled, isLoaded, attempt]);
    // 棋譜の応答とセッションの応答は、どちらが先に届くか決まっていない。棋譜が読めていればログインしている。
    const isAuthenticated =
        account.status === "ready" ||
        (session?.authenticated === true && account.status !== "needsAuth");
    return {
        account,
        isAuthenticated,
        isCheckingLogin: isLoadingSession && account.status !== "needsAuth",
        needsLogin: account.status === "needsAuth" || session?.authenticated === false,
        retry: () => {
            setAccount({ status: "loading" });
            setAttempt((count) => count + 1);
        },
    };
}

type ListReturn = ReturnType<typeof useListReturn>;

/** この端末で指した対局。押すと、その対局を研究ノートで開く。 */
function LocalGamesFrame({
    games,
    inPlay,
    listReturn,
    onSelectGame,
}: ReturnType<typeof useLocalGames> & {
    listReturn: ListReturn;
    onSelectGame: (game: LocalGame) => void;
}): ReactElement {
    return (
        <ListFrame
            footer={
                <ListFooterText>
                    {t("games.local.limitNote", { count: MAX_LOCAL_GAMES })}
                </ListFooterText>
            }
        >
            {games.length === 0 ? (
                <ListNotice>{t("studiesPage.fromGame.emptyMessage")}</ListNotice>
            ) : (
                <ListRows aria-label={t("games.local.heading")}>
                    {games.map((game) => {
                        const { id } = game.record;
                        const rowId = `${LOCAL_ROW_PREFIX}${id}`;
                        const playing = inPlay.has(id);
                        return (
                            <ListRow key={id}>
                                <button
                                    type="button"
                                    ref={
                                        listReturn.selectedId === rowId
                                            ? listReturn.restore
                                            : undefined
                                    }
                                    disabled={playing}
                                    onClick={(event) => {
                                        listReturn.remember(rowId, event.currentTarget);
                                        onSelectGame(game);
                                    }}
                                    className={cn(
                                        listRowTargetClassName,
                                        "disabled:pointer-events-none disabled:opacity-50",
                                    )}
                                >
                                    <LocalGameRowText game={game} playing={playing} />
                                </button>
                            </ListRow>
                        );
                    })}
                </ListRows>
            )}
        </ListFrame>
    );
}

/** アカウントに保存した対局。押すと、その対局を研究ノートで開く。 */
function AccountGamesFrame({
    pages,
    listReturn,
    onSelectGame,
}: {
    pages: ReturnType<typeof useGameListPages>;
    listReturn: ListReturn;
    onSelectGame: (gameId: string) => void;
}): ReactElement {
    const { games } = pages;
    return (
        <ListFrame footer={<GameListFooter pages={pages} loginNextPath={SAVED_GAMES_PATH} />}>
            {games.length === 0 ? (
                <ListNotice>{t("studiesPage.fromGame.emptyMessage")}</ListNotice>
            ) : (
                <ListRows aria-label={t("games.local.accountHeading")}>
                    {games.map((game) => {
                        const rowId = `${ACCOUNT_ROW_PREFIX}${game.id}`;
                        return (
                            <ListRow key={game.id}>
                                <button
                                    type="button"
                                    ref={
                                        listReturn.selectedId === rowId
                                            ? listReturn.restore
                                            : undefined
                                    }
                                    onClick={(event) => {
                                        listReturn.remember(rowId, event.currentTarget);
                                        onSelectGame(game.id);
                                    }}
                                    className={listRowTargetClassName}
                                >
                                    <GameRecordSummaryContent game={game} />
                                </button>
                            </ListRow>
                        );
                    })}
                </ListRows>
            )}
        </ListFrame>
    );
}
