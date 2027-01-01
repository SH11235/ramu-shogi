import type {
    GameRecordDetail,
    GameRecordSummary,
    GetGameResponse,
    GetPublicGameResponse,
    ListGamesResponse,
    ListPublicGamesResponse,
    RoomInfo,
} from "@shogi/api-contract";
import { cn } from "@shogi/design-system";
import { t, tRich } from "@shogi/i18n";
import {
    normalizeRshogiGameBrowserSearch,
    type RshogiGameBrowserSearch,
} from "@shogi/ui/game-viewer/search";
import { Button } from "@shogi/ui/primitives/button";
import { createRootRoute, createRoute, createRouter, Link, redirect } from "@tanstack/react-router";
import { useLayoutEffect, useState } from "react";
import { AppProviders } from "./AppProviders";
import { HeaderNav } from "./components/HeaderNav";
import { LanguageMenu } from "./components/LanguageMenu";
import { NotFoundPage } from "./components/NotFoundPage";
import { PageContainer } from "./components/PageContainer";
import { PageHeader } from "./components/PageHeader";
import { PAGE_TITLE_CLASS } from "./components/PageHeading";
import { PageLoading } from "./components/PageLoading";
import { PUBLIC_LIST_FRAMES } from "./components/pageFrame";
import { useIsOnline } from "./hooks/useIsOnline";
import { clearPlayHandoff } from "./lib/playHandoff";
import { lazyRouteComponent } from "./platform/lazy-route-component";
import { startupLocale } from "./platform/locale";
import {
    cancelStaleReload,
    reloadForStaleDeploy,
    reloadOnStaleAsset,
} from "./platform/stale-deploy-reload";
import { handleLoaderResponse } from "./router-loader-utils";
import { parseSearch, stringifySearch } from "./router-search";
import { TSUME_LENGTHS, type TsumeLength } from "./tsume/tsumeLengths";

const rootRoute = createRootRoute({
    component: AppProviders,
    errorComponent: RootErrorComponent,
});

const indexRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/",
    // ホーム (`/`) は迎える面 (LandingPage)。全ルート lazy の方針に合わせて
    // lazy 化し、観戦等へ直行するセッションの critical path から外す。
    component: lazyRouteComponent(() => import("./pages/LandingPage")),
});

const playRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/play",
    component: lazyRouteComponent(() => import("./App")),
    // 見出しは画面の並びによって場所が変わるので付けない
    pendingComponent: () => (
        <PageLoading
            items={[{ label: t("seo.siteName"), to: "/" }, { label: t("seo.feature.play.label") }]}
        />
    ),
});

const onlineRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/online",
    component: lazyRouteComponent(() => import("./pages/online/OnlinePage")),
});

const authRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/auth",
    // `next` はログイン後の戻り先、`setup=username` は初回のユーザー名設定。
    // 値の検証（戻り先として使ってよいか）は、読む側（lib/loginReturn）で行う。
    // どちらも省略できる（リンクや遷移で片方だけ渡せるように、キー自体を任意にする）。
    validateSearch: (search: Record<string, unknown>): { next?: string; setup?: string } => ({
        ...(typeof search.next === "string" ? { next: search.next } : {}),
        ...(typeof search.setup === "string" ? { setup: search.setup } : {}),
    }),
    component: lazyRouteComponent(() => import("./pages/auth/AuthPage")),
});

interface GamesRouteLoaderData {
    needsAuth: boolean;
    games: GameRecordSummary[];
    nextCursor: string | null;
    /** アカウントの棋譜を取得できなかったか。画面は出し、端末の対局はそのまま見られるようにする */
    accountFailed?: boolean;
}

async function loadGamesPage(): Promise<GamesRouteLoaderData> {
    try {
        return await fetchGamesLoaderData();
    } catch (error) {
        console.error("マイ棋譜の取得に失敗", error);
        return { needsAuth: false, games: [], nextCursor: null, accountFailed: true };
    }
}

