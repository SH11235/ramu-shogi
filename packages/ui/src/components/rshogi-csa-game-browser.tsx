import { type SimpleMessageId, t } from "@shogi/i18n";
/**
 * rshogi viewer の一覧画面本体 (進行中の対局 + 検索フォーム + 終局済み一覧)。
 *
 * Web / Desktop 共通。絞り込み条件 (`search`) は呼び出し側が持つ:
 * Web は URL のクエリ、Desktop はコンポーネントの state に置く。
 * フォームの「検索」・イベントタグ・「クリア」は `onSearchChange` で条件を渡すだけで、
 * 実際の検索は `search` が変わったときに走る。
 */

import type {
    FetchRshogiGameSearchOptions,
    RshogiGameEventSummary,
    RshogiGameListPage,
    RshogiGameResultKind,
    RshogiGameSearchPage,
    RshogiGameSummary,
} from "@shogi/match-client";
import {
    fetchRshogiGameEvents,
    fetchRshogiGameList,
    fetchRshogiGameSearch,
} from "@shogi/match-client";
import {
    type FormEvent,
    type ReactElement,
    useEffect,
    useEffectEvent,
    useId,
    useRef,
    useState,
} from "react";
import { SECTION_TITLE_CLASS } from "./heading-styles";
import { Input } from "./input";
import { NativeSelect } from "./native-select";
import { findRshogiEventMeta, RshogiEventMetaLine } from "./rshogi-csa-event-meta";
import { RshogiCsaGameList, type RshogiGameRowFocus } from "./rshogi-csa-game-list";
import { RshogiCsaLiveGamesSection } from "./rshogi-csa-live-games-section";
import { formatRshogiEventLabel } from "./rshogi-csa-time-control";
import {
    RSHOGI_VENUE_FILTERS,
    type RshogiVenueFilterKind,
    rshogiVenueLabel,
} from "./rshogi-csa-venue";

const PAGE_LIMIT = 50;
/** 検索の欄に並ぶボタン（詳細条件・検索・クリア）。同じ並びなので、形と地の色をそろえる。 */
const SEARCH_BUTTON_CLASS =
    "inline-flex h-9 items-center rounded-md border border-input bg-background px-3 text-sm text-wafuu-sumi transition-colors hover:bg-muted/50 disabled:cursor-not-allowed disabled:opacity-50";
const SEARCH_PAGE_SIZE = 20;
const MAX_TEXT_LENGTH = 200;

const RESULT_OPTIONS: { value: RshogiGameResultKind; label: SimpleMessageId }[] = [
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

const normalizeDate = (value: unknown): string | undefined => {
    if (typeof value !== "string" || !DATE_PATTERN.test(value)) return undefined;
    return Number.isNaN(new Date(`${value}T00:00:00`).getTime()) ? undefined : value;
};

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
    if (from) search.from = from;
    const to = normalizeDate(raw.to);
    if (to) search.to = to;
    const page =
        typeof raw.page === "string" && /^\d+$/.test(raw.page) ? Number(raw.page) : raw.page;
    if (
        Object.keys(search).length > 0 &&
        typeof page === "number" &&
        Number.isSafeInteger(page) &&
        page > 1
    )
        search.page = page;
    return search;
}

interface SearchFormValues {
    name: string;
    result: "" | RshogiGameResultKind;
    from: string;
    to: string;
    venue: "" | RshogiVenueFilterKind;
    event: string;
}

const toFormValues = (search: RshogiGameBrowserSearch): SearchFormValues => ({
    name: search.name ?? "",
    result: search.result ?? "",
    from: search.from ?? "",
    to: search.to ?? "",
    venue: search.venue ?? "",
    event: search.event ?? "",
});

/** `key` は操作の行き先の正規化した条件。今の条件と違えば、その操作の結果は届かない。 */
type StatusOperation = { id: number; kind: "search" | "recent"; key: string };

/** 取得を始める時点で、どの操作に対する取得かを控える。 */
const statusOperationFor = (
    ref: { current: StatusOperation | null },
    kind: StatusOperation["kind"],
): number | null => (ref.current?.kind === kind ? ref.current.id : null);

/** 控えた操作がまだ最新なら、その結果を読み上げる文にする。 */
const settleStatusOperation = (
    ref: { current: StatusOperation | null },
    id: number | null,
    text: string,
    setStatus: (text: string) => void,
    setResultsMinHeight: (height: number | undefined) => void,
): void => {
    if (id === null || ref.current?.id !== id) return;
    ref.current = null;
    setStatus(text);
    setResultsMinHeight(undefined);
};

const hasSearchCondition = (search: RshogiGameBrowserSearch): boolean =>
    Object.keys(search).some((key) => key !== "page");

const dateStartMs = (value: string | undefined): number | undefined => {
    if (!value) return undefined;
    const date = new Date(`${value}T00:00:00`);
    return Number.isNaN(date.getTime()) ? undefined : date.getTime();
};

const dateEndMs = (value: string | undefined): number | undefined => {
    if (!value) return undefined;
    const [year, month, day] = value.split("-").map(Number);
    const nextDay = new Date(year, month - 1, day + 1);
    return Number.isNaN(nextDay.getTime()) ? undefined : nextDay.getTime() - 1;
};

