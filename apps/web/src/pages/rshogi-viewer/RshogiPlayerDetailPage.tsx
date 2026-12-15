import { cn } from "@shogi/design-system";
import { formatNumber, t } from "@shogi/i18n";
import type { RshogiPlayerDetail } from "@shogi/match-client";
import { fetchRshogiPlayerDetail, RshogiPlayerNotFoundError } from "@shogi/match-client";
import { RshogiCsaGameList } from "@shogi/ui/components/rshogi-csa-game-list";
import { getRouteApi, Link, useNavigate, useRouter } from "@tanstack/react-router";
import type { ReactElement } from "react";
import { useEffect, useRef, useState } from "react";
import { HeaderNav } from "../../components/HeaderNav";
import { PageContainer } from "../../components/PageContainer";
import { PageHeader } from "../../components/PageHeader";
import { PAGE_TITLE_CLASS, SECTION_TITLE_CLASS } from "../../components/PageHeading";
import { StatusBanner } from "../../components/StatusBanner";
import { resolveNnueLabBaseUrl } from "../../lib/nnueLabBaseUrl";
import { resolveRshogiApiBaseUrl } from "../../lib/rshogiApiBaseUrl";
import { usePlayerListReturn } from "./usePlayerListReturn";

const PAGE_SIZE = 20;
const routeApi = getRouteApi("/rshogi-viewer/players/$playerId");

type NnueLabExperiment = {
    tenant_slug: string;
    experiment_id: string;
    experiment_name: string;
};

