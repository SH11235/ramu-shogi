import { t, tRich } from "@shogi/i18n";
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
import { ListRow, ListRows } from "./list-row";
import { RshogiMatchup } from "./rshogi-csa-matchup";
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
     * 対局の URL。渡すと行をリンクにし、新しいタブで開く・リンクをコピーできるようにする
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

/** 数字だけの日時 (言語によらず同じ書き方。一覧の幅を言語で変えない)。ローカル時刻 */
const formatStartedAt = (epochMs: number | undefined): string => {
    if (epochMs === undefined) return t("viewer.metadata.unknownLabel");
    const d = new Date(epochMs);
    if (Number.isNaN(d.getTime())) return t("viewer.metadata.unknownLabel");
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
};

const formatClockSummary = (clock: RshogiTimeControl | undefined): string =>
    clock ? formatRshogiTimeControl(clock) : t("viewer.metadata.unknownTimeControlLabel");

// 全角は半角 2 つ分の幅として数える。
const isWideChar = (char: string): boolean =>
    (char.codePointAt(0) ?? 0) > 0xffff || /[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦]/.test(char);

/** 名前を半角 `budget` 文字分の幅までに縮め、超える分を「…」にする。 */
// Intl.Segmenter の無いブラウザー (Firefox 125 未満) でもモジュールを読み込めるよう、使うときに作る。
let graphemeSegmenter: Intl.Segmenter | null | undefined;

/** 結合濁点などを前の文字から切り離さないよう書記素で分ける。Segmenter が無ければコードポイントで分ける。 */
const splitGraphemes = (text: string): string[] => {
    if (graphemeSegmenter === undefined) {
        graphemeSegmenter =
            typeof Intl.Segmenter === "function"
                ? new Intl.Segmenter("ja", { granularity: "grapheme" })
                : null;
    }
    if (!graphemeSegmenter) return Array.from(text);
    return Array.from(graphemeSegmenter.segment(text), ({ segment }) => segment);
};

const shortenName = (name: string, budget: number): string => {
    const chars = splitGraphemes(name);
    const widths = chars.map((char) => (isWideChar(char) ? 2 : 1));
    if (widths.reduce((sum, width) => sum + width, 0) <= budget) return name;
    let used = 0;
    let kept = 0;
    // 「…」も全角 1 文字分の幅を取る。
    while (kept < chars.length && used + widths[kept] <= budget - 2) {
        used += widths[kept];
        kept += 1;
    }
    return `${chars.slice(0, kept).join("")}…`;
};

/** 結果の行に出す勝者名の幅 (半角の文字数)。全文は同じ行の主題にある。 */
const WINNER_NAME_BUDGET = 16;

function RshogiResultSummary({ game }: { game: RshogiGameSummary }): ReactElement {
    const result = game.result;
    if (!result) return <span>{t("viewer.recordList.pendingResultLabel")}</span>;
    const reason = rshogiResultReason(result);
    const winnerName =
        result.winner === "sente"
            ? game.senteName
            : result.winner === "gote"
              ? game.goteName
              : undefined;
    if (winnerName === undefined) {
        return (
            <span className="font-medium text-wafuu-sumi">
                {t("viewer.recordList.resultLabel", {
                    result: isRshogiDraw(result)
                        ? t("viewer.recordList.drawLabel")
                        : t("viewer.recordList.noWinnerLabel"),
                    reason,
                })}
            </span>
        );
    }
    const mark = result.winner === "sente" ? "☗" : "☖";
    // 名前の無い対局者は「☗勝」のように手番の印だけで示す。
    if (winnerName.trim() === "") {
        return (
            <span className="font-medium text-wafuu-sumi">
                {t("viewer.recordList.anonymousWinnerLabel", { mark, reason })}
            </span>
        );
    }
    // CSS の省略だと切れ目と「の勝ち」の間に隙間が残るので、文字数で縮める。
    const name = shortenName(winnerName, WINNER_NAME_BUDGET);
    const loserName = result.winner === "sente" ? game.goteName : game.senteName;
    // 同じ行の主題の名前の隣に手番の印があるので、勝者は名前だけで示す。縮めた名前が両者で
    // 同じに見える対局 (自己対局、版違いのエンジンなど) は名前で区別できないので、手番の印を添える。
    // 濁点を結合文字で書いた名前も同じに見えるので、正規化して比べる。
    const looksSame =
        name.normalize("NFC") === shortenName(loserName, WINNER_NAME_BUDGET).normalize("NFC");
    return (
        <span className="font-medium text-wafuu-sumi">
            {looksSame
                ? t("viewer.recordList.sameNameWinnerLabel", { mark, name, reason })
                : t("viewer.recordList.namedWinnerLabel", { name, reason })}
        </span>
    );
}