const toSearchOptions = (search: RshogiGameBrowserSearch): FetchRshogiGameSearchOptions => ({
    name: search.name,
    result: search.result,
    // 対局場所は検索 API の `source` (複数はカンマ区切り) に直して送る。
    source: RSHOGI_VENUE_FILTERS.find((filter) => filter.kind === search.venue)?.sources,
    event: search.event,
    from: dateStartMs(search.from),
    to: dateEndMs(search.to),
});

/**
 * 同じイベント名が複数の `source` にまたがる場合は件数を足して 1 つの選択肢にする。
 * メタデータがあるイベントは正式名称をラベルにする（値はタグのまま）。
 */
const toEventOptions = (
    events: RshogiGameEventSummary[],
    displayedGames: RshogiGameSummary[],
    selected: string,
): { event: string; label: string }[] => {
    const counts = new Map<string, number | undefined>();
    for (const entry of events) {
        counts.set(entry.event, (counts.get(entry.event) ?? 0) + entry.games);
    }
    for (const { event } of displayedGames) {
        if (event && !counts.has(event)) counts.set(event, undefined);
    }
    const named = [...counts.entries()].map(([event, games]) => ({
        event,
        games,
        name: findRshogiEventMeta(events, event)?.title ?? formatRshogiEventLabel(event),
    }));
    // 件数順だと「第2回、第4回、第3回」のように回が飛ぶので、名前の順 (数字は数として) に並べる。
    // 件数は比べない (局数が増えても順が動かない)。同じ名前ならタグで順を決める。
    named.sort(
        (a, b) =>
            a.name.localeCompare(b.name, "ja", { numeric: true }) ||
            (a.event < b.event ? -1 : a.event > b.event ? 1 : 0),
    );
    const options = named.map(({ event, games, name }) => ({
        event,
        label:
            games === undefined
                ? name
                : t("viewer.search.playerOptionLabel", { name, count: games }),
    }));
    // イベント一覧に無い値 (一覧の取得失敗時や、リンクで直接指定された場合) も選択肢に出す。
    if (selected && !counts.has(selected))
        options.unshift({ event: selected, label: formatRshogiEventLabel(selected) });
    return options;
};

const describeError = (error: unknown, fallback: string): string =>
    error instanceof Error ? error.message : `${fallback}: ${String(error)}`;

export interface RshogiGameBrowserChangeOptions {
    replace?: boolean;
    /** 条件を外す操作。結果欄へフォーカスを移しているので、呼び出し側はページ先頭へスクロールしない。 */
    keepScroll?: boolean;
}

interface RshogiCsaGameBrowserProps {
    returnFocus?: RshogiGameRowFocus & { live: boolean };
    initialRecentGames?: RshogiGameListPage;
    onExpandRecentGames?: (page: RshogiGameListPage) => void;
    /** rshogi 配信 API のベース URL。空のときはモック fixture を使う。 */
    apiBaseUrl?: string;
    /** 現在の絞り込み条件。 */
    search: RshogiGameBrowserSearch;
    /** 絞り込み条件の変更要求。呼び出し側が `search` に反映する。 */
    onSearchChange: (
        search: RshogiGameBrowserSearch,
        options?: RshogiGameBrowserChangeOptions,
    ) => void;
    /** 終局済みの対局を選んだとき。 */
    onSelectGame: (gameId: string) => void;
    /** 終局済みの対局の URL。渡すと一覧のカードをリンクにする。 */
    getGameHref?: (gameId: string) => string;
    /** 進行中の対局を選んだとき。省くと、進行中の対局の欄を出さない（終局済みの棋譜だけを選ぶ画面）。 */
    onSelectLiveGame?: (gameId: string) => void;
}

/** 「詳細条件」に入る欄 (イベント・結果・終了日) のうち、値が入っている数。 */
function countDetailConditions(search: RshogiGameBrowserSearch): number {
    return [search.event, search.result, search.from, search.to].filter(
        (value) => value !== undefined && value !== "",
    ).length;
}

type ConditionKey = Exclude<keyof RshogiGameBrowserSearch, "page">;

function describeConditions(
    conditions: RshogiGameBrowserSearch,
    events: RshogiGameEventSummary[],
): { key: ConditionKey; label: string }[] {
    const items: { key: ConditionKey; label: string }[] = [];
    if (conditions.venue) {
        const venue = RSHOGI_VENUE_FILTERS.find((filter) => filter.kind === conditions.venue);
        items.push({
            key: "venue",
            label: t("viewer.search.venueFilterLabel", {
                venue: venue ? rshogiVenueLabel(venue.kind) : conditions.venue,
            }),
        });
    }
    if (conditions.name)
        items.push({
            key: "name",
            label: t("viewer.search.playerFilterLabel", { name: conditions.name }),
        });
    if (conditions.event) {
        const label = findRshogiEventMeta(events, conditions.event)?.title ?? conditions.event;
        items.push({ key: "event", label: t("viewer.search.eventFilterLabel", { event: label }) });
    }
    if (conditions.result) {
        const result = RESULT_OPTIONS.find((option) => option.value === conditions.result);
        items.push({
            key: "result",
            label: t("viewer.search.resultFilterLabel", {
                result: result ? t(result.label) : conditions.result,
            }),
        });
    }
    if (conditions.from)
        items.push({
            key: "from",
            label: t("viewer.search.fromFilterLabel", { date: conditions.from }),
        });
    if (conditions.to)
        items.push({ key: "to", label: t("viewer.search.toFilterLabel", { date: conditions.to }) });
    return items;
}

