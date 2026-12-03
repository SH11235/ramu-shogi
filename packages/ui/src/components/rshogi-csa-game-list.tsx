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
import { Fragment, type ReactElement, type ReactNode } from "react";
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

/** 結果の行に出す勝者名の幅 (半角の文字数)。全文は同じカードの見出しにある。 */
const WINNER_NAME_BUDGET = 16;

function RshogiResultSummary({ game }: { game: RshogiGameSummary }): ReactElement {
    const result = game.result;
    if (!result) return <span>結果: 未確定</span>;
    const reason = ` (${rshogiResultReason(result)})`;
    const winnerName =
        result.winner === "sente"
            ? game.senteName
            : result.winner === "gote"
              ? game.goteName
              : undefined;
    if (winnerName === undefined) {
        return (
            <span className="font-medium text-wafuu-sumi">
                {isRshogiDraw(result) ? "引分" : "勝敗なし"}
                {reason}
            </span>
        );
    }
    const mark = result.winner === "sente" ? "☗" : "☖";
    // 名前の無い対局者は「☗勝」のように手番の印だけで示す。
    if (winnerName.trim() === "") {
        return (
            <span className="font-medium text-wafuu-sumi">
                {mark}勝{reason}
            </span>
        );
    }
    // CSS の省略だと切れ目と「の勝ち」の間に隙間が残るので、文字数で縮める。
    return (
        <span className="font-medium text-wafuu-sumi">
            {mark}
            {shortenName(winnerName, WINNER_NAME_BUDGET)}の勝ち{reason}
        </span>
    );
}

/** 「_」の直後を折り返し位置にして、長いエンジン名を区切りで折る。 */
function BreakableName({ name }: { name: string }): ReactElement {
    const parts = name.split("_");
    const offsets = parts.map((_, index) =>
        parts.slice(0, index).reduce((sum, part) => sum + part.length + 1, 0),
    );
    return (
        <>
            {parts.map((part, index) => (
                <Fragment key={offsets[index]}>
                    {index > 0 && (
                        <>
                            _<wbr />
                        </>
                    )}
                    {part}
                </Fragment>
            ))}
        </>
    );
}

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
                {/* 空白の無い長いエンジン名も途中で折り返す。手番の印だけが行に残らないよう、名前とは改行しない空白でつなぐ。 */}
                <span className="min-w-0 text-sm font-semibold text-wafuu-sumi [overflow-wrap:anywhere]">
                    ☗{"\u00a0"}
                    <BreakableName name={game.senteName} /> vs ☖{"\u00a0"}
                    <BreakableName name={game.goteName} />
                </span>
                <span className="text-xs text-muted-foreground">
                    {formatStartedAt(game.startedAtMs)}
                </span>
            </span>
            <span className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                <RshogiVenueBadge source={game.source} />
                <RshogiResultSummary game={game} />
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