const EVENT_TAG_CLASS =
    "hidden min-w-0 items-center rounded-md bg-wafuu-washi-warm px-1.5 text-xs text-wafuu-sumi sm:inline-flex";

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
        const text = t("viewer.recordList.filterEventHint");
        return (
            <button
                type="button"
                onClick={() => onSelect(event)}
                aria-label={t("viewer.recordList.filterEventHintLabel", {
                    event: formatRshogiEventLabel(event),
                })}
                className="relative z-10 min-w-0 truncate max-sm:hidden rounded-md text-xs text-wafuu-ai sm:shrink-0 underline underline-offset-2 hover:decoration-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
                {text}
            </button>
        );
    }
    if (!onSelect) {
        return (
            <span className={EVENT_TAG_CLASS}>
                {tRich("viewer.recordList.eventTagLabel", {
                    event: formatRshogiEventLabel(event),
                    prefix: (chunks) => (
                        <span key="prefix" className="sr-only">
                            {chunks}
                        </span>
                    ),
                    name: (chunks) => (
                        <span key="name" className="truncate">
                            {chunks}
                        </span>
                    ),
                })}
            </span>
        );
    }
    return (
        <button
            type="button"
            onClick={() => onSelect(event)}
            aria-label={t("viewer.recordList.filterEventButton", {
                event: formatRshogiEventLabel(event),
            })}
            className={`${EVENT_TAG_CLASS} relative z-10 text-wafuu-ai underline underline-offset-2 hover:decoration-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring`}
        >
            <span className="truncate">{formatRshogiEventLabel(event)}</span>
        </button>
    );
}

// 行全体を押せるよう、リンク（ボタン）の ::after を行いっぱいに広げる。
// イベントで絞り込むボタンは別のボタンとして手前 (z-10) に置き、入れ子にしない。
const ROW_TARGET_CLASS =
    "flex w-full min-w-0 items-baseline gap-3 text-left after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring";

function RshogiGameRowTitle({ game }: { game: RshogiGameSummary }): ReactElement {
    return (
        <>
            <span className="min-w-0 flex-1 text-base font-medium text-wafuu-sumi">
                <RshogiMatchup senteName={game.senteName} goteName={game.goteName} />
            </span>
            <span className="hidden shrink-0 text-xs text-wafuu-sumi-light tabular-nums sm:inline">
                {formatStartedAt(game.startedAtMs)}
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
                <div className="flex flex-col gap-3 text-sm text-wafuu-sumi-light">
                    <p>{emptyMessage ?? t("viewer.recordList.emptyMessage")}</p>
                    {emptyActions}
                </div>
            )}

            {empty && isLoading && (
                <p className="text-sm text-wafuu-sumi-light">{t("common.loadingMessage")}</p>
            )}

            {!empty && (
                <ListRows aria-label={t("viewer.search.recordsLabel")}>
                    {games.map((game) => (
                        <ListRow
                            key={game.gameId}
                            data-game-id={game.gameId}
                            className="relative flex-col justify-center gap-0.5 px-2 py-2 transition-colors hover:bg-wafuu-washi-warm/60"
                        >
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
                                    className={ROW_TARGET_CLASS}
                                >
                                    <RshogiGameRowTitle game={game} />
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
                                    className={ROW_TARGET_CLASS}
                                >
                                    <RshogiGameRowTitle game={game} />
                                </button>
                            )}
                            {/* 名前が長くて入りきらないときは、勝敗を省かず次の行へ送る。 */}
                            <span className="flex min-w-0 flex-wrap items-baseline gap-x-2 overflow-hidden text-xs text-wafuu-sumi-light sm:flex-nowrap sm:gap-x-3">
                                <span className="shrink-0 tabular-nums sm:hidden">
                                    {formatStartedAt(game.startedAtMs)}
                                </span>
                                <span className="min-w-0 max-w-full truncate sm:shrink-0">
                                    <RshogiResultSummary game={game} />
                                </span>
                                {game.movesCount !== undefined && (
                                    <span className="shrink-0">
                                        {t("viewer.recordList.moveCountLabel", {
                                            count: game.movesCount,
                                        })}
                                    </span>
                                )}
                                {/* 狭い幅では日時・結果・手数で埋まるので、対局場所と持ち時間は行の先の画面に任せる。 */}
                                <span className="min-w-0 truncate *:mr-3 *:last:mr-0 max-sm:hidden">
                                    <RshogiVenueBadge source={game.source} />
                                    <span>{formatClockSummary(game.timeControl)}</span>
                                </span>
                                {game.event &&
                                    (onSelectEvent ||
                                        !rshogiEventRepeatsVenueAndClock(
                                            game.event,
                                            game.source,
                                            game.timeControl,
                                        )) && (
                                        <RshogiEventTag
                                            game={{ ...game, event: game.event }}
                                            onSelect={onSelectEvent}
                                        />
                                    )}
                            </span>
                        </ListRow>
                    ))}
                </ListRows>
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
                        {isLoading
                            ? t("common.loadingMessage")
                            : t("viewer.navigation.loadMoreButton")}
                    </button>
                </div>
            )}
        </div>
    );
}
