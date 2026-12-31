import type { GameRecordSummary } from "@shogi/api-contract";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { ChoiceGroup } from "@shogi/ui/components/choice-group";
import { ListFooterText, ListMoreButton, ListNotice } from "@shogi/ui/components/list-footer";
import { ListFrame } from "@shogi/ui/components/list-frame";
import { ListRow, ListRows, listRowTargetClassName } from "@shogi/ui/primitives/list-row";
import { getRouteApi, Link, useRouter } from "@tanstack/react-router";
import { type ReactElement, useState } from "react";
import { AuthRequiredCard } from "../../components/AuthRequiredCard";
import { HeaderNav } from "../../components/HeaderNav";
import { LoginPromptRow } from "../../components/LoginPromptRow";
import { PageContainer } from "../../components/PageContainer";
import { PageHeader } from "../../components/PageHeader";
import { PAGE_TITLE_CLASS } from "../../components/PageHeading";
import { useListReturn } from "../../hooks/useListReturn";
import { useLocalGames } from "../../hooks/useLocalGames";
import { MAX_LOCAL_GAMES } from "../../lib/localGames";
import { GameRecordSummaryContent } from "./GameRecordSummaryContent";
import { LocalGameRows } from "./LocalGamesSection";
import { useGameListPages } from "./useGameListPages";

const routeApi = getRouteApi("/games");

export default function GamesPage(): ReactElement {
    const loaderData = routeApi.useLoaderData() as {
        needsAuth: boolean;
        games: GameRecordSummary[];
        nextCursor: string | null;
        accountFailed?: boolean;
    };
    const { from } = routeApi.useSearch();
    const navigate = routeApi.useNavigate();
    const router = useRouter();
    const [isRetrying, setIsRetrying] = useState(false);
    const { needsAuth, games, nextCursor, isLoadingMore, loadFailed, handleLoadMore } =
        useGameListPages("/api/games", loaderData);
    const accountFailed = loaderData.accountFailed === true;
    const { games: localGames, inPlay } = useLocalGames();
    const listReturn = useListReturn();
    const view = from ?? (needsAuth && localGames.length > 0 ? "local" : "account");

    const retryAccount = async (): Promise<void> => {
        setIsRetrying(true);
        await router.invalidate();
        setIsRetrying(false);
    };

    const localFrame = (
        <ListFrame
            key="local"
            footer={
                <ListFooterText>
                    {t("games.local.limitNote", { count: MAX_LOCAL_GAMES })}
                </ListFooterText>
            }
        >
            {localGames.length > 0 ? (
                <LocalGameRows games={localGames} inPlay={inPlay} listReturn={listReturn} />
            ) : (
                <ListNotice>{t("games.list.emptyMessage")}</ListNotice>
            )}
        </ListFrame>
    );

    const accountFrame = (
        <ListFrame
            key="account"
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
                <ListRows aria-label={t("games.local.accountHeading")}>
                    {games.map((game) => (
                        <ListRow key={game.id}>
                            <Link
                                to="/games/$gameId"
                                params={{ gameId: game.id }}
                                ref={
                                    listReturn.selectedId === game.id
                                        ? listReturn.restore
                                        : undefined
                                }
                                onClick={(event) =>
                                    listReturn.remember(game.id, event.currentTarget)
                                }
                                className={listRowTargetClassName}
                            >
                                <GameRecordSummaryContent game={game} />
                            </Link>
                        </ListRow>
                    ))}
                </ListRows>
            ) : isRetrying ? (
                <ListNotice>{t("common.loadingMessage")}</ListNotice>
            ) : accountFailed ? (
                <ListNotice isError onRetry={() => void retryAccount()}>
                    {t("app.router.loadMyGamesError")}
                </ListNotice>
            ) : (
                <ListNotice>
                    {needsAuth ? t("games.list.accountLoginHint") : t("games.list.emptyMessage")}
                </ListNotice>
            )}
        </ListFrame>
    );

    const isLoginOnly = needsAuth && localGames.length === 0;

    return (
        <>
            <PageHeader
                items={[
                    { label: t("seo.siteName"), to: "/" },
                    { label: t("seo.record.games.label") },
                ]}
                right={<HeaderNav />}
            />
            <PageContainer fill>
                <div className="flex items-center justify-between gap-3">
                    {/* 狭い幅では切り替えと並ばないので、現在地はパンくずに任せる。 */}
                    <h1 className={cn(PAGE_TITLE_CLASS, !isLoginOnly && "max-sm:sr-only")}>
                        {t("seo.record.games.label")}
                    </h1>
                    {!isLoginOnly && (
                        <ChoiceGroup
                            size="sm"
                            steadyWidth
                            value={view}
                            onChange={(next) =>
                                void navigate({
                                    search: { from: next },
                                    replace: true,
                                    resetScroll: false,
                                })
                            }
                            optionClassName="max-md:min-h-10"
                            options={[
                                { value: "account", label: t("games.local.accountHeading") },
                                { value: "local", label: t("games.local.heading") },
                            ]}
                        />
                    )}
                </div>
                {isLoginOnly ? (
                    <AuthRequiredCard nextPath="/games" />
                ) : (
                    <>
                        {needsAuth && <LoginPromptRow nextPath="/games" />}
                        {view === "local" ? localFrame : accountFrame}
                    </>
                )}
            </PageContainer>
        </>
    );
}
