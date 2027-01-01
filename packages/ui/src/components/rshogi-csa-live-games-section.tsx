import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
/**
 * 棋譜の一覧の「進行中の対局」側（Web / Desktop 共通）。
 *
 * 取得・60 秒ごとの自動更新・ページングは `useRshogiLiveGameList` に任せ、その結果を受け取る。
 */

import type { ReactElement } from "react";
import type { useRshogiLiveGameList } from "../hooks/useRshogiLiveGameList";
import { Button } from "./button";
import { ListFooterText, ListMoreButton, ListNotice } from "./list-footer";
import { ListFrame } from "./list-frame";
import type { RshogiGameRowFocus } from "./rshogi-csa-game-list";
import { RshogiCsaLiveGameList } from "./rshogi-csa-live-game-list";

type LiveGames = ReturnType<typeof useRshogiLiveGameList>;

/**
 * 自動更新の状態と「更新」。取り直しに失敗しても、出ている行はそのまま残る。行が 1 つも無い失敗では、欄の中央に
 * 理由と「再試行」が出るので、場所だけを残して隠す。
 */
export function RshogiLiveGamesRefresh({ live }: { live: LiveGames }): ReactElement {
    return (
        <div
            className={cn(
                "flex items-center justify-between gap-3 max-sm:w-full",
                live.failure === "refresh" && live.games.length === 0 && "invisible",
            )}
        >
            <span className="text-xs text-wafuu-sumi-light">
                {live.failure === "refresh"
                    ? t("viewer.liveSection.staleMessage")
                    : t("viewer.liveSection.autoRefreshMessage")}
            </span>
            <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={live.refresh}
                disabled={live.isLoading}
                className="min-w-24 text-wafuu-sumi max-md:h-10"
            >
                {live.isLoading
                    ? t("viewer.liveSection.refreshingButton")
                    : t("viewer.liveSection.refreshButton")}
            </Button>
        </div>
    );
}

interface RshogiCsaLiveGamesSectionProps {
    live: LiveGames;
    returnFocus?: RshogiGameRowFocus;
    /** 行クリック時に gameId と押した行を返す (観戦ページへ進む)。 */
    onSelectGame: (gameId: string, element: HTMLElement) => void;
}

export function RshogiCsaLiveGamesSection({
    live,
    returnFocus,
    onSelectGame,
}: RshogiCsaLiveGamesSectionProps): ReactElement {
    const isEmpty = live.games.length === 0;
    return (
        <section
            aria-label={t("viewer.liveSection.heading")}
            className="flex flex-1 flex-col page-fill:min-h-0"
        >
            <ListFrame
                footer={
                    <>
                        <ListFooterText isError={live.failure === "more"}>
                            {live.failure === "more"
                                ? t("common.loadMoreError")
                                : !isEmpty &&
                                  t("games.list.visibleCount", { count: live.games.length })}
                        </ListFooterText>
                        <ListMoreButton
                            hasMore={live.hasMore}
                            isLoading={live.isLoading}
                            failed={live.failure === "more"}
                            onLoadMore={() => void live.loadMore()}
                        />
                    </>
                }
            >
                {!isEmpty ? (
                    <RshogiCsaLiveGameList
                        returnFocus={returnFocus}
                        games={live.games}
                        endedIds={live.endedIds}
                        onSelectGame={onSelectGame}
                    />
                ) : live.isLoading ? (
                    <ListNotice>{t("common.loadingMessage")}</ListNotice>
                ) : live.failure ? (
                    <ListNotice isError onRetry={live.refresh}>
                        {t("viewer.liveSection.staleMessage")}
                    </ListNotice>
                ) : (
                    <ListNotice>{t("viewer.liveList.emptyMessage")}</ListNotice>
                )}
            </ListFrame>
        </section>
    );
}