export default function RshogiPlayerDetailPage(): ReactElement {
    const { playerId } = routeApi.useParams();
    const { page = 1, rankingPage } = routeApi.useSearch();
    const navigatePage = routeApi.useNavigate();
    const rankingSearch = rankingPage ? { page: rankingPage } : undefined;
    const navigate = useNavigate();
    const router = useRouter();
    const archiveReturn = usePlayerListReturn();
    const apiBaseUrl = resolveRshogiApiBaseUrl();
    const nnueLabBaseUrl = resolveNnueLabBaseUrl();
    const archiveRef = useRef<HTMLHeadingElement>(null);
    const pendingPageFocusRef = useRef<{ playerId: string; page: number } | null>(null);
    const [detail, setDetail] = useState<RshogiPlayerDetail | null>(null);
    const [nnueLabExperiment, setNnueLabExperiment] = useState<NnueLabExperiment | null>(null);
    const [attempt, setAttempt] = useState(0);
    const [isLoading, setIsLoading] = useState(true);
    const [loadError, setLoadError] = useState<Error | null>(null);

    // route の playerId が変わったら旧 player の詳細と nnue-lab カードを即座に
    // 破棄する (新詳細の取得が失敗しても旧 player の情報が残らないように)。
    const [renderedPlayerId, setRenderedPlayerId] = useState(playerId);
    if (renderedPlayerId !== playerId) {
        setRenderedPlayerId(playerId);
        setDetail(null);
        setNnueLabExperiment(null);
    }

    useEffect(() => {
        pendingPageFocusRef.current = null;
    }, [playerId]);

    useEffect(() => {
        const controller = new AbortController();
        setIsLoading(true);
        setLoadError(null);
        void fetchRshogiPlayerDetail(playerId, {
            baseUrl: apiBaseUrl,
            page,
            pageSize: PAGE_SIZE,
            signal: controller.signal,
        })
            .then((response) => {
                if (controller.signal.aborted) return;
                const lastPage = Math.max(1, Math.ceil(response.totalCount / response.pageSize));
                if (page > lastPage) {
                    void navigatePage({
                        search: { rankingPage, page: lastPage > 1 ? lastPage : undefined },
                        replace: true,
                        resetScroll: false,
                    });
                    return;
                }
                setDetail(response);
            })
            .catch((error: unknown) => {
                if (!controller.signal.aborted) {
                    pendingPageFocusRef.current = null;
                    if (error instanceof RshogiPlayerNotFoundError) setDetail(null);
                    setLoadError(
                        error instanceof Error
                            ? error
                            : new Error(
                                  t("viewerPage.playerDetail.ratingError", {
                                      detail: String(error),
                                  }),
                              ),
                    );
                }
            })
            .finally(() => {
                if (!controller.signal.aborted) setIsLoading(false);
            });
        return () => controller.abort();
    }, [apiBaseUrl, page, attempt, playerId, navigatePage, rankingPage]);

    const player = detail?.player;
    const canonicalPlayerId = player?.playerId;

    useEffect(() => {
        setNnueLabExperiment(null);
        if (!canonicalPlayerId) return;

        const controller = new AbortController();
        void fetch(
            `${nnueLabBaseUrl}/api/public/csa-players/${encodeURIComponent(canonicalPlayerId)}`,
            { signal: controller.signal },
        )
            .then(async (response) => {
                if (response.status !== 200) return null;
                const body = (await response.json()) as Partial<NnueLabExperiment> | null;
                // 外部 API 依存のため実行時にも必須フィールドを検証し、欠落時は非表示に倒す
                if (
                    typeof body?.tenant_slug !== "string" ||
                    typeof body.experiment_id !== "string" ||
                    typeof body.experiment_name !== "string"
                ) {
                    return null;
                }
                return body as NnueLabExperiment;
            })
            .then((experiment) => {
                if (!controller.signal.aborted) setNnueLabExperiment(experiment);
            })
            .catch(() => undefined);
        return () => controller.abort();
    }, [canonicalPlayerId, nnueLabBaseUrl]);

    const totalPages = detail ? Math.max(1, Math.ceil(detail.totalCount / detail.pageSize)) : 1;
    const displayedPage = detail?.page ?? page;
    useEffect(() => {
        if (
            !detail ||
            pendingPageFocusRef.current?.playerId !== playerId ||
            detail.page !== pendingPageFocusRef.current.page
        )
            return;
        pendingPageFocusRef.current = null;
        archiveRef.current?.focus({ preventScroll: true });
        archiveRef.current?.scrollIntoView({
            behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
                ? "instant"
                : "smooth",
            block: "start",
        });
    }, [detail, playerId]);

    const requestPage = (nextPage: number): void => {
        pendingPageFocusRef.current = { playerId, page: nextPage };
        if (nextPage === page) setAttempt((current) => current + 1);
        else
            void navigatePage({
                search: { rankingPage, page: nextPage > 1 ? nextPage : undefined },
                resetScroll: false,
            });
    };

    return (
        <>
            <PageHeader
                items={[
                    { label: t("seo.siteName"), to: "/" },
                    { label: t("seo.record.viewer.label"), to: "/rshogi-viewer" },
                    {
                        label: t("seo.players.label"),
                        to: "/rshogi-viewer/players",
                        search: rankingSearch,
                    },
                    { label: player?.displayName ?? t("viewerPage.playerDetail.breadcrumbLabel") },
                ]}
                right={<HeaderNav />}
            />
            <PageContainer width="wide" className="gap-5">
                {loadError instanceof RshogiPlayerNotFoundError ? (
                    <StatusBanner variant="error" className="flex flex-col items-start gap-2">
                        <span className="break-all">
                            {t("viewerPage.playerDetail.notFoundMessage", { playerId })}
                        </span>
                        <Link
                            to="/rshogi-viewer/players"
                            search={rankingSearch}
                            className="inline-flex min-h-9 items-center rounded-md border border-current px-3 font-medium"
                        >
                            {t("viewerPage.playerDetail.backToRankingsLink")}
                        </Link>
                    </StatusBanner>
                ) : (
                    loadError && (
                        <StatusBanner variant="error" onRetry={() => requestPage(page)}>
                            {loadError.message}
                        </StatusBanner>
                    )
                )}
                {isLoading && !detail && (
                    <p className="text-sm text-wafuu-sumi-light" aria-live="polite">
                        {t("viewerPage.playerDetail.loadingGamesMessage")}
                    </p>
                )}
                {player && (
                    <>
                        <section className="flex flex-col gap-4">
                            <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
                                <div className="flex min-w-0 flex-col gap-1">
                                    <h1 className={cn(PAGE_TITLE_CLASS, "truncate")}>
                                        {player.displayName}
                                    </h1>
                                    <p className="flex min-w-0 flex-wrap gap-x-3 text-xs text-wafuu-sumi-light">
                                        {player.legacy && (
                                            <span>{t("viewerPage.ranking.legacyLabel")}</span>
                                        )}
                                        <code className="truncate">{player.playerId}</code>
                                    </p>
                                </div>
                                <div className="flex flex-col items-end">
                                    <span className="text-xs text-wafuu-sumi-light">
                                        {t("seo.players.label")}
                                    </span>
                                    <strong className="font-mono text-3xl font-semibold tabular-nums text-wafuu-sumi">
                                        {formatNumber(Math.round(player.rating))}
                                    </strong>
                                </div>
                            </div>
                            <dl className="grid grid-cols-4 divide-x divide-border rounded-md bg-wafuu-washi-warm">
                                {[
                                    [t("viewerPage.playerDetail.gamesLabel"), player.games],
                                    [t("viewerPage.playerDetail.winsLabel"), player.wins],
                                    [t("viewerPage.playerDetail.lossesLabel"), player.losses],
                                    [t("viewerPage.playerDetail.drawsLabel"), player.draws],
                                ].map(([label, value]) => (
                                    <div
                                        key={label}
                                        className="flex flex-col items-center gap-1 px-2 py-3"
                                    >
                                        <dt className="text-xs text-wafuu-sumi-light">{label}</dt>
                                        <dd className="font-mono text-xl tabular-nums text-wafuu-sumi">
                                            {value}
                                        </dd>
                                    </div>
                                ))}
                            </dl>
                            <Link
                                to="/rshogi-viewer/players"
                                search={rankingSearch}
                                className="w-fit text-sm text-wafuu-ai underline underline-offset-2 hover:text-wafuu-ai-light"
                            >
                                {t("viewerPage.playerDetail.rankingsLink")}
                            </Link>
                        </section>

                        {nnueLabExperiment && (
                            <a
                                href={`${nnueLabBaseUrl}/t/${encodeURIComponent(nnueLabExperiment.tenant_slug)}/experiments/${encodeURIComponent(nnueLabExperiment.experiment_id)}`}
                                target="_blank"
                                rel="noreferrer"
                                className="flex items-center justify-between gap-4 border-y border-border px-2 py-3 text-wafuu-sumi transition-colors hover:bg-wafuu-washi-warm/60"
                            >
                                <span className="min-w-0 truncate text-base font-medium">
                                    {nnueLabExperiment.experiment_name}
                                </span>
                                <span className="shrink-0 text-sm text-wafuu-ai">
                                    {t("viewerPage.playerDetail.experimentsLink")}
                                    <span aria-hidden="true">↗</span>
                                </span>
                            </a>
                        )}

                        <section className="flex flex-col gap-3">
                            <div className="flex items-end justify-between gap-4">
                                <h2
                                    ref={archiveRef}
                                    tabIndex={-1}
                                    className={cn(SECTION_TITLE_CLASS, "outline-none")}
                                >
                                    {t("viewerPage.playerDetail.gamesHeading")}
                                </h2>
                                <span className="text-xs text-wafuu-sumi-light">
                                    {t("viewerPage.playerDetail.gameCount", {
                                        count: detail.totalCount,
                                    })}
                                </span>
                            </div>
                            <RshogiCsaGameList
                                games={detail.games}
                                returnFocus={
                                    displayedPage === page && archiveReturn.selectedId
                                        ? {
                                              gameId: archiveReturn.selectedId,
                                              ref: archiveReturn.restore,
                                          }
                                        : undefined
                                }
                                onSelect={(gameId, element) => {
                                    archiveReturn.remember(gameId, element);
                                    void navigate({
                                        to: "/rshogi-viewer/$gameId",
                                        params: { gameId },
                                    });
                                }}
                                getGameHref={(gameId) =>
                                    router.buildLocation({
                                        to: "/rshogi-viewer/$gameId",
                                        params: { gameId },
                                    }).href
                                }
                                isLoading={isLoading}
                                emptyMessage={t("viewerPage.playerDetail.emptyGamesMessage")}
                            />
                            {totalPages > 1 && (
                                <nav
                                    className="flex items-center justify-between border-t border-border pt-3"
                                    aria-label={t("viewerPage.playerDetail.paginationLabel")}
                                >
                                    <button
                                        type="button"
                                        onClick={() => requestPage(Math.max(1, displayedPage - 1))}
                                        disabled={displayedPage <= 1 || isLoading}
                                        className="rounded-md border border-border px-4 py-1.5 text-sm text-wafuu-sumi transition-colors hover:bg-wafuu-kincha/10 disabled:opacity-40"
                                    >
                                        {t("viewerPage.playerDetail.newerGamesLink")}
                                    </button>
                                    <span className="font-mono text-xs text-wafuu-sumi-light">
                                        {displayedPage} / {totalPages}
                                    </span>
                                    <button
                                        type="button"
                                        onClick={() =>
                                            requestPage(Math.min(totalPages, displayedPage + 1))
                                        }
                                        disabled={displayedPage >= totalPages || isLoading}
                                        className="rounded-md border border-border px-4 py-1.5 text-sm text-wafuu-sumi transition-colors hover:bg-wafuu-kincha/10 disabled:opacity-40"
                                    >
                                        {t("viewerPage.playerDetail.olderGamesLink")}
                                    </button>
                                </nav>
                            )}
                        </section>
                    </>
                )}
            </PageContainer>
        </>
    );
}
