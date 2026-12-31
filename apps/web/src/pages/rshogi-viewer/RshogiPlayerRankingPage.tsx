import { cn } from "@shogi/design-system";
import { formatNumber, t } from "@shogi/i18n";
import type { RshogiPlayerList, RshogiPlayerSummary } from "@shogi/match-client";
import { fetchRshogiPlayerList } from "@shogi/match-client";
import { formatListDateTime } from "@shogi/ui/components/list-date-time";
import { ListFooterText, ListNotice, ListPageButtons } from "@shogi/ui/components/list-footer";
import { ListFrame } from "@shogi/ui/components/list-frame";
import { useListTopOnChange } from "@shogi/ui/components/list-scroll";
import { getRouteApi, Link, useRouter } from "@tanstack/react-router";
import type { ReactElement, ReactNode } from "react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { HeaderNav } from "../../components/HeaderNav";
import { PageContainer } from "../../components/PageContainer";
import { PageHeader } from "../../components/PageHeader";
import { PAGE_TITLE_CLASS } from "../../components/PageHeading";
import { PUBLIC_LIST_FRAMES } from "../../components/pageFrame";
import { ValuePlaceholder } from "../../components/ValuePlaceholder";
import { useListReturn } from "../../hooks/useListReturn";
import { resolveRshogiApiBaseUrl } from "../../lib/rshogiApiBaseUrl";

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
    return formatListDateTime(value) ?? t("viewerPage.ranking.unknownDate");
};

const COLUMNS_CLASS =
    "grid grid-cols-[2.25rem_minmax(0,1fr)_3.5rem] items-center px-3 sm:grid-cols-[4rem_minmax(0,1fr)_7rem_9rem_8rem] sm:px-5";

/** 概要の 1 項目。値が届くまでは、同じ高さの空の枠を置く。 */
function SummaryItem({
    label,
    value,
    className,
}: {
    label: string;
    value: ReactNode;
    className?: string;
}): ReactElement {
    return (
        <div className={cn("flex items-baseline gap-1.5 text-xs", className)}>
            <span className="shrink-0 whitespace-nowrap text-wafuu-sumi-light">{label}</span>
            {value === undefined ? (
                <ValuePlaceholder className="w-[3ch]" />
            ) : (
                <strong className="min-w-0 truncate font-medium tabular-nums text-wafuu-sumi">
                    {value}
                </strong>
            )}
        </div>
    );
}

