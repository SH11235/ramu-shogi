import { cn } from "@shogi/design-system";
import { formatNumber, t } from "@shogi/i18n";
import type { RshogiPlayerDetail } from "@shogi/match-client";
import { fetchRshogiPlayerDetail, RshogiPlayerNotFoundError } from "@shogi/match-client";
import { ListFooterText, ListNotice, ListPageButtons } from "@shogi/ui/components/list-footer";
import { ListFrame } from "@shogi/ui/components/list-frame";
import { useListTopOnChange } from "@shogi/ui/components/list-scroll";
import { RshogiCsaGameList } from "@shogi/ui/components/rshogi-csa-game-list";
import { getRouteApi, Link, useNavigate, useRouter } from "@tanstack/react-router";
import type { ReactElement } from "react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { HeaderNav } from "../../components/HeaderNav";
import { PageContainer } from "../../components/PageContainer";
import { PageHeader } from "../../components/PageHeader";
import { PAGE_TITLE_CLASS, SECTION_TITLE_CLASS } from "../../components/PageHeading";
import { StatusBanner } from "../../components/StatusBanner";
import { ValuePlaceholder } from "../../components/ValuePlaceholder";
import { useListReturn } from "../../hooks/useListReturn";
import { resolveNnueLabBaseUrl } from "../../lib/nnueLabBaseUrl";
import { resolveRshogiApiBaseUrl } from "../../lib/rshogiApiBaseUrl";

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
    const archiveReturn = useListReturn();
    const apiBaseUrl = resolveRshogiApiBaseUrl();
    const nnueLabBaseUrl = resolveNnueLabBaseUrl();
    const archiveRef = useRef<HTMLHeadingElement>(null);
    const listRef = useRef<HTMLDivElement>(null);
    const pendingPageFocusRef = useRef<{ playerId: string; page: number } | null>(null);
    const [detail, setDetail] = useState<RshogiPlayerDetail | null>(null);
    const [nnueLabExperiment, setNnueLabExperiment] = useState<NnueLabExperiment | null>(null);
    const [attempt, setAttempt] = useState(0);
    const [isLoading, setIsLoading] = useState(true);
    const [failure, setFailure] = useState<"notFound" | { page: number } | null>(null);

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

    const openPage = (nextPage: number, replace = false): void =>
        void navigatePage({
            search: { rankingPage, page: nextPage > 1 ? nextPage : undefined },
            replace,
            resetScroll: false,
        });
    const shownPage = useEffectEvent(() => detail?.page);
    const replacePage = useEffectEvent((nextPage: number) => openPage(nextPage, true));

    useEffect(() => {
        if (shownPage() === page) {
            setIsLoading(false);
            return;
        }
        const { pathname } = router.latestLocation;
        const correctPage = (nextPage: number): void => {
            // 応答は、棋譜を開き始めた後にも届く。開くのを取り消さない。
            if (router.latestLocation.pathname === pathname) replacePage(nextPage);
        };
        const controller = new AbortController();
        setIsLoading(true);
        setFailure(null);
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
                    correctPage(lastPage);
                    return;
                }
                setDetail(response);
            })
            .catch((error: unknown) => {
                if (controller.signal.aborted) return;
                pendingPageFocusRef.current = null;
                if (error instanceof RshogiPlayerNotFoundError) {
                    setDetail(null);
                    setFailure("notFound");
                    return;
                }
                console.error("棋士の詳細の取得に失敗", error);
                setFailure({ page });
                // 出したままの行を開いて戻ったときに、その行のページを開けるようにする。
                const shown = shownPage();
                if (shown !== undefined) correctPage(shown);
            })
            .finally(() => {
                if (!controller.signal.aborted) setIsLoading(false);
            });
        return () => controller.abort();
    }, [apiBaseUrl, page, attempt, playerId, router]);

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
    const failedPage = failure !== null && failure !== "notFound" ? failure.page : null;
    const games = detail?.games ?? [];
    useEffect(() => {
        if (
            !detail ||
            pendingPageFocusRef.current?.playerId !== playerId ||
            detail.page !== pendingPageFocusRef.current.page
        )
            return;
        pendingPageFocusRef.current = null;
        archiveRef.current?.focus({ preventScroll: true });
    }, [detail, playerId]);
    useListTopOnChange(listRef, detail && `${detail.player.playerId}/${detail.page}`);

    const requestPage = (nextPage: number): void => {
        pendingPageFocusRef.current = { playerId, page: nextPage };
        if (nextPage === page) setAttempt((current) => current + 1);
        else openPage(nextPage);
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
            <PageContainer width="wide" fill>
                {failure === "notFound" ? (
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
                    <>
                        <section
                            className={cn(
                                "flex flex-col gap-1",
                                failedPage !== null && !player && "invisible",
                            )}
                        >
                            <div className="flex items-end justify-between gap-6">
                                <div className="flex min-w-0 flex-col gap-1">
                                    <h1
                                        className={cn(PAGE_TITLE_CLASS, "truncate")}
                                        title={player?.displayName}
                                    >
                                        {player?.displayName ?? (
                                            <>
                                                <span className="sr-only">
                                                    {t("viewerPage.playerDetail.breadcrumbLabel")}
                                                </span>
                                                <ValuePlaceholder className="w-40" />
                                            </>
                                        )}
                                    </h1>
                                    <p className="flex min-w-0 gap-x-3 text-xs text-wafuu-sumi-light">
                                        {player?.legacy && (
                                            <span className="shrink-0">
                                                {t("viewerPage.ranking.legacyLabel")}
                                            </span>
                                        )}
                                        <code className="truncate">
                                            {player?.playerId ?? playerId}
                                        </code>
                                    </p>
                                </div>
                                <div className="flex shrink-0 flex-col items-end">
                                    <span className="text-xs text-wafuu-sumi-light">
                                        {t("seo.players.label")}
                                    </span>
                                    <strong className="text-3xl font-semibold tabular-nums text-wafuu-sumi">
                                        {player ? (
                                            formatNumber(Math.round(player.rating))
                                        ) : (
                                            <ValuePlaceholder className="w-[4ch]" />
                                        )}
                                    </strong>
                                </div>
                            </div>
                            <dl className="flex gap-4 text-sm">
                                {(
                                    [
                                        [t("viewerPage.playerDetail.gamesLabel"), player?.games],
                                        [t("viewerPage.playerDetail.winsLabel"), player?.wins],
                                        [t("viewerPage.playerDetail.lossesLabel"), player?.losses],
                                        [t("viewerPage.playerDetail.drawsLabel"), player?.draws],
                                    ] as const
                                ).map(([label, value]) => (
                                    <div key={label} className="flex items-baseline gap-1">
                                        <dt className="text-xs text-wafuu-sumi-light">{label}</dt>
                                        <dd className="tabular-nums text-wafuu-sumi">
                                            {value ?? <ValuePlaceholder className="w-[3ch]" />}
                                        </dd>
                                    </div>
                                ))}
                            </dl>
                        </section>

                        <section className="flex flex-1 flex-col gap-2 page-fill:min-h-0">
                            <div className="flex items-baseline gap-3">
                                <h2
                                    ref={archiveRef}
                                    tabIndex={-1}
                                    className={cn(SECTION_TITLE_CLASS, "shrink-0 outline-none")}
                                >
                                    {t("viewerPage.playerDetail.gamesHeading")}
                                </h2>
                                <span className="shrink-0 text-xs text-wafuu-sumi-light">
                                    {detail &&
                                        t("viewerPage.playerDetail.gameCount", {
                                            count: detail.totalCount,
                                        })}
                                </span>
                                {nnueLabExperiment && (
                                    <a
                                        href={`${nnueLabBaseUrl}/t/${encodeURIComponent(nnueLabExperiment.tenant_slug)}/experiments/${encodeURIComponent(nnueLabExperiment.experiment_id)}`}
                                        target="_blank"
                                        rel="noreferrer"
                                        title={nnueLabExperiment.experiment_name}
                                        className="ml-auto flex min-w-0 items-baseline gap-3 text-xs text-wafuu-ai underline underline-offset-2 hover:text-wafuu-ai-light"
                                    >
                                        <span className="truncate max-sm:sr-only">
                                            {nnueLabExperiment.experiment_name}
                                        </span>
                                        <span className="flex min-w-0 sm:shrink-0">
                                            <span className="truncate">
                                                {t("viewerPage.playerDetail.experimentsLink")}
                                            </span>
                                            <span aria-hidden="true">↗</span>
                                        </span>
                                    </a>
                                )}
                            </div>
                            <ListFrame
                                scrollRef={listRef}
                                footer={
                                    <nav
                                        className="flex min-w-0 flex-1 items-center justify-between gap-2"
                                        aria-label={t("viewerPage.playerDetail.paginationLabel")}
                                    >
                                        <ListFooterText
                                            isError={failedPage !== null && detail !== null}
                                        >
                                            {detail &&
                                                (failedPage !== null
                                                    ? t("viewerPage.playerDetail.playerError")
                                                    : `${displayedPage} / ${totalPages}`)}
                                        </ListFooterText>
                                        <ListPageButtons
                                            previousLabel={t(
                                                "viewerPage.playerDetail.newerGamesLink",
                                            )}
                                            nextLabel={t("viewerPage.playerDetail.olderGamesLink")}
                                            page={detail?.page ?? null}
                                            totalPages={totalPages}
                                            isLoading={isLoading}
                                            loadingPage={page}
                                            failedPage={failedPage}
                                            onRequestPage={requestPage}
                                        />
                                    </nav>
                                }
                            >
                                {games.length > 0 ? (
                                    <div
                                        aria-busy={isLoading || undefined}
                                        className={cn(isLoading && "opacity-60")}
                                    >
                                        <RshogiCsaGameList
                                            games={games}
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
                                        />
                                    </div>
                                ) : isLoading ? (
                                    <ListNotice>
                                        {t("viewerPage.playerDetail.loadingGamesMessage")}
                                    </ListNotice>
                                ) : failure ? (
                                    <ListNotice isError onRetry={() => requestPage(page)}>
                                        {t("viewerPage.playerDetail.playerError")}
                                    </ListNotice>
                                ) : (
                                    <ListNotice>
                                        {t("viewerPage.playerDetail.emptyGamesMessage")}
                                    </ListNotice>
                                )}
                            </ListFrame>
                        </section>
                    </>
                )}
            </PageContainer>
        </>
    );
}
