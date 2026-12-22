import type { GameRecordSummary } from "@shogi/api-contract";
import { t } from "@shogi/i18n";
import { ListRow, ListRows, listRowTargetClassName } from "@shogi/ui/primitives/list-row";
import { getRouteApi, Link } from "@tanstack/react-router";
import type { ReactElement } from "react";
import { AuthRequiredCard } from "../../components/AuthRequiredCard";
import { HeaderNav } from "../../components/HeaderNav";
import { PageContainer } from "../../components/PageContainer";
import { PageHeader } from "../../components/PageHeader";
import { PageHeading, SECTION_TITLE_CLASS } from "../../components/PageHeading";
import { useLocalGames } from "../../hooks/useLocalGames";
import { GameRecordSummaryContent } from "./GameRecordSummaryContent";
import { LocalGamesSection } from "./LocalGamesSection";
import { useGameListPages } from "./useGameListPages";

const routeApi = getRouteApi("/games");

export default function GamesPage(): ReactElement {
    const loaderData = routeApi.useLoaderData() as {
        needsAuth: boolean;
        games: GameRecordSummary[];
        nextCursor: string | null;
        accountFailed?: boolean;
    };
    const accountFailed = loaderData.accountFailed === true;
    const { needsAuth, games, nextCursor, isLoadingMore, loadFailed, handleLoadMore } =
        useGameListPages("/api/games", loaderData);
    const hasLocalGames = useLocalGames().games.length > 0;

    return (
        <>
            <PageHeader
                items={[
                    { label: t("seo.siteName"), to: "/" },
                    { label: t("seo.record.games.label") },
                ]}
                right={<HeaderNav />}
            />
            <PageContainer>
                <PageHeading title={t("seo.record.games.label")} />

                <LocalGamesSection />

                {!needsAuth && (
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                        <h2 className={SECTION_TITLE_CLASS}>{t("games.local.accountHeading")}</h2>
                        {!accountFailed && (
                            <p className="text-xs text-wafuu-sumi-light">
                                {t("games.list.visibleCount", { count: games.length })}
                            </p>
                        )}
                    </div>
                )}

                {needsAuth && (
                    <AuthRequiredCard
                        title={t("games.list.loginHeading")}
                        detail={t("games.list.loginDescription")}
                        nextPath="/games"
                        subdued={hasLocalGames}
                    />
                )}

                {accountFailed && (
                    <p role="alert" className="text-sm text-destructive">
                        {t("app.router.loadMyGamesError")}
                    </p>
                )}

                {!needsAuth && !accountFailed && games.length === 0 && (
                    <p className="text-sm text-wafuu-sumi-light">{t("games.list.emptyMessage")}</p>
                )}

                {!needsAuth && games.length > 0 && (
                    <ListRows>
                        {games.map((game) => (
                            <ListRow key={game.id}>
                                <Link
                                    to="/games/$gameId"
                                    params={{ gameId: game.id }}
                                    className={listRowTargetClassName}
                                >
                                    <GameRecordSummaryContent game={game} />
                                </Link>
                            </ListRow>
                        ))}
                    </ListRows>
                )}

                {!needsAuth && loadFailed && (
                    <p role="alert" className="text-center text-sm text-destructive">
                        {t("games.pagination.loadError")}
                    </p>
                )}

                {!needsAuth && nextCursor && (
                    <div className="flex justify-center">
                        <button
                            type="button"
                            onClick={() => void handleLoadMore()}
                            disabled={isLoadingMore}
                            className="rounded-md border border-input px-6 py-2 text-sm font-medium text-wafuu-sumi transition-colors hover:bg-muted/50 disabled:pointer-events-none disabled:opacity-50"
                        >
                            {isLoadingMore
                                ? t("common.loadingMessage")
                                : t("common.loadMoreButton")}
                        </button>
                    </div>
                )}
            </PageContainer>
        </>
    );
}
