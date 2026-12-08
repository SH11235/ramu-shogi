import type { GameRecordSummary } from "@shogi/api-contract";
import { ListRow, ListRows, listRowTargetClassName } from "@shogi/ui/components/list-row";
import { getRouteApi, Link } from "@tanstack/react-router";
import type { ReactElement } from "react";
import { AuthRequiredCard } from "../../components/AuthRequiredCard";
import { HeaderNav } from "../../components/HeaderNav";
import { PageContainer } from "../../components/PageContainer";
import { PageHeader } from "../../components/PageHeader";
import { PageHeading } from "../../components/PageHeading";
import { GameRecordSummaryContent } from "./GameRecordSummaryContent";

import { useGameListPages } from "./useGameListPages";

const routeApi = getRouteApi("/games");

export default function GamesPage(): ReactElement {
    const loaderData = routeApi.useLoaderData() as {
        needsAuth: boolean;
        games: GameRecordSummary[];
        nextCursor: string | null;
    };
    const { needsAuth, games, nextCursor, isLoadingMore, loadFailed, handleLoadMore } =
        useGameListPages("/api/games", loaderData);

    return (
        <>
            <PageHeader
                items={[{ label: "ラム将棋", to: "/" }, { label: "マイ棋譜" }]}
                right={<HeaderNav />}
            />
            <PageContainer>
                <PageHeading title="マイ棋譜">
                    {!needsAuth && (
                        <p className="text-xs text-wafuu-sumi-light">{games.length}件を表示中</p>
                    )}
                </PageHeading>

                {needsAuth && (
                    <AuthRequiredCard
                        title="ログインすると棋譜を保存して確認できます"
                        detail="オンライン対局の棋譜が並び、別の端末からも見られます。"
                        nextPath="/games"
                        loginLabel="Google でログインして棋譜を見る"
                    />
                )}

                {!needsAuth && games.length === 0 && (
                    <p className="text-sm text-wafuu-sumi-light">
                        まだ保存済みの棋譜はありません。
                    </p>
                )}

                {!needsAuth && games.length > 0 && (
                    <ListRows>
                        {games.map((game) => (
                            <ListRow key={game.id}>
                                <Link
                                    to="/games/$gameId"
                                    params={{ gameId: game.id }}
                                    className={listRowTargetClassName}
                                >
                                    <GameRecordSummaryContent game={game} />
                                </Link>
                            </ListRow>
                        ))}
                    </ListRows>
                )}

                {!needsAuth && loadFailed && (
                    <p role="alert" className="text-center text-sm text-destructive">
                        棋譜の追加取得に失敗しました。時間をおいて再度お試しください。
                    </p>
                )}

                {!needsAuth && nextCursor && (
                    <div className="flex justify-center">
                        <button
                            type="button"
                            onClick={() => void handleLoadMore()}
                            disabled={isLoadingMore}
                            className="rounded-md border border-input px-6 py-2 text-sm font-medium text-wafuu-sumi transition-colors hover:bg-muted/50 disabled:pointer-events-none disabled:opacity-50"
                        >
                            {isLoadingMore ? "読み込み中..." : "もっと見る"}
                        </button>
                    </div>
                )}
            </PageContainer>
        </>
    );
}
