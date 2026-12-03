/**
 * rshogi CSA 棋譜一覧コンポーネント。
 *
 * Web/Desktop 両方から共通で使う。表示用のフォーマットだけ担当し、
 * fetch / state 管理 (cursor, ページング) は呼び出し側 (Page) で行う。
 *
 * 入力データ (`RshogiGameSummary`) は match-client の decode 層通過後の
 * camelCase + epoch_ms 形式で受け取る前提。
 */

import type { RshogiGameSummary, RshogiTimeControl } from "@shogi/match-client";
import type { ReactElement, ReactNode } from "react";
import { isRshogiDraw, rshogiResultReason } from "./rshogi-csa-result-label";
import {
    formatRshogiEventLabel,
    formatRshogiTimeControl,
    rshogiEventRepeatsVenueAndClock,
} from "./rshogi-csa-time-control";
import { RshogiVenueBadge } from "./rshogi-csa-venue";

export interface RshogiGameRowFocus {
    gameId: string;
    ref: (element: HTMLElement | null) => void;
}

interface RshogiCsaGameListProps {
    returnFocus?: RshogiGameRowFocus;
    games: RshogiGameSummary[];
    onSelect: (gameId: string, element: HTMLElement) => void;
    /**
     * 対局の URL。渡すとカードをリンクにし、新しいタブで開く・リンクをコピーできるようにする
     * （修飾キーなしの左クリックは `onSelect` に任せる）。
     */
    getGameHref?: (gameId: string) => string;
    /**
     * イベントタグ押下時にイベント名を返す。渡すとタグがボタンになり、
     * 渡さなければ押せないラベルとして表示する。
     */
    onSelectEvent?: (event: string) => void;
    /** 「もっと読み込む」押下時に呼ばれる。`hasMore=true` のときのみ表示。 */
    onLoadMore?: () => void;
    /** 初回 / ページ追加読み込み中フラグ。 */
    isLoading?: boolean;
    /** 次ページが存在するか。 */
    hasMore?: boolean;
    /** 一覧が空のときに出すメッセージ (省略時はデフォルト)。 */
    emptyMessage?: string;
    /** 一覧が空のときにメッセージの下へ出す操作 (条件を外すボタンなど)。 */
    emptyActions?: ReactNode;
}

const pad2 = (n: number): string => n.toString().padStart(2, "0");

/** 既存 ramu-shogi の慣習に揃えた `YYYY-MM-DD HH:mm` (ローカル時刻) フォーマット。 */
const formatStartedAt = (epochMs: number | undefined): string => {
    if (epochMs === undefined) return "不明";
    const d = new Date(epochMs);
    if (Number.isNaN(d.getTime())) return "不明";
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
};

const formatClockSummary = (clock: RshogiTimeControl | undefined): string =>
    clock ? formatRshogiTimeControl(clock) : "持ち時間: 不明";

const formatResultSummary = (game: RshogiGameSummary): string => {
    const result = game.result;
    if (!result) return "結果: 未確定";
    const winnerLabel =
        result.winner === "sente"
            ? "☗勝"
            : result.winner === "gote"
              ? "☖勝"
              : isRshogiDraw(result)
                ? "引分"
                : "勝敗なし";
    return `${winnerLabel} (${rshogiResultReason(result)})`;
};

const EVENT_TAG_CLASS =
    "inline-flex min-h-7 max-w-full items-center rounded-full border border-border bg-background px-2.5 py-0.5 text-xs text-wafuu-sumi";

/** イベントタグ。`onSelect` があれば押して絞り込めるボタンにする。 */
function RshogiEventTag({
    game,
    onSelect,
}: {
    game: RshogiGameSummary & { event: string };
    onSelect?: (event: string) => void;
}): ReactElement | null {
    const { event } = game;
    // 対局場所と持ち時間がイベント名と同じことを伝えているときは、名前を繰り返さない。
    // 絞り込みだけを、名札のタグと見分けが付くよう文字のリンクの形で出す。
    if (rshogiEventRepeatsVenueAndClock(event, game.source, game.timeControl)) {
        if (!onSelect) return null;
        const text = "このイベントで絞り込む";
        return (
            <button
                type="button"
                onClick={() => onSelect(event)}
                aria-label={`${text}（${formatRshogiEventLabel(event)}）`}
                className="relative z-10 min-h-7 rounded text-xs text-wafuu-sumi underline underline-offset-2 hover:decoration-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-wafuu-shu"
            >
                {text}
            </button>
        );
    }
    if (!onSelect) {
        return (
            <span className={EVENT_TAG_CLASS}>
                <span className="sr-only">イベント: </span>
                <span className="truncate">{formatRshogiEventLabel(event)}</span>
            </span>
        );
    }
    return (
        <button
            type="button"
            onClick={() => onSelect(event)}
            aria-label={`イベント「${formatRshogiEventLabel(event)}」で絞り込む`}
            className={`${EVENT_TAG_CLASS} relative z-10 transition-colors hover:border-wafuu-shu hover:text-wafuu-shu focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-wafuu-shu`}
        >
            <span className="truncate">{formatRshogiEventLabel(event)}</span>
        </button>
    );
}

