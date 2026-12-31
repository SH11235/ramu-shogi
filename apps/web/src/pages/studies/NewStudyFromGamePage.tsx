import type { GameRecordSummary, GetGameResponse, ListGamesResponse } from "@shogi/api-contract";
import { cn } from "@shogi/design-system";
import { type SimpleMessageId, t } from "@shogi/i18n";
import { fetchRshogiGame } from "@shogi/match-client";
import { RshogiCsaGameBrowser, type RshogiGameBrowserSearch } from "@shogi/ui/game-viewer/browser";
import { ListRow, ListRows, listRowTargetClassName } from "@shogi/ui/primitives/list-row";
import { getRouteApi, useNavigate } from "@tanstack/react-router";
import type { KeyboardEvent, ReactElement } from "react";
import { useEffect, useRef, useState } from "react";
import { AuthRequiredCard } from "../../components/AuthRequiredCard";
import { HeaderNav } from "../../components/HeaderNav";
import { PageContainer } from "../../components/PageContainer";
import { PageHeader } from "../../components/PageHeader";
import { PageHeading, SECTION_TITLE_CLASS } from "../../components/PageHeading";
import { useLocalGames } from "../../hooks/useLocalGames";
import { useOpenStudy } from "../../hooks/useOpenStudy";
import { type LocalGame, localGamesInPlay } from "../../lib/localGames";
import {
    canOpenGameRecordAsStudy,
    openStudyFromGameRecord,
    openStudyFromLocalGame,
    openStudyFromRshogiGame,
} from "../../lib/studyEntry";
import { GameRecordSummaryContent } from "../games/GameRecordSummaryContent";
import { LocalGameRowText } from "../games/LocalGamesSection";
import { localGameTitle } from "../games/localGameText";

const routeApi = getRouteApi("/studies/new");

/** どこの棋譜から選ぶか。`rshogi` は観戦の棋譜、`games` はマイ棋譜。 */
export type NewStudySource = "rshogi" | "games";

const SOURCES: { id: NewStudySource; label: SimpleMessageId }[] = [
    { id: "rshogi", label: "studiesPage.fromGame.viewerTab" },
    { id: "games", label: "studiesPage.fromGame.savedGamesTab" },
];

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
    const { openStudy, isBusy, error } = useOpenStudy();
    // 絞り込みは、この画面の中だけで持つ（URL に置くのは、どちらの棋譜から選ぶかだけ）。
    const [rshogiSearch, setRshogiSearch] = useState<RshogiGameBrowserSearch>({});
    const rshogiApiBaseUrl = resolveRshogiApiBaseUrl();

    const openRshogiGame = (gameId: string): void => {
        void openStudy(async () =>
            openStudyFromRshogiGame(await fetchRshogiGame(gameId, { baseUrl: rshogiApiBaseUrl })),
        );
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
                    { label: t("seo.feature.studies.label"), to: "/studies" },
                    { label: t("studiesPage.fromGame.breadcrumbLabel") },
                ]}
                right={<HeaderNav />}
            />
            <PageContainer fill>
                <PageHeading
                    title={t("studiesPage.fromGame.heading")}
                    description={t("studiesPage.fromGame.description")}
                />

                <div
                    role="tablist"
                    aria-label={t("studiesPage.fromGame.tabsLabel")}
                    className="grid grid-cols-2 gap-1 rounded-lg border border-border bg-wafuu-washi-warm p-1 sm:max-w-md"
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

                {/* 用意している間と失敗したときの知らせ。一覧の上に場所を取らないよう、画面の上に重ねる。 */}
                {(isBusy || error) && (
                    <div className="pointer-events-none fixed inset-x-0 top-14 z-40 flex justify-center px-3">
                        {isBusy ? (
                            <output
                                aria-live="polite"
                                className="rounded-lg border border-border bg-card px-4 py-2 text-sm text-wafuu-sumi shadow-panel"
                            >
                                {t("studiesPage.fromGame.preparingMessage")}
                            </output>
                        ) : (
                            <p
                                role="alert"
                                className="rounded-lg border border-status-warning-border bg-status-warning-bg px-4 py-2 text-sm text-status-warning shadow-panel"
                            >
                                {error}
                            </p>
                        )}
                    </div>
                )}

                <div
                    id="new-study-tabpanel"
                    role="tabpanel"
                    aria-labelledby={`new-study-tab-${source}`}
                    inert={isBusy}
                    className={cn(
                        "flex flex-1 flex-col page-fill:min-h-0",
                        source === "games" && "page-fill:overflow-y-auto",
                        isBusy && "opacity-60",
                    )}
                >
                    {source === "rshogi" ? (
                        <RshogiCsaGameBrowser
                            apiBaseUrl={rshogiApiBaseUrl}
                            search={rshogiSearch}
                            onSearchChange={setRshogiSearch}
                            onSelectGame={openRshogiGame}
                        />
                    ) : (
                        <SavedGamesPicker
                            onSelectLocal={openLocalGame}
                            onSelectAccount={openOwnGame}
                        />
                    )}
                </div>
            </PageContainer>
        </>
    );
}

