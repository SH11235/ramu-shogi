// URL の検査で一覧画面や観戦クライアントを起動時に読み込まないよう、条件だけを分ける。
import type { SimpleMessageId } from "@shogi/i18n";
import type { RshogiGameResultKind } from "@shogi/match-client";
import { RSHOGI_VENUE_FILTERS, type RshogiVenueFilterKind } from "./rshogi-csa-venue";

export const MAX_TEXT_LENGTH = 200;

export const RESULT_OPTIONS: { value: RshogiGameResultKind; label: SimpleMessageId }[] = [
    { value: "resignation", label: "viewer.result.resignationLabel" },
    { value: "time_expired", label: "viewer.result.timeoutLabel" },
    { value: "draw", label: "viewer.result.repetitionLabel" },
    { value: "jishogi", label: "viewer.result.enteringKingLabel" },
    { value: "oute_sennichite", label: "viewer.result.perpetualCheckLabel" },
    { value: "abort", label: "viewer.search.combinedAbortFilterLabel" },
    { value: "max_moves", label: "viewer.result.moveLimitLabel" },
    { value: "abnormal", label: "viewer.result.abnormalLabel" },
];

/** 一覧の絞り込み条件。すべて省略可で、空なら新着順の一覧を出す。 */
export interface RshogiGameBrowserSearch {
    /** 終局済みの棋譜でなく、進行中の対局の一覧を出しているか。 */
    live?: 1;
    /** 対局場所。 */
    venue?: RshogiVenueFilterKind;
    /** イベント (完全一致)。 */
    event?: string;
    /** 対局者名 (部分一致)。 */
    name?: string;
    result?: RshogiGameResultKind;
    /** 終了日の下限 (`YYYY-MM-DD`)。 */
    from?: string;
    /** 終了日の上限 (`YYYY-MM-DD`)。 */
    to?: string;
    /** 2 ページ目以降のページ番号。 */
    page?: number;
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const normalizeText = (value: unknown): string | undefined => {
    // URL のクエリは `?event=2026` のように数値として解釈されて届くことがある。
    const text =
        typeof value === "string" ? value : typeof value === "number" ? String(value) : undefined;
    const trimmed = text?.trim();
    if (!trimmed || trimmed.length > MAX_TEXT_LENGTH) return undefined;
    return trimmed;
};

/** そのまま検索の条件にできるイベント名か。できない名前は、選択肢にも行のボタンにもしない。 */
export const isSearchableEvent = (event: string): boolean => normalizeText(event) === event;

/** 日付の欄は、年を打っている途中も 0002 年のような正しい日付を返す。 */
const FIRST_YEAR = "1900";

export const normalizeDate = (value: unknown): string | undefined => {
    if (typeof value !== "string" || !DATE_PATTERN.test(value) || value < FIRST_YEAR)
        return undefined;
    // Date は 2 月 31 日のような日付を翌月の日付に繰り上げるので、作った日付と見比べる。
    const [year, month, day] = value.split("-").map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    return date.toISOString().startsWith(value) ? value : undefined;
};

// 日付は YYYY-MM-DD なので文字列のまま比べられる。
export const isReversedRange = ({ from, to }: { from?: string; to?: string }): boolean =>
    Boolean(from && to && from > to);

/**
 * 外から来た値 (URL のクエリなど) を絞り込み条件に直す。
 * 不正な値・未知のキーは捨て、有効な条件だけを持つオブジェクトを返す。
 */
export function normalizeRshogiGameBrowserSearch(
    raw: Record<string, unknown>,
): RshogiGameBrowserSearch {
    const search: RshogiGameBrowserSearch = {};
    const venue = RSHOGI_VENUE_FILTERS.find((filter) => filter.kind === raw.venue)?.kind;
    if (venue) search.venue = venue;
    const event = normalizeText(raw.event);
    if (event) search.event = event;
    const name = normalizeText(raw.name);
    if (name) search.name = name;
    const result = RESULT_OPTIONS.find((option) => option.value === raw.result)?.value;
    if (result) search.result = result;
    const from = normalizeDate(raw.from);
    const to = normalizeDate(raw.to);
    if (!isReversedRange({ from, to })) {
        if (from) search.from = from;
        if (to) search.to = to;
    }
    const hasCondition = Object.keys(search).length > 0;
    const page =
        typeof raw.page === "string" && /^\d+$/.test(raw.page) ? Number(raw.page) : raw.page;
    if (hasCondition && typeof page === "number" && Number.isSafeInteger(page) && page > 1)
        search.page = page;
    if (raw.live === 1 || raw.live === "1") search.live = 1;
    return search;
}
