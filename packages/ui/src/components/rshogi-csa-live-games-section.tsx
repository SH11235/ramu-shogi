import { t } from "@shogi/i18n";
/**
 * 終局済み一覧の上に置く「進行中の対局」セクション。
 *
 * Web / Desktop 共通。取得・60 秒ごとの自動更新・ページングは
 * `useRshogiLiveGameList` に任せる。進行中の対局が 0 件のあいだ (読み込み中や
 * 取得失敗を含む) は何も描画せず、終局済み一覧の表示を妨げない。
 */

import type { ReactElement } from "react";
import { useRshogiLiveGameList } from "../hooks/useRshogiLiveGameList";
import { SECTION_TITLE_CLASS } from "./heading-styles";
import type { RshogiGameRowFocus } from "./rshogi-csa-game-list";
import { RshogiCsaLiveGameList } from "./rshogi-csa-live-game-list";

interface RshogiCsaLiveGamesSectionProps {
    returnFocus?: RshogiGameRowFocus;
    /** rshogi 配信 API のベース URL。空のときはモック fixture を使う。 */
    apiBaseUrl?: string;
    /** 行クリック時に gameId を返す (観戦ページへ進む)。 */
    onSelectGame: (gameId: string) => void;
}

export function RshogiCsaLiveGamesSection({
    returnFocus,
    apiBaseUrl,
    onSelectGame,
}: RshogiCsaLiveGamesSectionProps): ReactElement | null {
    const { games, isLoading, errorMessage, hasMore, refresh, loadMore } =
        useRshogiLiveGameList(apiBaseUrl);

    // 進行中の対局が 1 件も無いときは、理由 (本当に 0 件・読み込み中・取得失敗) を問わず
    // セクションごと出さない。このセクションは終局済み一覧の上に添えるもので、空の枠や
    // エラーで終局済み一覧の表示を妨げないのが意図。取得に失敗しても 60 秒後に取り直す。
    if (games.length === 0) return null;

    return (
        <section aria-labelledby="rshogi-live-games-heading" className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 id="rshogi-live-games-heading" className={SECTION_TITLE_CLASS}>
                    {t("viewer.liveSection.heading")}
                </h2>
                <div className="flex items-center gap-3">
                    <span className="text-xs text-wafuu-sumi-light">
                        {errorMessage
                            ? t("viewer.liveSection.staleMessage")
                            : t("viewer.liveSection.autoRefreshMessage")}
                    </span>
                    <button
                        type="button"
                        onClick={refresh}
                        disabled={isLoading}
                        className="inline-flex h-9 items-center rounded-md border border-input bg-background px-3 text-sm text-wafuu-sumi transition-colors hover:bg-muted/50 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                        {isLoading
                            ? t("viewer.liveSection.refreshingButton")
                            : t("viewer.liveSection.refreshButton")}
                    </button>
                </div>
            </div>
            <RshogiCsaLiveGameList
                returnFocus={returnFocus}
                games={games}
                onSelectGame={onSelectGame}
                onLoadMore={() => void loadMore()}
                isLoading={isLoading}
                hasMore={hasMore}
            />
        </section>
    );
}
