import { cn } from "@shogi/design-system";
import { t, tRich } from "@shogi/i18n";
/**
 * rshogi CSA 棋譜一覧の行。
 *
 * Web/Desktop 両方から共通で使う。表示用のフォーマットだけ担当し、取得・ページ送り・
 * 0 件や失敗の知らせは、一覧の枠と足を持つ呼び出し側で行う。
 *
 * 入力データ (`RshogiGameSummary`) は match-client の decode 層通過後の
 * camelCase + epoch_ms 形式で受け取る前提。
 */

import type { RshogiGameSummary, RshogiTimeControl } from "@shogi/match-client";
import type { ReactElement } from "react";
import { formatListDateTime } from "./list-date-time";
import { ListRow, ListRows } from "./list-row";
import { isSearchableEvent } from "./rshogi-csa-game-search";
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
     * 渡さないときと、検索の条件にできない名前は、押せないラベルとして表示する。
     */
    onSelectEvent?: (event: string) => void;
    /** 一覧がこのイベントだけの棋譜のとき。どの行も同じ名前になるので、行には出さない。 */
    filteredEvent?: string;
}

const formatStartedAt = (epochMs: number | undefined): string =>
    formatListDateTime(epochMs) ?? t("viewer.metadata.unknownLabel");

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

// 文字の高さだけでは押しにくいので、見た目を変えずに押せる範囲を ::after で行の高さまで広げる。
// ボタン自身を overflow-hidden にすると ::after も切れるので、文字の省略は中の span で行う。
const EVENT_BUTTON_CLASS =
    "relative z-10 min-w-0 rounded-md text-xs text-wafuu-ai underline underline-offset-2 after:absolute after:-inset-x-2 after:-inset-y-3 after:content-[''] hover:decoration-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

/** イベントタグ。`onSelect` があり、検索の条件にできる名前なら、押して絞り込めるボタンにする。 */
function RshogiEventTag({
    game,
    onSelect: onSelectEvent,
}: {
    game: RshogiGameSummary & { event: string };
    onSelect?: (event: string) => void;
}): ReactElement | null {
    const { event } = game;
    const onSelect = isSearchableEvent(event) ? onSelectEvent : undefined;
    // 対局場所と持ち時間がイベント名と同じことを伝えているときは、名前を繰り返さない。
    // 絞り込みだけを、名札のタグと見分けが付くよう文字のリンクの形で出す。
    if (rshogiEventRepeatsVenueAndClock(event, game.source, game.timeControl)) {
        if (!onSelect) return null;
        return (
            <button
                type="button"
                onClick={() => onSelect(event)}
                aria-label={t("viewer.recordList.filterEventHintLabel", {
                    event: formatRshogiEventLabel(event),
                })}
                className={cn(EVENT_BUTTON_CLASS, "shrink-0 max-sm:hidden")}
            >
                {t("viewer.recordList.filterEventHint")}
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
            className={cn(EVENT_TAG_CLASS, EVENT_BUTTON_CLASS)}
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
    filteredEvent,
}: RshogiCsaGameListProps): ReactElement {
    return (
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
                            ref={returnFocus?.gameId === game.gameId ? returnFocus.ref : undefined}
                            className={ROW_TARGET_CLASS}
                        >
                            <RshogiGameRowTitle game={game} />
                        </a>
                    ) : (
                        <button
                            type="button"
                            onClick={(event) => onSelect(game.gameId, event.currentTarget)}
                            ref={returnFocus?.gameId === game.gameId ? returnFocus.ref : undefined}
                            className={ROW_TARGET_CLASS}
                        >
                            <RshogiGameRowTitle game={game} />
                        </button>
                    )}
                    {/* 名前が長くて入りきらないときは、勝敗を省かず次の行へ送る。 */}
                    <span className="flex min-w-0 flex-wrap items-baseline gap-x-2 overflow-hidden text-xs text-wafuu-sumi-light sm:flex-nowrap sm:gap-x-3 sm:overflow-visible">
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
                            game.event !== filteredEvent &&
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
    );
}
