import type { GameRecordSummary } from "@shogi/api-contract";
import { t } from "@shogi/i18n";
import { ListFooterText, ListMoreButton, ListNotice } from "@shogi/ui/components/list-footer";
import { ListFrame } from "@shogi/ui/components/list-frame";
import { ListRow, ListRows, listRowTargetClassName } from "@shogi/ui/primitives/list-row";
import { getRouteApi, Link } from "@tanstack/react-router";
import type { ReactElement } from "react";
import { HeaderNav } from "../../components/HeaderNav";
import { PageContainer } from "../../components/PageContainer";
import { PageHeader } from "../../components/PageHeader";
import { PageHeading } from "../../components/PageHeading";
import { useListReturn } from "../../hooks/useListReturn";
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
    const { selectedId, remember, restore } = useListReturn();

    return (
        <>
            <PageHeader
                items={[
                    { label: t("seo.siteName"), to: "/" },
                    { label: t("seo.publicGames.label") },
                ]}
                right={<HeaderNav />}
            />
            <PageContainer fill>
                <PageHeading title={t("seo.publicGames.label")} />

                <ListFrame
                    footer={
                        <>
                            <ListFooterText isError={loadFailed}>
                                {loadFailed
                                    ? t("games.pagination.loadError")
                                    : games.length > 0 &&
                                      t("games.list.visibleCount", { count: games.length })}
                            </ListFooterText>
                            <ListMoreButton
                                hasMore={nextCursor !== null}
                                isLoading={isLoadingMore}
                                failed={loadFailed}
                                onLoadMore={() => void handleLoadMore()}
                            />
                        </>
                    }
                >
                    {games.length > 0 ? (
                        <ListRows>
                            {games.map((game) => {
                                const publicId = game.publicId ?? "";
                                return (
                                    <ListRow key={game.publicId ?? game.id}>
                                        <Link
                                            to="/public/games/$publicId"
                                            params={{ publicId }}
                                            ref={selectedId === publicId ? restore : undefined}
                                            onClick={(event) =>
                                                remember(publicId, event.currentTarget)
                                            }
                                            className={listRowTargetClassName}
                                        >
                                            <GameRecordSummaryContent
                                                game={game}
                                                showOwnership={false}
                                            />
                                        </Link>
                                    </ListRow>
                                );
                            })}
                        </ListRows>
                    ) : (
                        <ListNotice>{t("games.publicList.emptyMessage")}</ListNotice>
                    )}
                </ListFrame>
            </PageContainer>
        </>
    );
}
