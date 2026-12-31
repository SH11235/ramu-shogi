import { formatDateTime, formatNumber, t } from "@shogi/i18n";
import type { RshogiPlayerList, RshogiPlayerSummary } from "@shogi/match-client";
import { fetchRshogiPlayerList } from "@shogi/match-client";
import { ListPageButton } from "@shogi/ui/primitives/list-row";
import { getRouteApi, Link } from "@tanstack/react-router";
import type { ReactElement } from "react";
import { useEffect, useState } from "react";
import { HeaderNav } from "../../components/HeaderNav";
import { PageContainer } from "../../components/PageContainer";
import { PageHeader } from "../../components/PageHeader";
import { PAGE_TITLE_CLASS } from "../../components/PageHeading";
import { StatusBanner } from "../../components/StatusBanner";
import { resolveRshogiApiBaseUrl } from "../../lib/rshogiApiBaseUrl";
import { usePlayerListReturn } from "./usePlayerListReturn";

const PAGE_SIZE = 50;
const routeApi = getRouteApi("/rshogi-viewer/players");

const formatRate = (rating: number): string => formatNumber(Math.round(rating));

const winRate = (player: RshogiPlayerSummary): string => {
    if (player.games === 0) return "—";
    return formatNumber(player.wins / player.games, {
        style: "percent",
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
    });
};

const lastPlayed = (value: number | undefined): string => {
    if (value === undefined) return t("viewerPage.ranking.noGamesMessage");
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return t("viewerPage.ranking.unknownDate");
    return formatDateTime(date, {
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
    });
};

