import type { GameRecordSummary, ListPublicGamesResponse } from "@shogi/api-contract";
import { cn } from "@shogi/design-system";
import { cardVariants } from "@shogi/ui/components/card";
import { getRouteApi, Link } from "@tanstack/react-router";
import type { ReactElement } from "react";
import { useState } from "react";
import { HeaderNav } from "../../components/HeaderNav";
import { PageContainer } from "../../components/PageContainer";
import { PageHeader } from "../../components/PageHeader";
import { PageHeading } from "../../components/PageHeading";
import { Section } from "../../components/Section";
import { formatGameResult } from "./gameResultUtils";

const routeApi = getRouteApi("/public/games");

function formatFinishedAt(finishedAt: string | null): string {
    if (!finishedAt) return "未完了";
    return new Date(finishedAt).toLocaleString("ja-JP");
}

export default function PublicGamesPage(): ReactElement {
    const loaderData = routeApi.useLoaderData() as {
        games: GameRecordSummary[];
        nextCursor: string | null;
    };
    const [games, setGames] = useState(loaderData.games);
    const [nextCursor, setNextCursor] = useState(loaderData.nextCursor);
    const [isLoadingMore, setIsLoadingMore] = useState(false);
    const [loadFailed, setLoadFailed] = useState(false);

    async function handleLoadMore(): Promise<void> {
        if (isLoadingMore || !nextCursor) return;
        setIsLoadingMore(true);
        setLoadFailed(false);

        try {
            const params = new URLSearchParams({ cursor: nextCursor });
            const response = await fetch(`/api/public/games?${params.toString()}`);
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const payload = (await response.json()) as ListPublicGamesResponse;
            setGames((prev) => [...prev, ...payload.games]);
            setNextCursor(payload.nextCursor);
        } catch {
            setLoadFailed(true);
        } finally {
            setIsLoadingMore(false);
        }
    }

    return (
        <>
            <PageHeader
                items={[{ label: "ラム将棋", to: "/" }, { label: "公開棋譜" }]}
                right={<HeaderNav />}
            />
            <PageContainer>
                <PageHeading
                    title="公開棋譜"
                    description="ユーザーが公開設定にした棋譜の一覧です。"
                />

                {games.length === 0 && (
                    <Section>
                        <p className="text-sm text-muted-foreground">
                            公開されている棋譜はまだありません。
                        </p>
                    </Section>
                )}

                {games.length > 0 && (
                    <div className="grid gap-4">
                        {games.map((game) => (
                            <Link
                                key={game.publicId ?? game.id}
                                to="/public/games/$publicId"
                                params={{ publicId: game.publicId ?? "" }}
                                className={cn(
                                    cardVariants({ elevation: "raised", interactive: true }),
                                    "p-5",
                                )}
                            >
                                <div className="flex flex-col gap-3">
                                    <div className="flex flex-col gap-1">
                                        <h2 className="text-base font-semibold text-foreground">
                                            {game.participants
                                                .map(
                                                    (participant) =>
                                                        participant.displayNameSnapshot,
                                                )
                                                .join(" vs ")}
                                        </h2>
                                        <p className="text-sm text-muted-foreground">
                                            {formatGameResult(game)}
                                        </p>
                                    </div>

                                    <div className="flex flex-wrap gap-4 text-xs text-muted-foreground">
                                        <span>終了: {formatFinishedAt(game.finishedAt)}</span>
                                    </div>
                                </div>
                            </Link>
                        ))}
                    </div>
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
