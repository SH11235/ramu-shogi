import type { GameRecordSummary } from "@shogi/api-contract";
import { cn } from "@shogi/design-system";
import { cardVariants } from "@shogi/ui/components/card";
import { getRouteApi, Link } from "@tanstack/react-router";
import type { ReactElement } from "react";
import { AuthRequiredCard } from "../../components/AuthRequiredCard";
import { HeaderNav } from "../../components/HeaderNav";
import { PageContainer } from "../../components/PageContainer";
import { PageHeader } from "../../components/PageHeader";
import { PageHeading } from "../../components/PageHeading";
import { Section } from "../../components/Section";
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
                items={[{ label: "ラム将棋", to: "/" }, { label: "棋譜一覧" }]}
                right={<HeaderNav />}
            />
            <PageContainer>
                <PageHeading
                    title="棋譜一覧"
                    description="保存済みのオンライン対局を確認できます。"
                >
                    {!needsAuth && (
                        <p className="text-xs text-muted-foreground">{games.length}件を表示中</p>
                    )}
                </PageHeading>

                {needsAuth && (
                    <AuthRequiredCard
                        title="ログインすると棋譜を保存して確認できます"
                        details={[
                            "保存済みのオンライン対局を一覧で見返せます。",
                            "別の端末から同じアカウントでログインしても棋譜を参照できます。",
                            "公開設定を切り替えて共有リンクを管理できます。",
                        ]}
                        nextPath="/games"
                        loginLabel="Googleでログインして棋譜を見る"
                    />
                )}

                {!needsAuth && games.length === 0 && (
                    <Section>
                        <p className="text-sm text-muted-foreground">
                            まだ保存済みの棋譜はありません。
                        </p>
                    </Section>
                )}

                {!needsAuth && games.length > 0 && (
                    <div className="grid gap-4">
                        {games.map((game) => (
                            <Link
                                key={game.id}
                                to="/games/$gameId"
                                params={{ gameId: game.id }}
                                className={cn(
                                    cardVariants({ elevation: "raised", interactive: true }),
                                    "p-5",
                                )}
                            >
                                <GameRecordSummaryContent game={game} />
                            </Link>
                        ))}
                    </div>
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
                            className="rounded-md border border-input px-6 py-2 text-sm font-medium text-foreground transition-colors hover:bg-muted/50 disabled:pointer-events-none disabled:opacity-50"
                        >
                            {isLoadingMore ? "読み込み中..." : "もっと見る"}
                        </button>
                    </div>
                )}
            </PageContainer>
        </>
    );
}