function AppliedConditions({
    conditions,
    onRemove,
    onClear,
}: {
    conditions: { key: ConditionKey; label: string }[];
    onRemove: (key: ConditionKey) => void;
    onClear: () => void;
}): ReactElement {
    return (
        <div className="flex flex-col gap-2">
            <p className="text-xs">{t("viewer.search.clearFiltersHint")}</p>
            <ul
                aria-label={t("viewer.search.activeFiltersLabel")}
                className="flex flex-wrap items-center gap-2"
            >
                {conditions.map((condition) => (
                    <li key={condition.key} className="min-w-0 max-w-full">
                        <button
                            type="button"
                            onClick={() => onRemove(condition.key)}
                            aria-label={t("viewer.search.removeFilterButton", {
                                filter: condition.label,
                            })}
                            className="flex min-h-8 max-w-full items-center gap-1 rounded-full border border-border bg-background px-3 text-left text-xs text-wafuu-sumi hover:border-wafuu-shu hover:text-wafuu-shu"
                        >
                            {/* 長い値は 1 行のまま省略する (全文は読み上げ名にある)。 */}
                            <span className="min-w-0 truncate">{condition.label}</span>
                            <span aria-hidden="true" className="flex-none">
                                ×
                            </span>
                        </button>
                    </li>
                ))}
                {conditions.length > 1 && (
                    <li>
                        <button
                            type="button"
                            onClick={onClear}
                            className="min-h-8 rounded-md px-2 text-xs text-wafuu-sumi underline underline-offset-2"
                        >
                            {t("viewer.search.clearButton")}
                        </button>
                    </li>
                )}
            </ul>
        </div>
    );
}

