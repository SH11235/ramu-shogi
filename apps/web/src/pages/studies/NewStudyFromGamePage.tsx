import type { GameRecordSummary, GetGameResponse, ListGamesResponse } from "@shogi/api-contract";
import { cn } from "@shogi/design-system";
import { type SimpleMessageId, t } from "@shogi/i18n";
import { fetchRshogiGame } from "@shogi/match-client";
import { ListRow, ListRows, listRowTargetClassName } from "@shogi/ui/components/list-row";
import {
    RshogiCsaGameBrowser,
    type RshogiGameBrowserSearch,
} from "@shogi/ui/components/rshogi-csa-game-browser";
import { StudyBookFilePicker } from "@shogi/ui/components/study-workspace/StudyImportForm";
import { isStudyKifuRejection } from "@shogi/ui/components/study-workspace/studyEntry";
import type { StudyKifuSource } from "@shogi/ui/components/study-workspace/studyImport";
import { useUsageTracker } from "@shogi/ui/providers/UsageContext";
import { getRouteApi, useNavigate } from "@tanstack/react-router";
import type { KeyboardEvent, ReactElement } from "react";
import { useEffect, useRef, useState } from "react";
import { AuthRequiredCard } from "../../components/AuthRequiredCard";
import { HeaderNav } from "../../components/HeaderNav";
import { PageContainer } from "../../components/PageContainer";
import { PageHeader } from "../../components/PageHeader";
import { PageHeading } from "../../components/PageHeading";
import { useOpenStudy } from "../../hooks/useOpenStudy";
import {
    canOpenGameRecordAsStudy,
    createStudyFromKifuSource,
    openStudyFromGameRecord,
    openStudyFromRshogiGame,
} from "../../lib/studyEntry";
import { GameRecordSummaryContent } from "../games/GameRecordSummaryContent";

const routeApi = getRouteApi("/studies/new");

/** どこから選ぶか。`rshogi` は観戦の棋譜、`games` はマイ棋譜、`book` は定跡のファイル。 */
export type NewStudySource = "rshogi" | "games" | "book";

const SOURCES: { id: NewStudySource; label: SimpleMessageId }[] = [
    { id: "rshogi", label: "studiesPage.fromGame.viewerTab" },
    { id: "games", label: "studiesPage.fromGame.savedGamesTab" },
    { id: "book", label: "studiesPage.fromGame.bookTab" },
];

const resolveRshogiApiBaseUrl = (): string | undefined => {
    const raw = import.meta.env.VITE_RSHOGI_API_BASE as string | undefined;
    return raw?.trim() || undefined;
};

/**
 * 研究ノートで開く棋譜・定跡を選ぶ画面。選んだ棋譜は、棋譜を見る画面を経ずにそのまま研究ノートで開く
 * （同じ棋譜のノートがあればそれを開く）。定跡のファイルは毎回新しいノートにする。
 * 研究ノートの一覧の「ほかの棋譜・定跡から作る」から来る。
 */