interface PublicGamesRouteLoaderData {
    games: GameRecordSummary[];
    nextCursor: string | null;
    /** 取得できなかったか。画面は出し、一覧の欄の中から取り直せるようにする */
    failed?: boolean;
}

async function loadPublicGamesPage(): Promise<PublicGamesRouteLoaderData> {
    try {
        const response = await fetch("/api/public/games");
        handleLoaderResponse(response, {
            errorMessage: t("app.router.loadPublicGamesError"),
        });
        const { games, nextCursor } = (await response.json()) as ListPublicGamesResponse;
        return { games, nextCursor };
    } catch (error) {
        console.error("公開棋譜の取得に失敗", error);
        return { games: [], nextCursor: null, failed: true };
    }
}

async function fetchGamesLoaderData(): Promise<GamesRouteLoaderData> {
    const response = await fetch("/api/games", {
        credentials: "same-origin",
    });

    if (
        handleLoaderResponse(response, {
            errorMessage: t("app.router.loadMyGamesError"),
            onUnauthorized: "return_needs_auth",
        }) === "needs_auth"
    ) {
        return {
            needsAuth: true,
            games: [],
            nextCursor: null,
        };
    }

    const payload = (await response.json()) as ListGamesResponse;
    return {
        needsAuth: false,
        games: payload.games,
        nextCursor: payload.nextCursor,
    };
}

const gamesRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/games",
    // 「アカウントの棋譜 / この端末の対局」の選択。省くと、ログインの状態と端末の対局の有無で決まる。
    validateSearch: (raw: Record<string, unknown>): { from?: "account" | "local" } =>
        raw.from === "account" || raw.from === "local" ? { from: raw.from } : {},
    component: lazyRouteComponent(() => import("./pages/games/GamesPage")),
    loader: loadGamesPage,
    // 一覧の切り替えではアカウントの棋譜を取り直さない。
    shouldReload: ({ cause }) => cause !== "stay",
    pendingComponent: () => (
        <PageLoading
            items={[{ label: t("seo.siteName"), to: "/" }, { label: t("seo.record.games.label") }]}
            heading={t("seo.record.games.label")}
            headingClassName="max-sm:sr-only"
            fill
        />
    ),
});

const localGameRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/games/local/$localId",
    component: lazyRouteComponent(() => import("./pages/games/LocalGamePage")),
});

// UUID 形式 = auth 必須の `/api/games/<id>` (online_room / local_app / import)。
// 非 UUID 形式 = auth 不要の `/public/games/<id>` (csa_relay: `<room_id>-<unix_ms>`)。
// この対応関係が変わる場合 (非 UUID の auth 必須 ID が増える / UUID の public ID が
// 出る等) はルーティング戦略の見直しが必要 (issue #613)。
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const gameDetailRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/games/$gameId",
    component: lazyRouteComponent(() => import("./pages/games/GameDetailPage")),
    pendingComponent: () => (
        <PageLoading
            items={[
                { label: t("seo.siteName"), to: "/" },
                { label: t("seo.record.games.label"), to: "/games" },
                { label: t("games.detail.breadcrumbLabel") },
            ]}
        />
    ),
    notFoundComponent: () => (
        <NotFoundPage
            title={t("app.router.gameNotFoundHeading")}
            destination={{ to: "/games", label: t("seo.record.games.label") }}
        />
    ),
    loader: async ({ params: { gameId }, location }) => {
        if (!UUID_RE.test(gameId)) {
            throw redirect({
                to: "/public/games/$publicId",
                params: { publicId: gameId },
            });
        }
        const response = await fetch(`/api/games/${gameId}`, {
            credentials: "same-origin",
        });

        handleLoaderResponse(response, {
            errorMessage: t("app.router.loadGameError"),
            notFound: true,
            onUnauthorized: "redirect_to_auth",
            // 表示言語の接頭辞 (`/en/...`) を残した URL を戻り先にする
            returnTo: location.publicHref,
        });

        const payload = (await response.json()) as GetGameResponse;
        return payload.game satisfies GameRecordDetail;
    },
});