export function RshogiCsaGameBrowser({
    returnFocus,
    apiBaseUrl,
    initialRecentGames,
    onExpandRecentGames,
    search,
    onSearchChange,
    onSelectGame,
    getGameHref,
    onSelectLiveGame,
}: RshogiCsaGameBrowserProps): ReactElement {
    const [games, setGames] = useState<RshogiGameSummary[]>(initialRecentGames?.games ?? []);
    const [nextCursor, setNextCursor] = useState(initialRecentGames?.nextCursor);
    const [isLoading, setIsLoading] = useState(!initialRecentGames);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);
    const [searchForm, setSearchForm] = useState<SearchFormValues>(() => toFormValues(search));
    const [searchPage, setSearchPage] = useState<RshogiGameSearchPage | null>(null);
    const [isSearchLoading, setIsSearchLoading] = useState(false);
    const [events, setEvents] = useState<RshogiGameEventSummary[]>([]);
    /** イベント・結果・終了日の欄を開いているか。条件が入っている間は開いて始める。 */
    const [isDetailOpen, setIsDetailOpen] = useState<boolean>(
        () => countDetailConditions(search) > 0,
    );
    /** 終了日の範囲が逆のまま検索を押したか。押すまでは、入力の途中でメッセージを出さない。 */
    const [showDateRangeError, setShowDateRangeError] = useState(false);
    const resultsRef = useRef<HTMLFieldSetElement>(null);
    /** チップで外した条件。外した欄だけを空にし、他の欄の未送信の入力と詳細条件の開閉は残す。 */
    const removedConditionRef = useRef<keyof SearchFormValues | null>(null);
    // 読み上げは利用者が条件を変えた操作 (チップ・クリア・検索) だけ。操作ごとに番号を振り、
    // その操作に対する取得が成功したときだけ件数を出し、失敗したら空にする。ページ送りは読み上げない。
    const [status, setStatus] = useState("");
    const statusOperationRef = useRef<StatusOperation | null>(null);
    // チップ・クリアで再検索するあいだ結果欄が「読み込み中」の 1 行に縮むと、下の並びが上下する。
    // その操作の結果が出るまで、押した時点の高さを保つ。
    const [resultsMinHeight, setResultsMinHeight] = useState<number | undefined>(undefined);
    const statusOperationCountRef = useRef(0);
    const [lastSearchFailed, setLastSearchFailed] = useState(false);
    // ボタン操作に対応する取得結果だけでフォーカスする。
    const pendingPageFocusRef = useRef<{ key: string; result: RshogiGameSearchPage | null } | null>(
        null,
    );
    // 取得済みの結果に合わせて URL を直すときは再取得しない。
    const skipSearchKeyRef = useRef<string | null>(null);
    // ページ取得に失敗した際、表示中の結果と同じ条件にだけ戻す。
    const displayedConditionsRef = useRef<string | null>(null);
    // 接続先が変わった場合は前の接続先の結果を破棄する。
    const searchBaseUrlRef = useRef(apiBaseUrl);
    const searchControllerRef = useRef<AbortController | null>(null);
    const loadMoreControllerRef = useRef<AbortController | null>(null);
    /** 新着順の一覧をどの接続先について取得済みか。 */
    const recentListRef = useRef<{ baseUrl: string | undefined; done: boolean; count: number }>({
        baseUrl: apiBaseUrl,
        done: !!initialRecentGames,
        count: initialRecentGames?.games.length ?? 0,
    });

    // 条件の中身が同じなら、呼び出し側がオブジェクトを作り直しても検索し直さない。
    const appliedSearch = normalizeRshogiGameBrowserSearch({ ...search });
    const searchKey = JSON.stringify(appliedSearch);
    const { page: _page, ...appliedConditions } = appliedSearch;
    const conditionsKey = JSON.stringify(appliedConditions);
    const isSearchMode = hasSearchCondition(appliedSearch);

    /** 行き先が今の条件と同じなら取得は走らないので、`rerun` (同じ条件で取り直す) 以外は始めない。 */
    const holdResultsHeight = (): void => {
        const results = resultsRef.current;
        if (!results) return;
        results.focus({ preventScroll: true });
        setResultsMinHeight(results.getBoundingClientRect().height);
    };

    const startStatusOperation = (destination: RshogiGameBrowserSearch, rerun = false): void => {
        // 呼び出し側は正規化した条件を渡し直すので、キーも種別も正規化した値から決める。
        const normalized = normalizeRshogiGameBrowserSearch({ ...destination });
        const key = JSON.stringify(normalized);
        if (key === searchKey && !rerun) return;
        const kind = hasSearchCondition(normalized) ? "search" : "recent";
        statusOperationCountRef.current += 1;
        statusOperationRef.current = { id: statusOperationCountRef.current, kind, key };
        setStatus(
            kind === "search"
                ? t("viewer.search.searchingMessage")
                : t("viewer.search.loadingLatestMessage"),
        );
    };

    // 履歴の移動などで操作の行き先と違う条件になったら、その操作の読み上げをやめる。
    // 取得の effect より先に置き、中断した操作の番号を後の取得が拾わないようにする。
    useEffect(() => {
        const operation = statusOperationRef.current;
        if (!operation || operation.key === searchKey) return;
        statusOperationRef.current = null;
        setStatus("");
        setResultsMinHeight(undefined);
    }, [searchKey]);

    // 要求した行き先の取得結果かどうかは参照の一致で見る。runSearch は setSearchPage に渡す値と
    // 同じオブジェクトを pendingPageFocusRef に入れる。
    useEffect(() => {
        if (
            !searchPage ||
            searchKey !== pendingPageFocusRef.current?.key ||
            searchPage !== pendingPageFocusRef.current.result ||
            searchPage.page !== (appliedSearch.page ?? 1)
        )
            return;
        pendingPageFocusRef.current = null;
        resultsRef.current?.focus({ preventScroll: true });
        resultsRef.current?.scrollIntoView({
            behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
                ? "instant"
                : "smooth",
            block: "start",
        });
    }, [searchPage, searchKey, appliedSearch.page]);

    // 新着順の一覧。検索モードのあいだは使わないので取得しない (検索結果の画面に、裏で
    // 走った新着一覧の取得失敗が出ることも無くなる)。検索をやめたときに未取得なら取得する。
    useEffect(() => {
        if (isSearchMode) return;
        const abortLoadMore = (): void => {
            loadMoreControllerRef.current?.abort();
            loadMoreControllerRef.current = null;
        };
        const loaded = recentListRef.current;
        const operation = statusOperationFor(statusOperationRef, "recent");
        if (loaded.done && loaded.baseUrl === apiBaseUrl) {
            setIsLoading(false);
            settleStatusOperation(
                statusOperationRef,
                operation,
                t("viewer.search.latestCountMessage", { count: loaded.count }),
                setStatus,
                setResultsMinHeight,
            );
            return abortLoadMore;
        }
        const controller = new AbortController();
        setIsLoading(true);
        void (async () => {
            try {
                const page = await fetchRshogiGameList({
                    baseUrl: apiBaseUrl,
                    limit: PAGE_LIMIT,
                    signal: controller.signal,
                });
                if (controller.signal.aborted) return;
                recentListRef.current = {
                    baseUrl: apiBaseUrl,
                    done: true,
                    count: page.games.length,
                };
                setGames(page.games);
                setNextCursor(page.nextCursor);
                settleStatusOperation(
                    statusOperationRef,
                    operation,
                    t("viewer.search.latestCountMessage", { count: page.games.length }),
                    setStatus,
                    setResultsMinHeight,
                );
            } catch (error) {
                if (controller.signal.aborted) return;
                settleStatusOperation(
                    statusOperationRef,
                    operation,
                    "",
                    setStatus,
                    setResultsMinHeight,
                );
                setErrorMessage(describeError(error, t("viewer.search.listError")));
            } finally {
                if (!controller.signal.aborted) setIsLoading(false);
            }
        })();
        return () => {
            // 検索モードに入った・接続先が変わった・画面を離れたときは、進行中の取得
            // (追加読み込みを含む) を捨てて、後から届いた結果やエラーで状態を上書きしない。
            controller.abort();
            abortLoadMore();
        };
    }, [apiBaseUrl, isSearchMode]);

    // イベントの選択肢。取得に失敗しても一覧と検索はそのまま使える。
    useEffect(() => {
        const controller = new AbortController();
        void (async () => {
            try {
                const list = await fetchRshogiGameEvents({
                    baseUrl: apiBaseUrl,
                    signal: controller.signal,
                });
                if (!controller.signal.aborted) setEvents(list);
            } catch {
                if (!controller.signal.aborted) setEvents([]);
            }
        })();
        return () => {
            controller.abort();
        };
    }, [apiBaseUrl]);

    const runSearch = async (conditions: RshogiGameBrowserSearch, page: number): Promise<void> => {
        searchControllerRef.current?.abort();
        const controller = new AbortController();
        searchControllerRef.current = controller;
        const operation = statusOperationFor(statusOperationRef, "search");
        setIsSearchLoading(true);
        setErrorMessage(null);
        setLastSearchFailed(false);
        // 範囲外のページを補正して取得し直すあいだは、読み込み中のままにする。
        let isRedirecting = false;
        try {
            const result = await fetchRshogiGameSearch({
                ...toSearchOptions(conditions),
                baseUrl: apiBaseUrl,
                page,
                pageSize: SEARCH_PAGE_SIZE,
                signal: controller.signal,
            });
            if (controller.signal.aborted) return;
            const lastPage = Math.max(1, Math.ceil(result.totalCount / result.pageSize));
            const resolvedPage = result.totalCount > 0 && page > lastPage ? lastPage : result.page;
            const destination = {
                ...appliedConditions,
                ...(resolvedPage > 1 ? { page: resolvedPage } : {}),
            };
            const destinationKey = JSON.stringify(destination);
            if (result.totalCount > 0 && page > lastPage && result.page !== lastPage) {
                if (pendingPageFocusRef.current?.key === searchKey)
                    pendingPageFocusRef.current.key = destinationKey;
                isRedirecting = true;
                onSearchChange(destination, { replace: true });
                return;
            }
            displayedConditionsRef.current = conditionsKey;
            if (pendingPageFocusRef.current?.key === searchKey) {
                pendingPageFocusRef.current = { key: destinationKey, result };
            }
            setSearchPage(result);
            settleStatusOperation(
                statusOperationRef,
                operation,
                t("viewer.search.resultCountMessage", { count: result.totalCount }),
                setStatus,
                setResultsMinHeight,
            );
            if (result.page !== page) {
                skipSearchKeyRef.current = destinationKey;
                onSearchChange(destination, { replace: true });
            }
        } catch (error) {
            if (controller.signal.aborted) return;
            pendingPageFocusRef.current = null;
            settleStatusOperation(
                statusOperationRef,
                operation,
                "",
                setStatus,
                setResultsMinHeight,
            );
            setErrorMessage(describeError(error, t("viewer.search.searchError")));
            setLastSearchFailed(true);
            if (
                searchPage &&
                displayedConditionsRef.current === conditionsKey &&
                searchPage.page !== page
            ) {
                const previous = {
                    ...appliedConditions,
                    ...(searchPage.page > 1 ? { page: searchPage.page } : {}),
                };
                skipSearchKeyRef.current = JSON.stringify(previous);
                onSearchChange(previous, { replace: true });
            }
        } finally {
            if (!controller.signal.aborted && !isRedirecting) setIsSearchLoading(false);
        }
    };

    useEffect(() => {
        const conditions = JSON.parse(conditionsKey) as RshogiGameBrowserSearch;
        displayedConditionsRef.current = null;
        setSearchPage(null);
        const removed = removedConditionRef.current;
        removedConditionRef.current = null;
        if (removed) {
            // 開閉も利用者が選んだままにする (開くと結果が下へ動く)。
            setSearchForm((form) => ({ ...form, [removed]: "" }));
            return;
        }
        setSearchForm(toFormValues(conditions));
        // リンクやイベントタグから詳細条件が入ったとき、絞り込み内容を見えるようにする。
        if (countDetailConditions(conditions) > 0) setIsDetailOpen(true);
    }, [conditionsKey]);

    const runSearchFromUrl = useEffectEvent(runSearch);
    useEffect(() => {
        const cancelSearch = () => {
            searchControllerRef.current?.abort();
            searchControllerRef.current = null;
        };
        const conditions = normalizeRshogiGameBrowserSearch(
            JSON.parse(searchKey) as Record<string, unknown>,
        );
        if (searchBaseUrlRef.current !== apiBaseUrl) {
            searchBaseUrlRef.current = apiBaseUrl;
            displayedConditionsRef.current = null;
            setSearchPage(null);
        }
        if (pendingPageFocusRef.current?.key !== searchKey) pendingPageFocusRef.current = null;
        if (skipSearchKeyRef.current === searchKey) {
            skipSearchKeyRef.current = null;
            setIsSearchLoading(false);
            return cancelSearch;
        }
        skipSearchKeyRef.current = null;
        if (hasSearchCondition(conditions)) {
            void runSearchFromUrl(conditions, conditions.page ?? 1);
        } else {
            setIsSearchLoading(false);
            // 検索をやめたら、検索のエラーを新着順の一覧に持ち越さない。
            setErrorMessage(null);
        }
        return cancelSearch;
    }, [searchKey, apiBaseUrl]);

    const handleLoadMore = async (): Promise<void> => {
        if (!nextCursor || isLoading || isSearchMode) return;
        // 追加読み込みは読み上げない。前の件数の文は古くなるので消しておく (空にしても読み上げられない)。
        if (!statusOperationRef.current) setStatus("");
        const controller = new AbortController();
        loadMoreControllerRef.current = controller;
        setIsLoading(true);
        setErrorMessage(null);
        try {
            const page = await fetchRshogiGameList({
                baseUrl: apiBaseUrl,
                cursor: nextCursor,
                limit: PAGE_LIMIT,
                signal: controller.signal,
            });
            if (controller.signal.aborted) return;
            const expanded = [...games, ...page.games];
            recentListRef.current = { ...recentListRef.current, count: expanded.length };
            setGames(expanded);
            setNextCursor(page.nextCursor);
            onExpandRecentGames?.({ games: expanded, nextCursor: page.nextCursor });
        } catch (error) {
            if (controller.signal.aborted) return;
            setErrorMessage(describeError(error, t("viewer.search.listError")));
        } finally {
            if (!controller.signal.aborted) setIsLoading(false);
            if (loadMoreControllerRef.current === controller) loadMoreControllerRef.current = null;
        }
    };

    const formSearch = normalizeRshogiGameBrowserSearch({ ...searchForm });
    const formHasCondition = hasSearchCondition(formSearch);
    const searchHintId = useId();
    const needsSearchCondition = !formHasCondition && !isSearchLoading;

    // 終了日の範囲が逆（開始 > 終了）。日付は YYYY-MM-DD なので文字列のまま比べられる。
    const isDateRangeReversed =
        searchForm.from !== "" && searchForm.to !== "" && searchForm.from > searchForm.to;

    const handleSearch = (event: FormEvent<HTMLFormElement>): void => {
        event.preventDefault();
        if (isDateRangeReversed) {
            // 詳細条件を畳んだままだと、どの欄が悪いのか分からない。開いて欄のそばに理由を出す。
            setIsDetailOpen(true);
            setShowDateRangeError(true);
            return;
        }
        if (!formHasCondition) return;
        if (JSON.stringify(formSearch) === searchKey) {
            // 条件が同じままの再検索 (エラー後のやり直しなど)。
            startStatusOperation(formSearch, true);
            void runSearch(formSearch, 1);
            return;
        }
        startStatusOperation(formSearch);
        onSearchChange(formSearch);
    };

    // 範囲を直したら、検索を押し直さなくてもメッセージは消える。
    const dateRangeErrorVisible = showDateRangeError && isDateRangeReversed;

    const handleClear = (options?: RshogiGameBrowserChangeOptions): void => {
        setSearchForm(toFormValues({}));
        setShowDateRangeError(false);
        setErrorMessage(null);
        if (isSearchMode) {
            startStatusOperation({});
            onSearchChange({}, options);
        }
    };

    const handleSelectEvent = (event: string): void => {
        // タグは「そのイベントの一覧へ飛ぶ」操作。入力中・適用中の他の条件 (対局場所・名前・
        // 結果・日付) は引き継がず、イベントだけの絞り込みにする。条件を重ねたいときは
        // フォームでイベントを選んで検索する。
        startStatusOperation({ event });
        onSearchChange({ event });
    };

    const handleSearchPage = (page: number): void => {
        if (!isSearchMode || isSearchLoading) return;
        const destination = { ...appliedConditions, ...(page > 1 ? { page } : {}) };
        pendingPageFocusRef.current = { key: JSON.stringify(destination), result: null };
        onSearchChange(destination);
    };

    // ページ送りの失敗では前のページを残す。0 件の表示は、今の条件の直近の検索が成功したときだけ。
    const showSearchResult =
        searchPage !== null && !(lastSearchFailed && searchPage.totalCount === 0);
    const displayedGames = isSearchMode ? (searchPage?.games ?? []) : games;
    const rangeStart =
        searchPage && searchPage.totalCount > 0
            ? (searchPage.page - 1) * searchPage.pageSize + 1
            : 0;
    const rangeEnd = searchPage
        ? Math.min(searchPage.page * searchPage.pageSize, searchPage.totalCount)
        : 0;
    const eventOptions = toEventOptions(events, displayedGames, searchForm.event);
    const detailCount = countDetailConditions(formSearch);
    // イベントで絞り込んでいるときに一覧の上へ出す、そのイベントの正式名称とリンク。
    const appliedEventMeta = findRshogiEventMeta(events, appliedSearch.event);

    return (
        <div className="flex flex-col gap-4">
            {onSelectLiveGame && (
                <RshogiCsaLiveGamesSection
                    returnFocus={returnFocus?.live ? returnFocus : undefined}
                    apiBaseUrl={apiBaseUrl}
                    onSelectGame={onSelectLiveGame}
                />
            )}

            <section
                aria-labelledby="rshogi-finished-games-heading"
                className="flex flex-col gap-3"
            >
                <h2 id="rshogi-finished-games-heading" className={SECTION_TITLE_CLASS}>
                    {t("viewer.search.heading")}
                </h2>

                {/*
                    ブラウザの標準の入力検証は使わない (noValidate)。詳細条件を畳んでいると、
                    非表示の欄の検証に失敗しても何も表示されず、検索できない理由が分からない。
                    検証は handleSearch で行う。
                */}
                <form
                    onSubmit={handleSearch}
                    noValidate
                    className="flex flex-col gap-2"
                    aria-label={t("viewer.search.formLabel")}
                >
                    <div className="flex flex-wrap items-center gap-2">
                        <NativeSelect
                            aria-label={t("viewer.search.venueSelectLabel")}
                            value={searchForm.venue}
                            onChange={(event) =>
                                setSearchForm({
                                    ...searchForm,
                                    venue: event.target.value as SearchFormValues["venue"],
                                })
                            }
                            className="h-9 w-full text-sm sm:w-auto"
                            wrapperClassName="basis-full sm:basis-auto"
                        >
                            {/* 選んだ後も何の欄か分かるよう、どの選択肢にも「対局場所:」を付ける。 */}
                            <option value="">{t("viewer.search.allVenuesOptionLabel")}</option>
                            {RSHOGI_VENUE_FILTERS.map((filter) => (
                                <option key={filter.kind} value={filter.kind}>
                                    {t("viewer.search.venueFilterLabel", {
                                        venue: rshogiVenueLabel(filter.kind),
                                    })}
                                </option>
                            ))}
                        </NativeSelect>
                        <Input
                            aria-label={t("viewer.search.playerInputLabel")}
                            value={searchForm.name}
                            maxLength={MAX_TEXT_LENGTH}
                            onChange={(event) =>
                                setSearchForm({ ...searchForm, name: event.target.value })
                            }
                            placeholder={t("viewer.search.playerInputPlaceholder")}
                            className="h-9 basis-full text-sm sm:min-w-32 sm:flex-1 sm:max-w-64"
                        />
                        <button
                            data-usage-action="viewer.search_detail"
                            type="button"
                            onClick={() => setIsDetailOpen(!isDetailOpen)}
                            aria-expanded={isDetailOpen}
                            aria-controls="rshogi-search-detail"
                            className={SEARCH_BUTTON_CLASS}
                        >
                            {t("viewer.search.detailsButton")}
                            {detailCount > 0 ? `（${detailCount}）` : ""}
                            <span aria-hidden="true">{isDetailOpen ? " ▴" : " ▾"}</span>
                        </button>
                        <button
                            data-usage-action="viewer.search"
                            type="submit"
                            disabled={!formHasCondition || isSearchLoading}
                            aria-describedby={needsSearchCondition ? searchHintId : undefined}
                            className={SEARCH_BUTTON_CLASS}
                        >
                            {isSearchLoading
                                ? t("viewer.search.searchingButton")
                                : t("viewer.search.submitButton")}
                        </button>
                        {(formHasCondition || isSearchMode) && (
                            <button
                                type="button"
                                onClick={() => handleClear()}
                                className={SEARCH_BUTTON_CLASS}
                            >
                                {t("viewer.search.clearButton")}
                            </button>
                        )}
                        <p
                            id={searchHintId}
                            className={`basis-full text-xs text-wafuu-sumi-light ${needsSearchCondition ? "" : "invisible"}`}
                        >
                            {t("viewer.search.noFiltersHint")}
                        </p>
                    </div>
                    <div
                        id="rshogi-search-detail"
                        hidden={!isDetailOpen}
                        className={
                            isDetailOpen
                                ? "grid gap-2 rounded-md bg-wafuu-washi-warm p-3 sm:grid-cols-2 lg:grid-cols-4"
                                : undefined
                        }
                    >
                        <label
                            htmlFor="rshogi-search-event"
                            className="flex flex-col gap-1 text-xs text-wafuu-sumi"
                        >
                            {t("viewer.search.eventSelectLabel")}
                            <NativeSelect
                                id="rshogi-search-event"
                                value={searchForm.event}
                                onChange={(event) =>
                                    setSearchForm({ ...searchForm, event: event.target.value })
                                }
                                className="h-9 text-sm"
                            >
                                <option value="">{t("viewer.search.allEventsOptionLabel")}</option>
                                {eventOptions.map((option) => (
                                    <option key={option.event} value={option.event}>
                                        {option.label}
                                    </option>
                                ))}
                            </NativeSelect>
                        </label>
                        <label
                            htmlFor="rshogi-search-result"
                            className="flex flex-col gap-1 text-xs text-wafuu-sumi"
                        >
                            {t("viewer.search.resultSelectLabel")}
                            <NativeSelect
                                id="rshogi-search-result"
                                value={searchForm.result}
                                onChange={(event) =>
                                    setSearchForm({
                                        ...searchForm,
                                        result: event.target.value as SearchFormValues["result"],
                                    })
                                }
                                className="h-9 text-sm"
                            >
                                <option value="">{t("viewer.search.allResultsOptionLabel")}</option>
                                {RESULT_OPTIONS.map((option) => (
                                    <option key={option.value} value={option.value}>
                                        {t(option.label)}
                                    </option>
                                ))}
                            </NativeSelect>
                        </label>
                        <label
                            htmlFor="rshogi-search-from"
                            className="flex flex-col gap-1 text-xs text-wafuu-sumi"
                        >
                            {t("viewer.search.fromDateLabel")}
                            <Input
                                id="rshogi-search-from"
                                type="date"
                                value={searchForm.from}
                                onChange={(event) =>
                                    setSearchForm({ ...searchForm, from: event.target.value })
                                }
                                className="h-9 text-sm"
                            />
                        </label>
                        <label
                            htmlFor="rshogi-search-to"
                            className="flex flex-col gap-1 text-xs text-wafuu-sumi"
                        >
                            {t("viewer.search.toDateLabel")}
                            <Input
                                id="rshogi-search-to"
                                type="date"
                                value={searchForm.to}
                                min={searchForm.from || undefined}
                                aria-invalid={dateRangeErrorVisible || undefined}
                                aria-describedby={
                                    dateRangeErrorVisible ? "rshogi-search-date-error" : undefined
                                }
                                onChange={(event) =>
                                    setSearchForm({ ...searchForm, to: event.target.value })
                                }
                                className="h-9 text-sm"
                            />
                        </label>
                        {dateRangeErrorVisible && (
                            <p
                                id="rshogi-search-date-error"
                                role="alert"
                                className="col-span-full text-xs text-destructive"
                            >
                                {t("viewer.search.invalidDateRangeError")}
                            </p>
                        )}
                    </div>
                </form>

                {errorMessage && (
                    <p role="alert" className="text-sm text-destructive">
                        {errorMessage}
                    </p>
                )}

                {appliedEventMeta && <RshogiEventMetaLine meta={appliedEventMeta} />}

                <fieldset
                    ref={resultsRef}
                    tabIndex={-1}
                    aria-label={
                        isSearchMode
                            ? t("viewer.search.resultsLabel")
                            : t("viewer.search.recordsLabel")
                    }
                    style={
                        resultsMinHeight === undefined ? undefined : { minHeight: resultsMinHeight }
                    }
                    className="min-w-0 rounded-lg outline-hidden focus-visible:ring-2 focus-visible:ring-wafuu-shu focus-visible:ring-offset-2"
                >
                    {/* 条件を外したあとの再検索の結果も伝わるよう、常に置いておく。 */}
                    <p role="status" className="sr-only">
                        {status}
                    </p>
                    {/* 検索に失敗したときは上のエラーだけを出し、0 件と取り違える表示をしない。 */}
                    {!(isSearchMode && !isSearchLoading && !showSearchResult) && (
                        <RshogiCsaGameList
                            returnFocus={returnFocus?.live ? undefined : returnFocus}
                            games={displayedGames}
                            onSelect={(gameId) => onSelectGame(gameId)}
                            getGameHref={getGameHref}
                            onSelectEvent={handleSelectEvent}
                            onLoadMore={isSearchMode ? undefined : () => void handleLoadMore()}
                            isLoading={isSearchMode ? isSearchLoading : isLoading}
                            hasMore={!isSearchMode && nextCursor !== undefined}
                            emptyMessage={
                                isSearchMode ? t("viewer.search.emptyMessage") : undefined
                            }
                            emptyActions={
                                isSearchMode && showSearchResult && searchPage?.totalCount === 0 ? (
                                    <AppliedConditions
                                        conditions={describeConditions(appliedConditions, events)}
                                        onRemove={(key) => {
                                            // 押したチップは再検索のあいだ消えるので、残る結果欄へフォーカスを移す。
                                            holdResultsHeight();
                                            removedConditionRef.current = key;
                                            const { [key]: _removed, ...rest } = appliedConditions;
                                            startStatusOperation(rest);
                                            onSearchChange(rest, { keepScroll: true });
                                        }}
                                        onClear={() => {
                                            holdResultsHeight();
                                            handleClear({ keepScroll: true });
                                        }}
                                    />
                                ) : undefined
                            }
                        />
                    )}
                </fieldset>

                {isSearchMode && searchPage && searchPage.totalCount > 0 && (
                    <nav
                        className="flex flex-wrap items-center justify-between gap-3"
                        aria-label={t("viewer.search.paginationLabel")}
                    >
                        <span className="text-sm text-wafuu-sumi-light" aria-live="polite">
                            {t("viewer.search.pageRangeLabel", {
                                total: searchPage.totalCount,
                                from: rangeStart,
                                to: rangeEnd,
                            })}
                        </span>
                        <div className="flex gap-2">
                            <button
                                type="button"
                                onClick={() => handleSearchPage(searchPage.page - 1)}
                                disabled={searchPage.page <= 1 || isSearchLoading}
                                className="rounded-md border border-border px-4 py-1.5 text-sm text-wafuu-sumi disabled:cursor-not-allowed disabled:opacity-50"
                            >
                                {t("viewer.search.previousPageButton")}
                            </button>
                            <button
                                type="button"
                                onClick={() => handleSearchPage(searchPage.page + 1)}
                                disabled={rangeEnd >= searchPage.totalCount || isSearchLoading}
                                className="rounded-md border border-border px-4 py-1.5 text-sm text-wafuu-sumi disabled:cursor-not-allowed disabled:opacity-50"
                            >
                                {t("viewer.search.nextPageButton")}
                            </button>
                        </div>
                    </nav>
                )}
            </section>
        </div>
    );
}