export default function NewStudyFromGamePage(): ReactElement {
    const { from } = routeApi.useSearch();
    const source: NewStudySource = from ?? "rshogi";
    const navigate = useNavigate();
    const { openStudy, isBusy, error } = useOpenStudy();
    const track = useUsageTracker();
    // 絞り込みは、この画面の中だけで持つ（URL に置くのは、どちらの棋譜から選ぶかだけ）。
    const [rshogiSearch, setRshogiSearch] = useState<RshogiGameBrowserSearch>({});
    const rshogiApiBaseUrl = resolveRshogiApiBaseUrl();

    const openRshogiGame = (gameId: string): void => {
        void openStudy(async () =>
            openStudyFromRshogiGame(await fetchRshogiGame(gameId, { baseUrl: rshogiApiBaseUrl })),
        );
    };
    const openOwnGame = (gameId: string): void => {
        void openStudy(async () => {
            const response = await fetch(`/api/games/${encodeURIComponent(gameId)}`, {
                credentials: "same-origin",
            });
            if (response.status === 401) {
                throw new Error(t("studiesPage.fromGame.sessionExpiredError"));
            }
            if (!response.ok) throw new Error(t("studiesPage.fromGame.loadRecordError"));
            const { game } = (await response.json()) as GetGameResponse;
            if (!canOpenGameRecordAsStudy(game)) {
                throw new Error(t("studiesPage.fromGame.emptyRecordError"));
            }
            return openStudyFromGameRecord(game);
        });
    };

    // 中身を断られたときは、一覧の取り込み欄と同じく棋譜の読み込みの失敗として数える
    //（useOpenStudy が例外を握るので、取り込みのボタンの側では数えられない）。
    const openBookFile = (kifuSource: StudyKifuSource): Promise<void> =>
        openStudy(async () => {
            try {
                return await createStudyFromKifuSource(kifuSource);
            } catch (failure) {
                if (isStudyKifuRejection(failure)) track("failure", { kind: "kifu_load" });
                throw failure;
            }
        });

    const selectSource = (id: NewStudySource) => {
        void navigate({
            to: "/studies/new",
            search: id === "rshogi" ? {} : { from: id },
            replace: true,
        });
        document.getElementById(`new-study-tab-${id}`)?.focus();
    };
    const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
        const index = SOURCES.findIndex((item) => item.id === source);
        const next =
            event.key === "ArrowRight"
                ? (index + 1) % SOURCES.length
                : event.key === "ArrowLeft"
                  ? (index - 1 + SOURCES.length) % SOURCES.length
                  : event.key === "Home"
                    ? 0
                    : event.key === "End"
                      ? SOURCES.length - 1
                      : -1;
        if (next < 0) return;
        event.preventDefault();
        selectSource(SOURCES[next].id);
    };

    return (
        <>
            <PageHeader
                items={[
                    { label: t("seo.siteName"), to: "/" },
                    { label: t("seo.feature.studies.label"), to: "/studies" },
                    {
                        label: t(
                            source === "book"
                                ? "studiesPage.fromGame.bookBreadcrumbLabel"
                                : "studiesPage.fromGame.breadcrumbLabel",
                        ),
                    },
                ]}
                right={<HeaderNav />}
            />
            <PageContainer>
                <PageHeading
                    title={t(
                        source === "book"
                            ? "studiesPage.fromGame.bookHeading"
                            : "studiesPage.fromGame.heading",
                    )}
                    description={t(
                        source === "book"
                            ? "studiesPage.fromGame.bookDescription"
                            : "studiesPage.fromGame.description",
                    )}
                />

                <div
                    role="tablist"
                    aria-label={t("studiesPage.fromGame.tabsLabel")}
                    className="grid grid-cols-3 gap-1 rounded-lg border border-border bg-wafuu-washi-warm p-1 sm:max-w-md"
                >
                    {SOURCES.map((item) => (
                        <button
                            key={item.id}
                            id={`new-study-tab-${item.id}`}
                            type="button"
                            role="tab"
                            aria-selected={source === item.id}
                            aria-controls="new-study-tabpanel"
                            tabIndex={source === item.id ? 0 : -1}
                            onClick={() => selectSource(item.id)}
                            onKeyDown={handleTabKeyDown}
                            className={cn(
                                "h-10 rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                source === item.id
                                    ? "bg-card text-wafuu-shu shadow-sm"
                                    : "text-wafuu-sumi-light hover:text-wafuu-sumi",
                            )}
                        >
                            {t(item.label)}
                        </button>
                    ))}
                </div>

                {/* 用意している間と失敗したときの知らせ。一覧の上に場所を取らないよう、画面の上に重ねる。 */}
                {(isBusy || error) && (
                    <div className="pointer-events-none fixed inset-x-0 top-14 z-40 flex justify-center px-3">
                        {isBusy ? (
                            <output
                                aria-live="polite"
                                className="rounded-lg border border-border bg-card px-4 py-2 text-sm text-wafuu-sumi shadow-panel"
                            >
                                {t("studiesPage.fromGame.preparingMessage")}
                            </output>
                        ) : (
                            <p
                                role="alert"
                                className="rounded-lg border border-status-warning-border bg-status-warning-bg px-4 py-2 text-sm text-status-warning shadow-panel"
                            >
                                {error}
                            </p>
                        )}
                    </div>
                )}

                <div
                    id="new-study-tabpanel"
                    role="tabpanel"
                    aria-labelledby={`new-study-tab-${source}`}
                    inert={isBusy}
                    className={cn(isBusy && "opacity-60")}
                >
                    {source === "rshogi" ? (
                        <RshogiCsaGameBrowser
                            apiBaseUrl={rshogiApiBaseUrl}
                            search={rshogiSearch}
                            onSearchChange={setRshogiSearch}
                            onSelectGame={openRshogiGame}
                        />
                    ) : source === "games" ? (
                        <OwnGamesPicker onSelectGame={openOwnGame} />
                    ) : (
                        <StudyBookFilePicker onImport={openBookFile} busy={isBusy} />
                    )}
                </div>
            </PageContainer>
        </>
    );
}

type OwnGamesState =
    | { status: "loading" }
    | { status: "needsAuth" }
    | { status: "error" }
    | { status: "ready"; games: GameRecordSummary[]; nextCursor: string | null };

