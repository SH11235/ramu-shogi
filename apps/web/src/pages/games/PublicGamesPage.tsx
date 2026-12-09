import type { GameRecordSummary } from "@shogi/api-contract";
import { t } from "@shogi/i18n";
import { ListRow, ListRows, listRowTargetClassName } from "@shogi/ui/components/list-row";
import { getRouteApi, Link } from "@tanstack/react-router";
import type { ReactElement } from "react";
import { HeaderNav } from "../../components/HeaderNav";
import { PageContainer } from "../../components/PageContainer";
import { PageHeader } from "../../components/PageHeader";
import { PageHeading } from "../../components/PageHeading";
import { GameRecordSummaryContent } from "./GameRecordSummaryContent";

import { useGameListPages } from "./useGameListPages";

const routeApi = getRouteApi("/public/games");

export default function PublicGamesPage(): ReactElement {
    const loaderData = routeApi.useLoaderData() as {
        games: GameRecordSummary[];
        nextCursor: string | null;
    };
    const { games, nextCursor, isLoadingMore, loadFailed, handleLoadMore } = useGameListPages(
        "/api/public/games",
        loaderData,
    );

    return (
        <>
            <PageHeader
                items={[
                    { label: t("seo.siteName"), to: "/" },
                    { label: t("seo.publicGames.label") },
                ]}
                right={<HeaderNav />}
            />
            <PageContainer>
                <PageHeading title={t("seo.publicGames.label")} />

                {games.length === 0 && (
                    <p className="text-sm text-wafuu-sumi-light">
                        {t("games.publicList.emptyMessage")}
                    </p>
                )}

                {games.length > 0 && (
                    <ListRows>
                        {games.map((game) => (
                            <ListRow key={game.publicId ?? game.id}>
                                <Link
                                    to="/public/games/$publicId"
                                    params={{ publicId: game.publicId ?? "" }}
                                    className={listRowTargetClassName}
                                >
                                    <GameRecordSummaryContent game={game} showOwnership={false} />
                                </Link>
                            </ListRow>
                        ))}
                    </ListRows>
                )}

                {loadFailed && (
                    <p role="alert" className="text-center text-sm text-destructive">
                        {t("games.pagination.loadError")}
                    </p>
                )}

                {nextCursor && (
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