export default function RshogiPlayerRankingPage(): ReactElement {
    const apiBaseUrl = resolveRshogiApiBaseUrl();
    const { page = 1 } = routeApi.useSearch();
    const navigate = routeApi.useNavigate();
    const rankingReturn = usePlayerListReturn();
    const [ranking, setRanking] = useState<RshogiPlayerList | null>(null);
    const [attempt, setAttempt] = useState(0);
    const [isLoading, setIsLoading] = useState(true);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);

    useEffect(() => {
        const controller = new AbortController();
        setIsLoading(true);
        setErrorMessage(null);
        void fetchRshogiPlayerList({
            baseUrl: apiBaseUrl,
            page,
            pageSize: PAGE_SIZE,
            signal: controller.signal,
        })
            .then((response) => {
                if (controller.signal.aborted) return;
                const lastPage = Math.max(1, Math.ceil(response.totalCount / response.pageSize));
                if (page > lastPage) {
                    void navigate({
                        search: lastPage > 1 ? { page: lastPage } : {},
                        replace: true,
                        resetScroll: false,
                    });
                    return;
                }
                setRanking(response);
            })
            .catch((error: unknown) => {
                if (!controller.signal.aborted) {
                    setErrorMessage(
                        error instanceof Error
                            ? error.message
                            : t("viewerPage.ranking.loadError", { detail: String(error) }),
                    );
                }
            })
            .finally(() => {
                if (!controller.signal.aborted) setIsLoading(false);
            });
        return () => controller.abort();
    }, [apiBaseUrl, page, navigate, attempt]);

    const players = ranking?.players ?? [];
    // player.games の合計を 2 で割る方法は全対局が二人制という前提に依存するため、
    // 全体集計はページ外の選手も含めてサーバが返す値を使う。
    const totals = {
        players: ranking?.totalCount ?? 0,
        games: ranking?.totalGames ?? 0,
        leader: ranking?.leader,
    };
    const totalPages = ranking ? Math.max(1, Math.ceil(ranking.totalCount / ranking.pageSize)) : 1;
    const firstRank = ranking ? (ranking.page - 1) * ranking.pageSize + 1 : 1;
    const displayedPage = ranking?.page ?? page;
    const requestPage = (nextPage: number): void => {
        if (nextPage === page) setAttempt((current) => current + 1);
        else void navigate({ search: nextPage > 1 ? { page: nextPage } : {}, resetScroll: false });
    };

    return (
        <>
            <PageHeader
                items={[
                    { label: t("seo.siteName"), to: "/" },
                    { label: t("seo.record.viewer.label"), to: "/rshogi-viewer" },
                    { label: t("seo.players.label") },
                ]}
                right={<HeaderNav />}
            />
            <PageContainer width="wide" className="gap-5">
                <div className="flex flex-wrap items-end justify-between gap-3">
                    <h1 className={PAGE_TITLE_CLASS}>{t("seo.players.label")}</h1>
                    <Link
                        to="/rshogi-viewer"
                        className="text-sm text-wafuu-ai underline underline-offset-2 hover:text-wafuu-ai-light"
                    >
                        {t("viewerPage.ranking.gameListLink")}
                    </Link>
                </div>

                {errorMessage && (
                    <StatusBanner variant="error" onRetry={() => requestPage(page)}>
                        {errorMessage}
                    </StatusBanner>
                )}

                <section
                    className="flex flex-wrap items-baseline gap-x-3 gap-y-1 pb-0.5 sm:gap-x-5"
                    aria-label={t("viewerPage.ranking.summaryLabel")}
                >
                    <div className="flex max-w-full items-baseline gap-1.5">
                        <span className="shrink-0 whitespace-nowrap text-xs text-wafuu-sumi-light">
                            {t("viewerPage.ranking.trackedPlayersLabel")}
                        </span>
                        <strong className="font-mono text-xs font-medium tabular-nums text-wafuu-sumi">
                            {totals.players}
                        </strong>
                    </div>
                    <div className="flex max-w-full items-baseline gap-1.5">
                        <span className="shrink-0 whitespace-nowrap text-xs text-wafuu-sumi-light">
                            {t("viewerPage.ranking.trackedGamesLabel")}
                        </span>
                        <strong className="font-mono text-xs font-medium tabular-nums text-wafuu-sumi">
                            {totals.games}
                        </strong>
                    </div>
                    <div className="flex max-w-full items-baseline gap-1.5">
                        <span className="shrink-0 whitespace-nowrap text-xs text-wafuu-sumi-light">
                            {t("viewerPage.ranking.leaderLabel")}
                        </span>
                        <strong className="min-w-0 wrap-anywhere text-xs font-medium text-wafuu-sumi">
                            {totals.leader?.displayName ?? "—"}
                        </strong>
                    </div>
                </section>

                <div className="flex flex-col gap-3">
                    <section className="border-b border-border">
                        <div className="grid grid-cols-[3rem_minmax(0,1fr)_5rem] items-center border-b border-border px-3 py-2 text-xs text-wafuu-sumi-light sm:grid-cols-[4rem_minmax(0,1fr)_7rem_9rem_8rem] sm:px-5">
                            <span>{t("viewerPage.ranking.rankColumn")}</span>
                            <span>{t("viewerPage.ranking.playerColumn")}</span>
                            <span className="text-right">
                                {t("viewerPage.ranking.ratingColumn")}
                            </span>
                            <span className="hidden text-right sm:block">
                                {t("viewerPage.ranking.resultsColumn")}
                            </span>
                            <span className="hidden text-right sm:block">
                                {t("viewerPage.ranking.winRateColumn")}
                            </span>
                        </div>
                        {isLoading && (
                            <div
                                className="px-5 py-12 text-center text-sm text-wafuu-sumi-light"
                                aria-live="polite"
                            >
                                {t("viewerPage.ranking.loadingMessage")}
                            </div>
                        )}
                        {!isLoading && players.length === 0 && !errorMessage && (
                            <div className="px-5 py-12 text-center text-sm text-wafuu-sumi-light">
                                {t("viewerPage.ranking.emptyMessage")}
                            </div>
                        )}
                        {!isLoading && players.length > 0 && (
                            <ol
                                start={firstRank}
                                aria-label={t("viewerPage.ranking.rankingsLabel")}
                                className="divide-y divide-border"
                            >
                                {players.map((player, index) => {
                                    const rank = firstRank + index;
                                    return (
                                        <li key={player.playerId}>
                                            <Link
                                                to="/rshogi-viewer/players/$playerId"
                                                search={
                                                    displayedPage > 1
                                                        ? { rankingPage: displayedPage }
                                                        : {}
                                                }
                                                params={{ playerId: player.playerId }}
                                                ref={
                                                    displayedPage === page &&
                                                    rankingReturn.selectedId === player.playerId
                                                        ? rankingReturn.restore
                                                        : undefined
                                                }
                                                onClick={(event) => {
                                                    if (
                                                        event.button === 0 &&
                                                        !event.metaKey &&
                                                        !event.ctrlKey &&
                                                        !event.altKey &&
                                                        !event.shiftKey
                                                    ) {
                                                        rankingReturn.remember(
                                                            player.playerId,
                                                            event.currentTarget,
                                                        );
                                                    }
                                                }}
                                                className="grid min-h-14 grid-cols-[3rem_minmax(0,1fr)_5rem] items-center px-3 py-2 transition-colors hover:bg-wafuu-washi-warm/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:grid-cols-[4rem_minmax(0,1fr)_7rem_9rem_8rem] sm:px-5"
                                            >
                                                <span
                                                    className={
                                                        rank <= 3
                                                            ? "font-mono text-sm font-semibold text-wafuu-sumi"
                                                            : "font-mono text-sm text-wafuu-sumi-light"
                                                    }
                                                >
                                                    {String(rank).padStart(2, "0")}
                                                </span>
                                                <span className="min-w-0">
                                                    <span className="flex items-center gap-2">
                                                        <strong className="truncate text-base font-medium text-wafuu-sumi">
                                                            {player.displayName}
                                                        </strong>
                                                        {player.legacy && (
                                                            <span className="shrink-0 text-xs text-wafuu-sumi-light">
                                                                {t(
                                                                    "viewerPage.ranking.legacyLabel",
                                                                )}
                                                            </span>
                                                        )}
                                                    </span>
                                                    <span className="mt-0.5 block text-xs text-wafuu-sumi-light">
                                                        {t("viewerPage.ranking.playerActivity", {
                                                            count: player.games,
                                                            date: lastPlayed(player.lastPlayedAtMs),
                                                        })}
                                                    </span>
                                                </span>
                                                <strong className="text-right font-mono text-sm font-semibold tabular-nums text-wafuu-sumi">
                                                    {formatRate(player.rating)}
                                                </strong>
                                                <span className="hidden text-right font-mono text-sm tabular-nums text-wafuu-sumi-light sm:block">
                                                    {player.wins}–{player.losses}–{player.draws}
                                                </span>
                                                <span className="hidden text-right font-mono text-sm tabular-nums text-wafuu-sumi-light sm:block">
                                                    {winRate(player)}
                                                </span>
                                            </Link>
                                        </li>
                                    );
                                })}
                            </ol>
                        )}
                    </section>

                    {totalPages > 1 && (
                        <nav
                            className="grid grid-cols-[1fr_auto_1fr] items-center"
                            aria-label={t("viewerPage.ranking.paginationLabel")}
                        >
                            <ListPageButton
                                className="justify-self-start"
                                onClick={() => requestPage(Math.max(1, displayedPage - 1))}
                                disabled={displayedPage <= 1 || isLoading}
                            >
                                {t("viewerPage.ranking.higherRanksLink")}
                            </ListPageButton>
                            <span className="font-mono text-xs text-wafuu-sumi-light">
                                {displayedPage} / {totalPages}
                            </span>
                            <ListPageButton
                                className="justify-self-end"
                                onClick={() => requestPage(Math.min(totalPages, displayedPage + 1))}
                                disabled={displayedPage >= totalPages || isLoading}
                            >
                                {t("viewerPage.ranking.lowerRanksLink")}
                            </ListPageButton>
                        </nav>
                    )}
                </div>

                <p className="text-xs leading-6 text-wafuu-sumi-light">
                    {t("viewerPage.ranking.calculationNote", {
                        legacy: t("viewerPage.ranking.legacyLabel"),
                    })}
                </p>
            </PageContainer>
        </>
    );
}
