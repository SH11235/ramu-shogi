import type { GameRecordSummary } from "@shogi/api-contract";
import { ListRow, ListRows, listRowTargetClassName } from "@shogi/ui/components/list-row";
import { getRouteApi, Link } from "@tanstack/react-router";
import type { ReactElement } from "react";
import { HeaderNav } from "../../components/HeaderNav";
import { PageContainer } from "../../components/PageContainer";
import { PageHeader } from "../../components/PageHeader";
import { PageHeading } from "../../components/PageHeading";
import { GameRecordSummaryContent } from "./GameRecordSummaryContent";

import { useGameListPages } from "./useGameListPages";

const routeApi = getRouteApi("/public/games");

export default function PublicGamesPage(): ReactElement {
    const loaderData = routeApi.useLoaderData() as {
        games: GameRecordSummary[];
        nextCursor: string | null;
    };
    const { games, nextCursor, isLoadingMore, loadFailed, handleLoadMore } = useGameListPages(
        "/api/public/games",
        loaderData,
    );

    return (
        <>
            <PageHeader
                items={[{ label: "ラム将棋", to: "/" }, { label: "公開棋譜" }]}
                right={<HeaderNav />}
            />
            <PageContainer>
                <PageHeading title="公開棋譜" />

                {games.length === 0 && (
                    <p className="text-sm text-wafuu-sumi-light">
                        公開されている棋譜はまだありません。
                    </p>
                )}

                {games.length > 0 && (
                    <ListRows>
                        {games.map((game) => (
                            <ListRow key={game.publicId ?? game.id}>
                                <Link
                                    to="/public/games/$publicId"
                                    params={{ publicId: game.publicId ?? "" }}
                                    className={listRowTargetClassName}
                                >
                                    <GameRecordSummaryContent game={game} showOwnership={false} />
                                </Link>
                            </ListRow>
                        ))}
                    </ListRows>
                )}

                {loadFailed && (
                    <p role="alert" className="text-center text-sm text-destructive">
                        棋譜の追加取得に失敗しました。時間をおいて再度お試しください。
                    </p>
                )}

                {nextCursor && (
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
