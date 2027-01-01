import type { GameRecordSummary } from "@shogi/api-contract";
import { t } from "@shogi/i18n";
import { ListNotice } from "@shogi/ui/components/list-footer";
import { ListFrame } from "@shogi/ui/components/list-frame";
import { ListRow, ListRows, listRowTargetClassName } from "@shogi/ui/primitives/list-row";
import { getRouteApi, Link, useRouter } from "@tanstack/react-router";
import { type ReactElement, useState } from "react";
import { HeaderNav } from "../../components/HeaderNav";
import { PageContainer } from "../../components/PageContainer";
import { PageHeader } from "../../components/PageHeader";
import { PageHeading } from "../../components/PageHeading";
import { PUBLIC_LIST_FRAMES } from "../../components/pageFrame";
import { useListReturn } from "../../hooks/useListReturn";
import { GameListFooter } from "./GameListFooter";
import { GameRecordSummaryContent } from "./GameRecordSummaryContent";
import { useGameListPages } from "./useGameListPages";

const routeApi = getRouteApi("/public/games");

export default function PublicGamesPage(): ReactElement {
    const loaderData = routeApi.useLoaderData() as {
        games: GameRecordSummary[];
        nextCursor: string | null;
        failed?: boolean;
    };
    const router = useRouter();
    const [isRetrying, setIsRetrying] = useState(false);
    const pages = useGameListPages("/api/public/games", loaderData);
    const { games } = pages;
    const { selectedId, remember, restore } = useListReturn();

    const retry = async (): Promise<void> => {
        setIsRetrying(true);
        await router.invalidate();
        setIsRetrying(false);
    };

    return (
        <>
            <PageHeader
                items={[
                    { label: t("seo.siteName"), to: "/" },
                    { label: t("seo.publicGames.label") },
                ]}
                right={<HeaderNav />}
            />
            <PageContainer {...PUBLIC_LIST_FRAMES.publicGames}>
                <PageHeading title={t("seo.publicGames.label")} />

                <ListFrame footer={<GameListFooter pages={pages} loginNextPath="/public/games" />}>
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
                    ) : isRetrying ? (
                        <ListNotice>{t("common.loadingMessage")}</ListNotice>
                    ) : loaderData.failed ? (
                        <ListNotice isError onRetry={() => void retry()}>
                            {t("app.router.loadPublicGamesError")}
                        </ListNotice>
                    ) : (
                        <ListNotice>{t("games.publicList.emptyMessage")}</ListNotice>
                    )}
                </ListFrame>
            </PageContainer>
        </>
    );
}
