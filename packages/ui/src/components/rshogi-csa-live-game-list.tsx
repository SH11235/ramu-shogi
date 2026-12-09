import { t } from "@shogi/i18n";
/**
 * rshogi CSA 進行中対局一覧コンポーネント。
 *
 * Web/Desktop 両方から共通で使う。表示用のフォーマットだけ担当し、
 * fetch / state 管理 (cursor, ページング, 再取得) は呼び出し側 (Page/View) で行う。
 *
 * 入力データ (`RshogiLiveGameSummary`) は match-client の decode 層通過後の
 * camelCase + epoch_ms 形式で受け取る前提。終局済一覧 (`RshogiCsaGameList`) と
 * 異なり、進行中対局には結果・手数が無いため「対局中」と出す。
 */

import type { RshogiLiveGameSummary, RshogiTimeControl } from "@shogi/match-client";
import type { ReactElement } from "react";
import { ListRow, ListRows, ListRowText, listRowTargetClassName } from "./list-row";
import type { RshogiGameRowFocus } from "./rshogi-csa-game-list";
import { RshogiMatchup } from "./rshogi-csa-matchup";
import { formatRshogiTimeControl } from "./rshogi-csa-time-control";
import { RshogiVenueBadge } from "./rshogi-csa-venue";

interface RshogiCsaLiveGameListProps {
    returnFocus?: RshogiGameRowFocus;
    games: RshogiLiveGameSummary[];
    /** 行クリック時に gameId を返す。 */
    onSelectGame: (gameId: string) => void;
    /** 「もっと読み込む」押下時に呼ばれる。`hasMore=true` のときのみ表示。 */
    onLoadMore?: () => void;
    /** 初回 / ページ追加読み込み中フラグ。 */
    isLoading?: boolean;
    /** 次ページが存在するか。 */
    hasMore?: boolean;
    /** 一覧が空のときに出すメッセージ (省略時はデフォルト)。 */
    emptyMessage?: string;
}

const pad2 = (n: number): string => n.toString().padStart(2, "0");

/** 数字だけの日時 (言語によらず同じ書き方。一覧の幅を言語で変えない)。ローカル時刻 */
const formatStartedAt = (epochMs: number | undefined): string => {
    if (epochMs === undefined) return t("viewer.metadata.unknownLabel");
    const d = new Date(epochMs);
    if (Number.isNaN(d.getTime())) return t("viewer.metadata.unknownLabel");
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
};

const formatClockSummary = (clock: RshogiTimeControl | undefined): string =>
    clock ? formatRshogiTimeControl(clock) : t("viewer.metadata.unknownTimeControlLabel");

export function RshogiCsaLiveGameList({
    returnFocus,
    games,
    onSelectGame,
    onLoadMore,
    isLoading,
    hasMore,
    emptyMessage,
}: RshogiCsaLiveGameListProps): ReactElement {
    const empty = games.length === 0;

    return (
        <div className="flex flex-col gap-3">
            {empty && !isLoading && (
                <p className="text-sm text-wafuu-sumi-light">
                    {emptyMessage ?? t("viewer.liveList.emptyMessage")}
                </p>
            )}

            {empty && isLoading && (
                <p className="text-sm text-wafuu-sumi-light">{t("common.loadingMessage")}</p>
            )}

            {!empty && (
                <ListRows aria-label={t("viewer.liveList.listLabel")}>
                    {games.map((game) => (
                        <ListRow key={game.gameId}>
                            <button
                                type="button"
                                onClick={() => onSelectGame(game.gameId)}
                                ref={
                                    returnFocus?.gameId === game.gameId
                                        ? returnFocus.ref
                                        : undefined
                                }
                                className={listRowTargetClassName}
                            >
                                <ListRowText
                                    title={
                                        <RshogiMatchup
                                            senteName={game.senteName}
                                            goteName={game.goteName}
                                        />
                                    }
                                    aside={formatStartedAt(game.startedAtMs)}
                                    meta={
                                        <>
                                            <span className="inline-flex items-center rounded-md bg-wafuu-washi-warm px-1.5 font-medium text-wafuu-shu">
                                                {t("viewer.liveList.playingLabel")}
                                            </span>
                                            <RshogiVenueBadge source={game.source} />
                                            <span>{formatClockSummary(game.timeControl)}</span>
                                        </>
                                    }
                                />
                            </button>
                        </ListRow>
                    ))}
                </ListRows>
            )}

            {hasMore && onLoadMore && (
                <div className="flex justify-center">
                    <button
                        type="button"
                        onClick={onLoadMore}
                        disabled={isLoading}
                        className="rounded-md border border-border px-4 py-1.5 text-sm text-wafuu-sumi transition-colors hover:bg-wafuu-kincha/10 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                        {isLoading
                            ? t("common.loadingMessage")
                            : t("viewer.navigation.loadMoreButton")}
                    </button>
                </div>
            )}
        </div>
    );
}
