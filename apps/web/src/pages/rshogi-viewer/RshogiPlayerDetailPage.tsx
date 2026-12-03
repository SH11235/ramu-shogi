import { cn } from "@shogi/design-system";
import type { RshogiPlayerDetail } from "@shogi/match-client";
import { fetchRshogiPlayerDetail, RshogiPlayerNotFoundError } from "@shogi/match-client";
import { Card, cardVariants } from "@shogi/ui/components/card";
import { RshogiCsaGameList } from "@shogi/ui/components/rshogi-csa-game-list";
import { getRouteApi, Link, useNavigate, useRouter } from "@tanstack/react-router";
import type { ReactElement } from "react";
import { useEffect, useRef, useState } from "react";
import { HeaderNav } from "../../components/HeaderNav";
import { PageContainer } from "../../components/PageContainer";
import { PageHeader } from "../../components/PageHeader";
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
                            : new Error(`レーティング情報の取得に失敗しました: ${String(error)}`),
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
                    { label: "ラム将棋", to: "/" },
                    { label: "観戦", to: "/rshogi-viewer" },
                    { label: "レーティング", to: "/rshogi-viewer/players", search: rankingSearch },
                    { label: player?.displayName ?? "レーティング詳細" },
                ]}
                right={<HeaderNav />}
            />
            <PageContainer width="wide" className="gap-5">
                {loadError instanceof RshogiPlayerNotFoundError ? (
                    <StatusBanner variant="error" className="flex flex-col items-start gap-2">
                        <span className="break-all">
                            選手 ID「{playerId}」が見つかりませんでした。
                        </span>
                        <Link
                            to="/rshogi-viewer/players"
                            search={rankingSearch}
                            className="inline-flex min-h-9 items-center rounded-md border border-current px-3 font-medium"
                        >
                            レーティング一覧へ戻る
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
                    <div
                        className="rounded-xl border border-border bg-wafuu-washi-warm px-5 py-16 text-center text-sm text-muted-foreground"
                        aria-live="polite"
                    >
                        対局記録を読み込み中…
                    </div>
                )}
                {player && (
                    <>
                        <Card
                            asChild
                            variant="washi"
                            elevation="raised"
                            className="overflow-hidden"
                        >
                            <section>
                                <div className="grid lg:grid-cols-[minmax(0,1fr)_18rem]">
                                    <div className="flex min-w-0 flex-col justify-between gap-8 bg-wafuu-sumi px-5 py-7 text-wafuu-washi-warm sm:px-8 sm:py-9">
                                        <div className="flex flex-col gap-3">
                                            <div className="flex flex-wrap items-center gap-2 text-xs tracking-[0.18em] text-wafuu-kincha">
                                                RATING RECORD
                                                {player.legacy && (
                                                    <span className="rounded-sm border border-wafuu-kincha/50 px-1.5 py-0.5 text-[10px]">
                                                        LEGACY
                                                    </span>
                                                )}
                                            </div>
                                            <h1 className="truncate font-serif text-3xl font-bold sm:text-4xl">
                                                {player.displayName}
                                            </h1>
                                            <code className="truncate text-[11px] text-wafuu-washi-warm/45 sm:text-xs">
                                                {player.playerId}
                                            </code>
                                        </div>
                                        <Link
                                            to="/rshogi-viewer/players"
                                            search={rankingSearch}
                                            className="w-fit border-b border-wafuu-kincha pb-1 pt-2 text-sm hover:text-wafuu-kincha"
                                        >
                                            ← レーティングへ戻る
                                        </Link>
                                    </div>
                                    <div className="flex flex-col justify-center gap-1 border-t border-border px-6 py-7 lg:border-l lg:border-t-0">
                                        <span className="text-xs tracking-[0.2em] text-muted-foreground">
                                            ELO RATING
                                        </span>
                                        <strong className="font-mono text-5xl font-bold tabular-nums text-wafuu-shu">
                                            {Math.round(player.rating).toLocaleString("ja-JP")}
                                        </strong>
                                        <span className="mt-2 text-xs text-muted-foreground">
                                            初期値 1500 · K=32
                                        </span>
                                    </div>
                                </div>
                                <dl className="grid grid-cols-4 divide-x divide-border border-t border-border">
                                    {[
                                        ["対局", player.games],
                                        ["勝", player.wins],
                                        ["敗", player.losses],
                                        ["分", player.draws],
                                    ].map(([label, value]) => (
                                        <div
                                            key={label}
                                            className="flex flex-col items-center gap-1 px-2 py-4"
                                        >
                                            <dt className="text-[11px] tracking-widest text-muted-foreground">
                                                {label}
                                            </dt>
                                            <dd className="font-mono text-xl tabular-nums text-wafuu-sumi">
                                                {value}
                                            </dd>
                                        </div>
                                    ))}
                                </dl>
                            </section>
                        </Card>

                        {nnueLabExperiment && (
                            <a
                                href={`${nnueLabBaseUrl}/t/${encodeURIComponent(nnueLabExperiment.tenant_slug)}/experiments/${encodeURIComponent(nnueLabExperiment.experiment_id)}`}
                                target="_blank"
                                rel="noreferrer"
                                className={cn(
                                    cardVariants({ variant: "washi", elevation: "raised" }),
                                    "flex items-center justify-between gap-4 px-5 py-4 text-wafuu-sumi transition-colors hover:bg-wafuu-kincha/10",
                                )}
                            >
                                <span className="min-w-0">
                                    <span className="block text-[11px] font-semibold tracking-[0.2em] text-wafuu-shu">
                                        NNUE EXPERIMENT
                                    </span>
                                    <span className="block truncate font-serif font-bold">
                                        {nnueLabExperiment.experiment_name}
                                    </span>
                                </span>
                                <span className="shrink-0 text-sm">
                                    nnue-lab で実験を見る <span aria-hidden="true">↗</span>
                                </span>
                            </a>
                        )}

                        <section className="flex flex-col gap-3">
                            <div className="flex items-end justify-between gap-4 border-b border-border pb-2">
                                <div>
                                    <p className="text-[11px] font-semibold tracking-[0.2em] text-wafuu-shu">
                                        GAME ARCHIVE
                                    </p>
                                    <h2
                                        ref={archiveRef}
                                        tabIndex={-1}
                                        className="outline-none font-serif text-xl font-bold text-wafuu-sumi"
                                    >
                                        対局記録
                                    </h2>
                                </div>
                                <span className="text-xs text-muted-foreground">
                                    全 {detail.totalCount} 局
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
                                emptyMessage="該当する棋譜はありません。"
                            />
                            {totalPages > 1 && (
                                <nav
                                    className="flex items-center justify-between border-t border-border pt-3"
                                    aria-label="対局記録ページ"
                                >
                                    <button
                                        type="button"
                                        onClick={() => requestPage(Math.max(1, displayedPage - 1))}
                                        disabled={displayedPage <= 1 || isLoading}
                                        className="rounded-md border border-border px-4 py-1.5 text-sm text-wafuu-sumi transition-colors hover:bg-wafuu-kincha/10 disabled:opacity-40"
                                    >
                                        ← 新しい対局
                                    </button>
                                    <span className="font-mono text-xs text-muted-foreground">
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
                                        古い対局 →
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