type OwnGamesState =
    | { status: "loading" }
    | { status: "needsAuth" }
    | { status: "error" }
    | { status: "ready"; games: GameRecordSummary[]; nextCursor: string | null };

const fetchOwnGames = async (cursor: string | null, signal?: AbortSignal) => {
    const query = cursor ? `?${new URLSearchParams({ cursor }).toString()}` : "";
    const response = await fetch(`/api/games${query}`, { credentials: "same-origin", signal });
    if (response.status === 401) return "needsAuth" as const;
    if (!response.ok) throw new Error(t("studiesPage.fromGame.loadListError"));
    return (await response.json()) as ListGamesResponse;
};

/** マイ棋譜の一覧。この端末の対局はログインしなくても選べる。 */
function SavedGamesPicker({
    onSelectLocal,
    onSelectAccount,
}: {
    onSelectLocal: (game: LocalGame) => void;
    onSelectAccount: (gameId: string) => void;
}): ReactElement {
    const { games, inPlay } = useLocalGames();
    if (games.length === 0) return <OwnGamesPicker onSelectGame={onSelectAccount} />;
    return (
        <div className="flex flex-col gap-6">
            <section aria-labelledby="local-picker-heading" className="flex flex-col gap-2">
                <h2 id="local-picker-heading" className={SECTION_TITLE_CLASS}>
                    {t("games.local.heading")}
                </h2>
                <ListRows>
                    {games.map((game) => {
                        const playing = inPlay.has(game.record.id);
                        return (
                            <ListRow key={game.record.id}>
                                <button
                                    type="button"
                                    disabled={playing}
                                    onClick={() => onSelectLocal(game)}
                                    aria-label={t("studiesPage.fromGame.openRecordButton", {
                                        players: localGameTitle(game.record),
                                    })}
                                    aria-describedby={`local-game-state-${game.record.id}`}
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
            </section>
            <OwnGamesPicker onSelectGame={onSelectAccount} belowLocalGames />
        </div>
    );
}

/** アカウントに保存した対局の一覧。押すと、その対局を研究ノートで開く。 */
function OwnGamesPicker({
    onSelectGame,
    belowLocalGames = false,
}: {
    onSelectGame: (gameId: string) => void;
    /** 端末の対局の下に並べる（見出しを付け、ログインの案内は控えめにする） */
    belowLocalGames?: boolean;
}): ReactElement {
    const [state, setState] = useState<OwnGamesState>({ status: "loading" });
    const [isLoadingMore, setIsLoadingMore] = useState(false);
    const [loadMoreFailed, setLoadMoreFailed] = useState(false);
    // 画面を離れたら、続きの取得も止める。
    const loadMoreControllerRef = useRef<AbortController | null>(null);
    useEffect(() => () => loadMoreControllerRef.current?.abort(), []);

    useEffect(() => {
        const controller = new AbortController();
        fetchOwnGames(null, controller.signal)
            .then((result) => {
                if (controller.signal.aborted) return;
                setState(
                    result === "needsAuth"
                        ? { status: "needsAuth" }
                        : { status: "ready", games: result.games, nextCursor: result.nextCursor },
                );
            })
            .catch(() => {
                if (!controller.signal.aborted) setState({ status: "error" });
            });
        return () => controller.abort();
    }, []);

    const loadMore = async (): Promise<void> => {
        if (state.status !== "ready" || !state.nextCursor || isLoadingMore) return;
        setIsLoadingMore(true);
        setLoadMoreFailed(false);
        const controller = new AbortController();
        loadMoreControllerRef.current = controller;
        try {
            const result = await fetchOwnGames(state.nextCursor, controller.signal);
            setState((current) =>
                result === "needsAuth"
                    ? { status: "needsAuth" }
                    : current.status === "ready"
                      ? {
                            status: "ready",
                            games: [...current.games, ...result.games],
                            nextCursor: result.nextCursor,
                        }
                      : current,
            );
        } catch {
            // 続きだけが取れなかったときは、表示できている対局を残して、押し直せるようにする。
            if (!controller.signal.aborted) setLoadMoreFailed(true);
        } finally {
            if (!controller.signal.aborted) setIsLoadingMore(false);
        }
    };

    if (state.status === "loading") {
        return (
            <p className="text-sm text-wafuu-sumi-light">{t("common.loadingEllipsisMessage")}</p>
        );
    }
    if (state.status === "needsAuth") {
        return <AuthRequiredCard nextPath="/studies/new?from=games" subdued={belowLocalGames} />;
    }
    const content =
        state.status === "error" ? (
            <p role="alert" className="text-sm text-destructive">
                {t("studiesPage.fromGame.retryLoadListMessage")}
            </p>
        ) : state.games.length === 0 ? (
            <p className="text-sm text-wafuu-sumi-light">
                {t("studiesPage.fromGame.emptyMessage")}
            </p>
        ) : (
            <div className="flex flex-col gap-4">
                <ListRows>
                    {state.games.map((game) => (
                        <ListRow key={game.id}>
                            <button
                                type="button"
                                onClick={() => onSelectGame(game.id)}
                                aria-label={t("studiesPage.fromGame.openRecordButton", {
                                    players: game.participants
                                        .map((participant) => participant.displayNameSnapshot)
                                        .join(t("studiesPage.fromGame.versusSeparator")),
                                })}
                                className={listRowTargetClassName}
                            >
                                <GameRecordSummaryContent game={game} />
                            </button>
                        </ListRow>
                    ))}
                </ListRows>
                {state.nextCursor && (
                    <div className="flex flex-col items-center gap-2">
                        {loadMoreFailed && (
                            <p role="alert" className="text-sm text-destructive">
                                {t("studiesPage.fromGame.loadMoreError")}
                            </p>
                        )}
                        <button
                            type="button"
                            onClick={() => void loadMore()}
                            disabled={isLoadingMore}
                            className="rounded-md border border-input px-6 py-2 text-sm font-medium text-wafuu-sumi transition-colors hover:bg-muted/50 disabled:pointer-events-none disabled:opacity-50"
                        >
                            {isLoadingMore
                                ? t("common.loadingEllipsisMessage")
                                : t("common.loadMoreButton")}
                        </button>
                    </div>
                )}
            </div>
        );
    if (!belowLocalGames) return content;
    return (
        <section aria-labelledby="account-picker-heading" className="flex flex-col gap-2">
            <h2 id="account-picker-heading" className={SECTION_TITLE_CLASS}>
                {t("games.local.accountHeading")}
            </h2>
            {content}
        </section>
    );
}