// 以前の「検討」ページ（解析結果の保存つき）。解析は研究ノートへ移したので、棋譜の詳細へ送る。
const gameReviewRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/games/$gameId/review",
    beforeLoad: ({ params: { gameId } }) => {
        throw redirect({ to: "/games/$gameId", params: { gameId }, replace: true });
    },
});

const publicGamesRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/public/games",
    component: lazyRouteComponent(() => import("./pages/games/PublicGamesPage")),
    pendingComponent: () => (
        <PageLoading
            items={[{ label: t("seo.siteName"), to: "/" }, { label: t("seo.publicGames.label") }]}
            heading={t("seo.publicGames.label")}
            {...PUBLIC_LIST_FRAMES.publicGames}
        />
    ),
    loader: loadPublicGamesPage,
});

const publicGameRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/public/games/$publicId",
    component: lazyRouteComponent(() => import("./pages/games/PublicGamePage")),
    pendingComponent: () => (
        <PageLoading
            items={[
                { label: t("seo.siteName"), to: "/" },
                { label: t("seo.publicGames.label"), to: "/public/games" },
                { label: t("games.detail.breadcrumbLabel") },
            ]}
        />
    ),
    notFoundComponent: () => (
        <NotFoundPage
            title={t("app.router.gameNotFoundHeading")}
            destination={{ to: "/public/games", label: t("app.router.publicGamesListLink") }}
        />
    ),
    loader: async ({ params: { publicId } }) => {
        const response = await fetch(`/api/public/games/${publicId}`, {
            credentials: "same-origin",
        });

        handleLoaderResponse(response, {
            errorMessage: t("app.router.loadGameError"),
            notFound: true,
        });

        const payload = (await response.json()) as GetPublicGameResponse;
        return payload.game satisfies GameRecordDetail;
    },
});

const nnueFilesRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/nnue",
    component: lazyRouteComponent(() => import("./pages/nnue/NnueFilesPage")),
});

const tsumeRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/tsume",
    validateSearch: (search: Record<string, unknown>): { date?: string; moves?: TsumeLength } => ({
        date: typeof search.date === "string" ? search.date : undefined,
        moves: TSUME_LENGTHS.find((length) => length === Number(search.moves)),
    }),
    component: lazyRouteComponent(() => import("./pages/tsume/TsumePage")),
});

const privacyRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/privacy",
    component: lazyRouteComponent(() => import("./pages/privacy/PrivacyPage")),
});

// 犬の鳴き声の素材の一覧。導線は置かない（URL を知っている人だけが開く）
const dogSoundsRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/dog-sounds",
    component: lazyRouteComponent(() => import("./pages/dog-sounds/DogSoundsPage")),
});

/** 検査が返さなかったキーは、ルーターが URL の値のまま残す。効かない条件を URL からも消すため、undefined で返す。 */
const NO_RSHOGI_CONDITIONS: Record<keyof RshogiGameBrowserSearch, undefined> = {
    live: undefined,
    venue: undefined,
    event: undefined,
    name: undefined,
    result: undefined,
    from: undefined,
    to: undefined,
    page: undefined,
};

const rshogiViewerListRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/rshogi-viewer",
    // 絞り込み条件 (対局場所・イベントなど) をクエリに置く。不正な値は捨てる。
    validateSearch: (raw: Record<string, unknown>): RshogiGameBrowserSearch => ({
        ...NO_RSHOGI_CONDITIONS,
        ...normalizeRshogiGameBrowserSearch(raw),
    }),
    component: lazyRouteComponent(() => import("./pages/rshogi-viewer/RshogiViewerListPage")),
});

const readPageNumber = (raw: unknown): number | undefined => {
    const page = typeof raw === "string" && /^\d+$/.test(raw) ? Number(raw) : raw;
    return typeof page === "number" && Number.isSafeInteger(page) && page > 1 ? page : undefined;
};

const rshogiPlayerRankingRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/rshogi-viewer/players",
    validateSearch: (raw: Record<string, unknown>): { page?: number } => ({
        page: readPageNumber(raw.page),
    }),
    component: lazyRouteComponent(() => import("./pages/rshogi-viewer/RshogiPlayerRankingPage")),
});

const rshogiPlayerDetailRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/rshogi-viewer/players/$playerId",
    validateSearch: (raw: Record<string, unknown>): { page?: number; rankingPage?: number } => ({
        page: readPageNumber(raw.page),
        rankingPage: readPageNumber(raw.rankingPage),
    }),
    component: lazyRouteComponent(() => import("./pages/rshogi-viewer/RshogiPlayerDetailPage")),
});

// 進行中対局一覧は `/rshogi-viewer` に統合した。以前の URL は進行中の対局を選んだ一覧へ送る。
// 単局 `/rshogi-viewer/live/$gameId` とはセグメント数が異なるため衝突しない。
// 単局 `/rshogi-viewer/$gameId` より前に登録して、`live` を gameId として
// 誤解決しないようにする。
const rshogiViewerLiveListRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/rshogi-viewer/live",
    beforeLoad: () => {
        throw redirect({ to: "/rshogi-viewer", search: { live: 1 }, replace: true });
    },
});

// `/rshogi-viewer/live/$gameId` は単局 `/rshogi-viewer/$gameId` よりも前に
// 登録する必要がある (TanStack Router は登録順で path 解決する)。
const rshogiViewerLiveRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/rshogi-viewer/live/$gameId",
    component: lazyRouteComponent(() => import("./pages/rshogi-viewer/RshogiViewerLivePage")),
});

const rshogiViewerRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/rshogi-viewer/$gameId",
    component: lazyRouteComponent(() => import("./pages/rshogi-viewer/RshogiViewerPage")),
});

// 研究ノート。ノートはブラウザ内（IndexedDB）とクラウドの両方にありうるので、loader では
// 取得せず、ページが同期エンジン経由で読む（未ログインでもブラウザ内のノートを開ける）。
const studiesRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/studies",
    component: lazyRouteComponent(() => import("./pages/studies/StudiesPage")),
    pendingComponent: () => (
        <PageLoading
            items={[
                { label: t("seo.siteName"), to: "/" },
                { label: t("seo.feature.studies.label") },
            ]}
            heading={t("seo.feature.studies.label")}
            headingClassName="min-h-10 justify-center"
            fill
        />
    ),
});

// `/studies/$studyId` より前に登録する（"new" をノートの ID と取り違えないように）。
const newStudyRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/studies/new",
    validateSearch: (search: Record<string, unknown>): { from?: "games" } =>
        search.from === "games" ? { from: "games" } : {},
    component: lazyRouteComponent(() => import("./pages/studies/NewStudyFromGamePage")),
});

const studyPositionRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/studies/position",
    // 「新しいノート」から来たときの、元のノートの ID。履歴に戻る先が無いときに、やめて戻る先になる。
    validateSearch: (search: Record<string, unknown>): { from?: string } =>
        typeof search.from === "string" ? { from: search.from } : {},
    // 盤と駒箱が対局画面と同じなので、対局画面のファイルに入れて一緒に読む。
    component: lazyRouteComponent(() =>
        import("./App").then((app) => ({ default: app.StudyPositionPage })),
    ),
    pendingComponent: () => (
        <PageLoading
            items={[
                { label: t("seo.siteName"), to: "/" },
                { label: t("seo.feature.studies.label"), to: "/studies" },
                { label: t("studiesPage.position.breadcrumbLabel") },
            ]}
        />
    ),
});

const importStudyRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/studies/import",
    component: lazyRouteComponent(() => import("./pages/studies/StudyHashImportPage")),
});

const studyRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/studies/$studyId",
    // n- を付けて、数字だけの局面 ID も URL パーサーに数値と解釈させない。
    validateSearch: (search: Record<string, unknown>): { node?: string } =>
        typeof search.node === "string" && /^n-[0-9a-f]{32}$/.test(search.node)
            ? { node: search.node }
            : {},
    component: lazyRouteComponent(() => import("./pages/studies/StudyPage")),
    // 開いたあとの画面 (StudyPage) の読み込み中の表示と同じにして、切り替わりで何も動かないようにする
    pendingComponent: () => (
        <PageLoading
            items={[
                { label: t("seo.siteName"), to: "/" },
                { label: t("seo.feature.studies.label"), to: "/studies" },
                { label: t("studiesPage.detail.fallbackTitle") },
            ]}
            width="narrow"
            message={t("studiesPage.detail.loadingMessage")}
        />
    ),
});

const createRoomRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/online/create",
    // 部屋の ID は大文字小文字を区別するので、「Create」のような ID の部屋をこの画面に吸い込まない
    caseSensitive: true,
    component: lazyRouteComponent(() => import("./pages/online/CreateRoomPage")),
});

// 待ちの長い経路は、開いたあとの画面と同じパンくずを個別に渡し、どの画面を待っているかを示す。
function DefaultPendingComponent() {
    return <PageLoading items={[{ label: t("seo.siteName"), to: "/" }]} />;
}

// lazy route の chunk fetch が恒久的に失敗した場合 (stale deploy の reload を
// 消化し切った後など) の共通フォールバック。未スタイルの既定 error 画面を出さず、
// 再読み込み導線を持つ最小 UI を出す。
function ErrorContent({
    error,
    showOnlineLink = false,
}: {
    error: unknown;
    showOnlineLink?: boolean;
}) {
    const isOnline = useIsOnline();
    const message = error instanceof Error ? error.message : String(error);
    return (
        <>
            <h1 className={PAGE_TITLE_CLASS}>{t("app.router.errorBreadcrumbLabel")}</h1>
            {/* 2 つの文を同じ場所に重ね、通信が切れたり戻ったりしても下のボタンを動かさない */}
            <div className="grid *:col-start-1 *:row-start-1">
                <p className={cn(!isOnline && "invisible")}>{t("app.router.routeLoadError")}</p>
                <p className={cn(isOnline && "invisible")}>{t("app.offlineReloadMessage")}</p>
            </div>
            <div className="flex flex-wrap gap-2">
                <Button disabled={!isOnline} onClick={() => window.location.reload()}>
                    {t("common.reloadButton")}
                </Button>
                {showOnlineLink && (
                    <Button asChild variant="outline">
                        <Link to="/online">{t("seo.feature.online.label")}</Link>
                    </Button>
                )}
            </div>
            {isOnline && <p className="wrap-anywhere text-xs text-wafuu-sumi-light">{message}</p>}
        </>
    );
}

// root のエラーは AppProviders の外で描かれるので、provider に依存するヘッダーを出さない。
function RootErrorComponent({ error }: { error: unknown }) {
    // 共通の枠 (ヘッダー・メニュー) を描けないときも、読める言語に切り替えられるようにする
    return (
        <div className="mx-auto flex max-w-[480px] flex-col gap-4 px-4 py-10">
            <div className="flex justify-end">
                <LanguageMenu />
            </div>
            <ErrorContent error={error} />
        </div>
    );
}

function DefaultErrorComponent({
    error,
    showOnlineLink = false,
}: {
    error: unknown;
    showOnlineLink?: boolean;
}) {
    // 新しい版を読み直すのを待つ間は、失敗と伝えない
    const [isWaiting, setIsWaiting] = useState(false);
    useLayoutEffect(() => setIsWaiting(reloadOnStaleAsset(error, true)), [error]);
    if (isWaiting) return <DefaultPendingComponent />;
    return (
        <>
            <PageHeader
                items={[
                    { label: t("seo.siteName"), to: "/" },
                    { label: t("app.router.errorBreadcrumbLabel"), hideOnMobile: true },
                ]}
                right={<HeaderNav />}
            />
            <PageContainer width="form">
                <ErrorContent error={error} showOnlineLink={showOnlineLink} />
            </PageContainer>
        </>
    );
}

const roomRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/online/$roomId",
    component: lazyRouteComponent(() => import("./pages/online/RoomPage")),
    loader: async ({ params: { roomId } }) => {
        const res = await fetch(`/api/rooms/${roomId}`);
        handleLoaderResponse(res, {
            errorMessage: t("app.router.loadRoomError"),
            notFound: true,
        });
        return res.json() as Promise<RoomInfo>;
    },
    pendingComponent: DefaultPendingComponent,
    errorComponent: ({ error }) => <DefaultErrorComponent error={error} showOnlineLink />,
    notFoundComponent: () => (
        <NotFoundPage
            title={t("app.router.roomNotFoundHeading")}
            parent={{ to: "/online", label: t("seo.feature.online.label") }}
            description={<p>{t("app.router.roomNotFoundDescription")}</p>}
            note={
                <p className="text-sm text-wafuu-sumi-light">
                    {tRich("app.router.savedGameNote", {
                        gamesLink: (chunks) => (
                            <Link
                                key="gamesLink"
                                to="/games"
                                className="font-medium text-wafuu-ai underline underline-offset-2"
                            >
                                {chunks}
                            </Link>
                        ),
                    })}
                </p>
            }
            destination={{ to: "/online", label: t("app.router.reenterRoomIdButton") }}
            secondaryDestination={{ to: "/online/create", label: t("app.router.createRoomButton") }}
        />
    ),
    validateSearch: (search: Record<string, unknown>) => ({
        name: typeof search.name === "string" ? search.name : undefined,
        seat: typeof search.seat === "string" ? search.seat : undefined,
        mode: typeof search.mode === "string" ? search.mode : undefined,
    }),
});

const routeTree = rootRoute.addChildren([
    indexRoute,
    playRoute,
    onlineRoute,
    authRoute,
    tsumeRoute,
    privacyRoute,
    dogSoundsRoute,
    gamesRoute,
    localGameRoute,
    gameDetailRoute,
    gameReviewRoute,
    publicGamesRoute,
    publicGameRoute,
    nnueFilesRoute,
    studiesRoute,
    newStudyRoute,
    studyPositionRoute,
    importStudyRoute,
    studyRoute,
    createRoomRoute,
    roomRoute,
    rshogiViewerListRoute,
    rshogiPlayerRankingRoute,
    rshogiPlayerDetailRoute,
    rshogiViewerLiveListRoute,
    rshogiViewerLiveRoute,
    rshogiViewerRoute,
]);

export const router = createRouter({
    routeTree,
    // 言語の接頭辞つきの URL (`/en/...`) で開いたら、画面の中の移動もその接頭辞の下で行う
    basepath: startupLocale().basepath || undefined,
    // 検索パラメータは文字列のまま往復させる (`?event=2026` を数値にしない)。
    parseSearch,
    stringifySearch,
    defaultPendingComponent: DefaultPendingComponent,
    defaultErrorComponent: DefaultErrorComponent,
    defaultNotFoundComponent: () => <NotFoundPage />,
});

let reloadCancelled = false;
router.subscribe("onBeforeNavigate", ({ fromLocation, toLocation, pathChanged }) => {
    if (fromLocation && pathChanged) {
        // 失敗した画面の読み直しを待つ間に別の画面へ移ったら、移った先を読み直さない
        if (cancelStaleReload()) reloadCancelled = true;
    } else if (reloadCancelled) {
        // 移った先を読み終える前に戻ると、待ったままの元の画面がまた出てくるので、圏外でも予約し直す
        reloadCancelled = false;
        reloadForStaleDeploy(true, true);
    }

    // URL を開いて来た対局画面は、前のページで済まなかった引き継ぎを使わない
    const arrived =
        fromLocation !== undefined ||
        performance
            .getEntriesByType("navigation")
            .some((entry) => (entry as PerformanceNavigationTiming).type === "reload");
    if (toLocation.pathname !== "/play" || !arrived) clearPlayHandoff();
});
router.subscribe("onResolved", () => {
    reloadCancelled = false;
});

declare module "@tanstack/react-router" {
    interface Register {
        router: typeof router;
    }
}