const CARD_TARGET_CLASS =
    "flex w-full flex-col gap-1 rounded-lg text-left after:absolute after:inset-0 after:rounded-lg focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-wafuu-shu";

function RshogiGameCardBody({ game }: { game: RshogiGameSummary }): ReactElement {
    return (
        <>
            <span className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-sm font-semibold text-wafuu-sumi">
                    ☗ {game.senteName} vs ☖ {game.goteName}
                </span>
                <span className="text-xs text-muted-foreground">
                    {formatStartedAt(game.startedAtMs)}
                </span>
            </span>
            <span className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                <RshogiVenueBadge source={game.source} />
                <span>{formatResultSummary(game)}</span>
                <span>{formatClockSummary(game.timeControl)}</span>
                {game.movesCount !== undefined && <span>{game.movesCount}手</span>}
            </span>
        </>
    );
}

export function RshogiCsaGameList({
    returnFocus,
    games,
    onSelect,
    getGameHref,
    onSelectEvent,
    onLoadMore,
    isLoading,
    hasMore,
    emptyMessage,
    emptyActions,
}: RshogiCsaGameListProps): ReactElement {
    const empty = games.length === 0;

    return (
        <div className="flex flex-col gap-3">
            {empty && !isLoading && (
                <div className="flex flex-col gap-3 rounded-lg border border-border bg-wafuu-washi-warm p-4 text-sm text-muted-foreground">
                    <p>{emptyMessage ?? "棋譜がまだありません。"}</p>
                    {emptyActions}
                </div>
            )}

            {empty && isLoading && (
                <div className="rounded-lg border border-border bg-wafuu-washi-warm p-4 text-sm text-muted-foreground">
                    読み込み中...
                </div>
            )}

            {!empty && (
                <ul className="flex flex-col gap-2" aria-label="棋譜一覧">
                    {games.map((game) => (
                        <li
                            key={game.gameId}
                            className="relative flex flex-col gap-1 rounded-lg border border-border bg-wafuu-washi-warm p-3 transition-colors hover:bg-wafuu-kincha/10"
                        >
                            {/* カード全体を押せるよう、リンク（ボタン）の ::after をカードいっぱいに広げる。
                                イベントタグは別のボタンとして手前 (z-10) に置き、入れ子にしない。 */}
                            {getGameHref ? (
                                <a
                                    href={getGameHref(game.gameId)}
                                    onClick={(event) => {
                                        // 中クリック・修飾キー付きのクリックはブラウザに任せて新しいタブなどで開く。
                                        if (
                                            event.button !== 0 ||
                                            event.metaKey ||
                                            event.ctrlKey ||
                                            event.shiftKey ||
                                            event.altKey
                                        )
                                            return;
                                        event.preventDefault();
                                        onSelect(game.gameId, event.currentTarget);
                                    }}
                                    ref={
                                        returnFocus?.gameId === game.gameId
                                            ? returnFocus.ref
                                            : undefined
                                    }
                                    className={CARD_TARGET_CLASS}
                                >
                                    <RshogiGameCardBody game={game} />
                                </a>
                            ) : (
                                <button
                                    type="button"
                                    onClick={(event) => onSelect(game.gameId, event.currentTarget)}
                                    ref={
                                        returnFocus?.gameId === game.gameId
                                            ? returnFocus.ref
                                            : undefined
                                    }
                                    className={CARD_TARGET_CLASS}
                                >
                                    <RshogiGameCardBody game={game} />
                                </button>
                            )}
                            {game.event &&
                                (onSelectEvent ||
                                    !rshogiEventRepeatsVenueAndClock(
                                        game.event,
                                        game.source,
                                        game.timeControl,
                                    )) && (
                                    <div className="flex flex-wrap gap-2">
                                        <RshogiEventTag
                                            game={{ ...game, event: game.event }}
                                            onSelect={onSelectEvent}
                                        />
                                    </div>
                                )}
                            {/* 対局 ID はスマホの幅では出さない（一覧が縦に長くなるだけで、押す先でも分かる）。 */}
                            <div className="hidden text-[11px] font-mono text-muted-foreground/80 sm:block">
                                {game.gameId}
                            </div>
                        </li>
                    ))}
                </ul>
            )}

            {hasMore && onLoadMore && (
                <div className="flex justify-center">
                    <button
                        data-usage-action="viewer.load_more"
                        type="button"
                        onClick={onLoadMore}
                        disabled={isLoading}
                        className="rounded-md border border-border px-4 py-1.5 text-sm text-wafuu-sumi transition-colors hover:bg-wafuu-kincha/10 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                        {isLoading ? "読み込み中..." : "もっと読み込む"}
                    </button>
                </div>
            )}
        </div>
    );
}