const fetchOwnGames = async (cursor: string | null, signal?: AbortSignal) => {
    const query = cursor ? `?${new URLSearchParams({ cursor }).toString()}` : "";
    const response = await fetch(`/api/games${query}`, { credentials: "same-origin", signal });
    if (response.status === 401) return "needsAuth" as const;
    if (!response.ok) throw new Error(t("studiesPage.fromGame.loadListError"));
    return (await response.json()) as ListGamesResponse;
};

/** マイ棋譜の一覧。押すと、その対局を研究ノートで開く。 */
function OwnGamesPicker({
    onSelectGame,
}: {
    onSelectGame: (gameId: string) => void;
}): ReactElement {
    const [state, setState] = useState<OwnGamesState>({ status: "loading" });
    const [isLoadingMore, setIsLoadingMore] = useState(false);
    const [loadMoreFailed, setLoadMoreFailed] = useState(false);
    // 画面を離れたら、続きの取得も止める。
    const loadMoreControllerRef = useRef<AbortController | null>(null);
    useEffect(() => () => loadMoreControllerRef.current?.abort(), []);

    useEffect(() => {
        const controller = new AbortController();
        fetchOwnGames(null, controller.signal)
            .then((result) => {
                if (controller.signal.aborted) return;
                setState(
                    result === "needsAuth"
                        ? { status: "needsAuth" }
                        : { status: "ready", games: result.games, nextCursor: result.nextCursor },
                );
            })
            .catch(() => {
                if (!controller.signal.aborted) setState({ status: "error" });
            });
        return () => controller.abort();
    }, []);

    const loadMore = async (): Promise<void> => {
        if (state.status !== "ready" || !state.nextCursor || isLoadingMore) return;
        setIsLoadingMore(true);
        setLoadMoreFailed(false);
        const controller = new AbortController();
        loadMoreControllerRef.current = controller;
        try {
            const result = await fetchOwnGames(state.nextCursor, controller.signal);
            setState((current) =>
                result === "needsAuth"
                    ? { status: "needsAuth" }
                    : current.status === "ready"
                      ? {
                            status: "ready",
                            games: [...current.games, ...result.games],
                            nextCursor: result.nextCursor,
                        }
                      : current,
            );
        } catch {
            // 続きだけが取れなかったときは、表示できている対局を残して、押し直せるようにする。
            if (!controller.signal.aborted) setLoadMoreFailed(true);
        } finally {
            if (!controller.signal.aborted) setIsLoadingMore(false);
        }
    };

    if (state.status === "loading") {
        return (
            <p className="text-sm text-wafuu-sumi-light">{t("common.loadingEllipsisMessage")}</p>
        );
    }
    if (state.status === "needsAuth") {
        return (
            <AuthRequiredCard
                title={t("studiesPage.fromGame.loginHeading")}
                detail={t("studiesPage.fromGame.loginDescription")}
                nextPath="/studies/new?from=games"
                loginLabel={t("studiesPage.fromGame.loginButton")}
            />
        );
    }
    if (state.status === "error") {
        return (
            <p role="alert" className="text-sm text-destructive">
                {t("studiesPage.fromGame.retryLoadListMessage")}
            </p>
        );
    }
    if (state.games.length === 0) {
        return (
            <p className="text-sm text-wafuu-sumi-light">
                {t("studiesPage.fromGame.emptyMessage")}
            </p>
        );
    }
    return (
        <div className="flex flex-col gap-4">
            <ListRows>
                {state.games.map((game) => (
                    <ListRow key={game.id}>
                        <button
                            type="button"
                            onClick={() => onSelectGame(game.id)}
                            aria-label={t("studiesPage.fromGame.openRecordButton", {
                                players: game.participants
                                    .map((participant) => participant.displayNameSnapshot)
                                    .join(t("studiesPage.fromGame.versusSeparator")),
                            })}
                            className={listRowTargetClassName}
                        >
                            <GameRecordSummaryContent game={game} />
                        </button>
                    </ListRow>
                ))}
            </ListRows>
            {state.nextCursor && (
                <div className="flex flex-col items-center gap-2">
                    {loadMoreFailed && (
                        <p role="alert" className="text-sm text-destructive">
                            {t("studiesPage.fromGame.loadMoreError")}
                        </p>
                    )}
                    <button
                        type="button"
                        onClick={() => void loadMore()}
                        disabled={isLoadingMore}
                        className="rounded-md border border-input px-6 py-2 text-sm font-medium text-wafuu-sumi transition-colors hover:bg-muted/50 disabled:pointer-events-none disabled:opacity-50"
                    >
                        {isLoadingMore
                            ? t("common.loadingEllipsisMessage")
                            : t("common.loadMoreButton")}
                    </button>
                </div>
            )}
        </div>
    );
}