export default function RshogiPlayerRankingPage(): ReactElement {
    const apiBaseUrl = resolveRshogiApiBaseUrl();
    const { page = 1 } = routeApi.useSearch();
    const navigate = routeApi.useNavigate();
    const router = useRouter();
    const rankingReturn = useListReturn();
    const [ranking, setRanking] = useState<RshogiPlayerList | null>(null);
    const [attempt, setAttempt] = useState(0);
    const [isLoading, setIsLoading] = useState(true);
    const [failedPage, setFailedPage] = useState<number | null>(null);
    const listRef = useRef<HTMLDivElement>(null);
    const openPage = (nextPage: number, replace = false): void =>
        void navigate({
            search: nextPage > 1 ? { page: nextPage } : {},
            replace,
            resetScroll: false,
        });

    const shownPage = useEffectEvent(() => ranking?.page);
    const replacePage = useEffectEvent((nextPage: number) => openPage(nextPage, true));

    useEffect(() => {
        if (shownPage() === page) {
            setIsLoading(false);
            return;
        }
        const { pathname } = router.latestLocation;
        const correctPage = (nextPage: number): void => {
            // 応答は、行を開き始めた後にも届く。開くのを取り消さない。
            if (router.latestLocation.pathname === pathname) replacePage(nextPage);
        };
        const controller = new AbortController();
        setIsLoading(true);
        setFailedPage(null);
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
                    correctPage(lastPage);
                    return;
                }
                setRanking(response);
            })
            .catch((error: unknown) => {
                if (controller.signal.aborted) return;
                console.error("レーティングの取得に失敗", error);
                setFailedPage(page);
                // 出したままの行を開いて戻ったときに、その行のページを開けるようにする。
                const shown = shownPage();
                if (shown !== undefined) correctPage(shown);
            })
            .finally(() => {
                if (!controller.signal.aborted) setIsLoading(false);
            });
        return () => controller.abort();
    }, [apiBaseUrl, page, attempt, router]);

    useListTopOnChange(listRef, ranking && `${ranking.page}`);

    const totalPages = ranking ? Math.max(1, Math.ceil(ranking.totalCount / ranking.pageSize)) : 1;
    const firstRank = ranking ? (ranking.page - 1) * ranking.pageSize + 1 : 1;
    const displayedPage = ranking?.page ?? page;
    const players = ranking?.players ?? [];
    const requestPage = (nextPage: number): void => {
        if (nextPage === page) setAttempt((current) => current + 1);
        else openPage(nextPage);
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
            <PageContainer {...PUBLIC_LIST_FRAMES.players}>
                <div className="flex items-end justify-between gap-3">
                    <h1 className={PAGE_TITLE_CLASS}>{t("seo.players.label")}</h1>
                    <Link
                        to="/rshogi-viewer"
                        className="shrink-0 text-sm text-wafuu-ai underline underline-offset-2 hover:text-wafuu-ai-light"
                    >
                        {t("viewerPage.ranking.gameListLink")}
                    </Link>
                </div>

                {/* 全体の数は、ページ外の選手も含めてサーバーが返す値を使う（全対局が二人制とは限らず、行の合計からは出せない）。 */}
                <section
                    className={cn(
                        "flex items-baseline gap-x-3 sm:gap-x-5",
                        failedPage !== null && !ranking && "invisible",
                    )}
                    aria-label={t("viewerPage.ranking.summaryLabel")}
                >
                    <SummaryItem
                        label={t("viewerPage.ranking.trackedPlayersLabel")}
                        value={ranking?.totalCount}
                    />
                    <SummaryItem
                        label={t("viewerPage.ranking.trackedGamesLabel")}
                        value={ranking?.totalGames}
                    />
                    <SummaryItem
                        className="min-w-0"
                        label={t("viewerPage.ranking.leaderLabel")}
                        value={ranking ? (ranking.leader?.displayName ?? "—") : undefined}
                    />
                </section>

                <ListFrame
                    scrollRef={listRef}
                    footer={
                        <nav
                            className="flex min-w-0 flex-1 items-center justify-between gap-2"
                            aria-label={t("viewerPage.ranking.paginationLabel")}
                        >
                            <ListFooterText isError={failedPage !== null && ranking !== null}>
                                {ranking &&
                                    (failedPage !== null
                                        ? t("viewerPage.ranking.listError")
                                        : `${displayedPage} / ${totalPages}`)}
                            </ListFooterText>
                            <ListPageButtons
                                previousLabel={t("viewerPage.ranking.higherRanksLink")}
                                nextLabel={t("viewerPage.ranking.lowerRanksLink")}
                                page={ranking?.page ?? null}
                                totalPages={totalPages}
                                isLoading={isLoading}
                                loadingPage={page}
                                failedPage={failedPage}
                                onRequestPage={requestPage}
                            />
                        </nav>
                    }
                >
                    <div
                        className={cn(
                            COLUMNS_CLASS,
                            "sticky top-0 z-10 border-b border-border bg-background py-2 text-xs text-wafuu-sumi-light",
                        )}
                    >
                        <span>{t("viewerPage.ranking.rankColumn")}</span>
                        <span>{t("viewerPage.ranking.playerColumn")}</span>
                        <span className="text-right">{t("viewerPage.ranking.ratingColumn")}</span>
                        <span className="hidden text-right sm:block">
                            {t("viewerPage.ranking.resultsColumn")}
                        </span>
                        <span className="hidden text-right sm:block">
                            {t("viewerPage.ranking.winRateColumn")}
                        </span>
                    </div>
                    {players.length === 0 &&
                        (isLoading ? (
                            <ListNotice>{t("viewerPage.ranking.loadingMessage")}</ListNotice>
                        ) : failedPage !== null ? (
                            <ListNotice isError onRetry={() => requestPage(page)}>
                                {t("viewerPage.ranking.listError")}
                            </ListNotice>
                        ) : (
                            <ListNotice>{t("viewerPage.ranking.emptyMessage")}</ListNotice>
                        ))}
                    {players.length > 0 && (
                        <ol
                            start={firstRank}
                            aria-label={t("viewerPage.ranking.rankingsLabel")}
                            aria-busy={isLoading || undefined}
                            className={cn(
                                "divide-y divide-border border-b border-border",
                                isLoading && "opacity-60",
                            )}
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
                                            className={cn(
                                                COLUMNS_CLASS,
                                                "min-h-14 py-2 transition-colors hover:bg-wafuu-washi-warm/60 focus-visible:focus-ring-inset",
                                            )}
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
                                                            {t("viewerPage.ranking.legacyLabel")}
                                                        </span>
                                                    )}
                                                </span>
                                                <span className="mt-0.5 block truncate text-xs text-wafuu-sumi-light">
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
                    {players.length > 0 && (
                        <p className="px-3 py-3 text-xs leading-6 text-wafuu-sumi-light sm:px-5">
                            {t("viewerPage.ranking.calculationNote", {
                                legacy: t("viewerPage.ranking.legacyLabel"),
                            })}
                        </p>
                    )}
                </ListFrame>
            </PageContainer>
        </>
    );
}
