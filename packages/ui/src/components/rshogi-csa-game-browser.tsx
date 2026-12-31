import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
/**
 * rshogi viewer の一覧画面本体 (終局済みの棋譜と進行中の対局の切り替え + 検索フォーム + 一覧)。
 *
 * 高さを決めた縦並びの中に置くと、一覧の欄の中だけを送り、条件の欄と足はいつも見える (`ListFrame`)。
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
    type ComponentPropsWithRef,
    type FormEvent,
    type KeyboardEvent,
    type ReactElement,
    useEffect,
    useEffectEvent,
    useId,
    useRef,
    useState,
} from "react";
import {
    type RshogiLiveGameListSnapshot,
    useRshogiLiveGameList,
} from "../hooks/useRshogiLiveGameList";
import { Button } from "./button";
import { ChoiceGroup } from "./choice-group";
import { Input } from "./input";
import { formatListDay } from "./list-date-time";
import { ListFooterText, ListMoreButton, ListNotice, ListPageButtons } from "./list-footer";
import { ListFrame } from "./list-frame";
import { showListTop, useListTopOnChange } from "./list-scroll";
import { NativeSelect } from "./native-select";
import {
    findRshogiEventMeta,
    RshogiEventLinks,
    RshogiEventLinksRow,
} from "./rshogi-csa-event-meta";
import { RshogiCsaGameList, type RshogiGameRowFocus } from "./rshogi-csa-game-list";
import {
    MAX_TEXT_LENGTH,
    normalizeRshogiGameBrowserSearch,
    RESULT_OPTIONS,
    type RshogiGameBrowserSearch,
} from "./rshogi-csa-game-search";
import { RshogiCsaLiveGamesSection, RshogiLiveGamesRefresh } from "./rshogi-csa-live-games-section";
import { formatRshogiEventLabel } from "./rshogi-csa-time-control";
import {
    RSHOGI_VENUE_FILTERS,
    type RshogiVenueFilterKind,
    rshogiVenueLabel,
} from "./rshogi-csa-venue";
import { Spinner } from "./spinner";

export {
    normalizeRshogiGameBrowserSearch,
    type RshogiGameBrowserSearch,
} from "./rshogi-csa-game-search";

const PAGE_LIMIT = 50;
const SEARCH_PAGE_SIZE = 20;
const DATE_ERROR_ID = "rshogi-search-date-error";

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

/** 検索の欄の入力。まだ検索していない値も含む。 */
export interface RshogiSearchDraft {
    /** どの条件で一覧を見ている間の入力か。違う条件の一覧では使わない。 */
    conditionsKey: string;
    values: SearchFormValues;
}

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
): void => {
    if (id === null || ref.current?.id !== id) return;
    ref.current = null;
    setStatus(text);
};

const hasSearchCondition = (search: RshogiGameBrowserSearch): boolean =>
    Object.keys(search).some((key) => key !== "page" && key !== "live");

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

/** 表示中の検索結果と、その条件 (ページを除く) のキー。 */
interface ShownSearch {
    page: RshogiGameSearchPage;
    conditionsKey: string;
}

/** 失敗した検索。`list` は出せる行が無い失敗、`page` は出ている一覧を残した失敗で、取りに行ったページを持つ。 */
type SearchFailure = { kind: "list" } | { kind: "page"; page: number };

export interface RshogiGameBrowserChangeOptions {
    replace?: boolean;
    /** 同じ画面の中の操作。呼び出し側はページ先頭へスクロールしない。 */
    keepScroll?: boolean;
    /** 押した操作ではなく、検索の応答に合わせた変更。棋譜を開き始めた後にも届く。 */
    isResponse?: boolean;
}

/** 一覧から棋譜や観戦へ移る前に読んであったもの。呼び出し側が持ち、一覧へ戻ったときに渡し直す。 */
export interface RshogiReadGameLists {
    /** 続きまで読んだ終局済みの棋譜。 */
    recent?: RshogiGameListPage;
    /** 進行中の対局。観戦している間に終局した行も残す。 */
    live?: RshogiLiveGameListSnapshot;
    /** 検索の欄の入力。 */
    draft?: RshogiSearchDraft;
}

interface RshogiCsaGameBrowserProps {
    returnFocus?: RshogiGameRowFocus & { live: boolean };
    initialRecentGames?: RshogiGameListPage;
    /** 新着順の一覧を最初に読んだとき。 */
    onLoadRecentGames?: (page: RshogiGameListPage) => void;
    /** 新着順の一覧の続きを読み足したとき。 */
    onExpandRecentGames?: (page: RshogiGameListPage) => void;
    initialLiveGames?: RshogiLiveGameListSnapshot;
    /** 進行中の対局の一覧を読んだ・読み足したとき。 */
    onLiveGamesChange?: (snapshot: RshogiLiveGameListSnapshot) => void;
    initialDraft?: RshogiSearchDraft;
    /** 検索の欄の入力が変わったとき。 */
    onDraftChange?: (draft: RshogiSearchDraft) => void;
    /** rshogi 配信 API のベース URL。空のときはモック fixture を使う。 */
    apiBaseUrl?: string;
    /** 現在の絞り込み条件。 */
    search: RshogiGameBrowserSearch;
    /** 絞り込み条件の変更要求。呼び出し側が `search` に反映する。 */
    onSearchChange: (
        search: RshogiGameBrowserSearch,
        options?: RshogiGameBrowserChangeOptions,
    ) => void;
    /** 終局済みの対局を選んだとき。`element` は押した行。 */
    onSelectGame: (gameId: string, element: HTMLElement) => void;
    /** 終局済みの対局の URL。渡すと一覧のカードをリンクにする。 */
    getGameHref?: (gameId: string) => string;
    /** 進行中の対局を選んだとき。省くと、進行中の対局への切り替えを出さない（終局済みの棋譜だけを選ぶ画面）。 */
    onSelectLiveGame?: (gameId: string, element: HTMLElement) => void;
}

/** 「詳細条件」に入る欄 (イベント・結果・終了日) のうち、値が入っている数。 */
function countDetailConditions(search: RshogiGameBrowserSearch): number {
    return [search.event, search.result, search.from, search.to].filter(
        (value) => value !== undefined && value !== "",
    ).length;
}

type ConditionKey = Exclude<keyof RshogiGameBrowserSearch, "page" | "live">;

interface AppliedCondition {
    key: ConditionKey;
    label: string;
    /** 狭い幅で出す短い文。省けば `label` をそのまま出す。 */
    shortLabel?: string;
}

function describeConditions(
    conditions: RshogiGameBrowserSearch,
    events: RshogiGameEventSummary[],
): AppliedCondition[] {
    const items: AppliedCondition[] = [];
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
        items.push({
            key: "event",
            label: t("viewer.search.eventFilterLabel", { event: label }),
            shortLabel: label,
        });
    }
    if (conditions.result) {
        const option = RESULT_OPTIONS.find(({ value }) => value === conditions.result);
        const result = option ? t(option.label) : conditions.result;
        items.push({
            key: "result",
            label: t("viewer.search.resultFilterLabel", { result }),
            shortLabel: result,
        });
    }
    if (conditions.from) {
        const date = formatListDay(conditions.from);
        items.push({
            key: "from",
            label: t("viewer.search.fromFilterLabel", { date }),
            shortLabel: t("viewer.search.fromFilterShortLabel", { date }),
        });
    }
    if (conditions.to) {
        const date = formatListDay(conditions.to);
        items.push({
            key: "to",
            label: t("viewer.search.toFilterLabel", { date }),
            shortLabel: t("viewer.search.toFilterShortLabel", { date }),
        });
    }
    return items;
}

/** 条件の欄に並ぶボタン（検索・詳細条件・クリア）。同じ並びなので、高さと地の色をそろえる。 */
function SearchButton({ className, ...props }: ComponentPropsWithRef<typeof Button>): ReactElement {
    return (
        <Button
            type="button"
            variant="outline"
            size="sm"
            className={cn(
                "relative shrink-0 gap-1 font-normal text-wafuu-sumi max-md:h-10",
                className,
            )}
            {...props}
        />
    );
}

/**
 * 適用中の条件の印。1 行に並べ、入りきらないときはイベント、対局者名の順に、読める幅まで縮める。
 *
 * 幅 1024px 未満では、すぐ上の欄に出ている対局場所と対局者名の印を省き、幅 768px 未満では残りも短い文にする。
 */
function AppliedConditions({
    conditions,
    onRemove,
}: {
    conditions: AppliedCondition[];
    onRemove: (key: ConditionKey) => void;
}): ReactElement {
    return (
        <ul
            aria-label={t("viewer.search.activeFiltersLabel")}
            className="flex min-w-0 gap-1 md:gap-2"
        >
            {conditions.map((condition) => (
                <li
                    key={condition.key}
                    className={cn(
                        "flex max-w-64 shrink-0",
                        // 日付は、省略すると値が読めなくなる。比を大きく離し、イベントを縮めきるまでほかを縮めない。
                        condition.key === "event" && "min-w-12 shrink-[9999] md:min-w-32",
                        condition.key === "result" && "max-md:min-w-12 max-md:shrink",
                        condition.key === "name" && "min-w-28 shrink max-lg:hidden",
                        condition.key === "venue" && "max-lg:hidden",
                    )}
                >
                    <button
                        type="button"
                        onClick={() => onRemove(condition.key)}
                        aria-label={t("viewer.search.removeFilterButton", {
                            filter: condition.label,
                        })}
                        title={condition.label}
                        className="flex h-8 min-w-0 items-center gap-1 rounded-full border border-border bg-background px-1.5 text-xs text-wafuu-sumi hover:border-wafuu-shu hover:text-wafuu-shu focus-visible:focus-ring-inset md:px-3"
                    >
                        <span className="truncate max-md:hidden">{condition.label}</span>
                        <span className="truncate md:hidden">
                            {condition.shortLabel ?? condition.label}
                        </span>
                        <span aria-hidden="true">×</span>
                    </button>
                </li>
            ))}
        </ul>
    );
}

export function RshogiCsaGameBrowser({
    returnFocus,
    apiBaseUrl,
    initialRecentGames,
    onLoadRecentGames,
    onExpandRecentGames,
    initialLiveGames,
    onLiveGamesChange,
    initialDraft,
    onDraftChange,
    search,
    onSearchChange,
    onSelectGame,
    getGameHref,
    onSelectLiveGame,
}: RshogiCsaGameBrowserProps): ReactElement {
    const [games, setGames] = useState<RshogiGameSummary[]>(initialRecentGames?.games ?? []);
    const [nextCursor, setNextCursor] = useState(initialRecentGames?.nextCursor);
    const [isLoading, setIsLoading] = useState(!initialRecentGames);
    const [recentFailure, setRecentFailure] = useState<"list" | "more" | null>(null);
    /** 新着順の一覧を取り直す操作の回数。 */
    const [recentAttempt, setRecentAttempt] = useState(0);
    // 検索中も前の結果を残し、次の結果が届いてから入れ替える。
    const [shownSearch, setShownSearch] = useState<ShownSearch | null>(null);
    const [searchFailure, setSearchFailure] = useState<SearchFailure | null>(null);
    const [isSearchLoading, setIsSearchLoading] = useState(() =>
        hasSearchCondition(normalizeRshogiGameBrowserSearch({ ...search })),
    );
    /** 取りに行っているページ。押したページは、出せてから `onSearchChange` で渡す。 */
    const [loadingPage, setLoadingPage] = useState<number | null>(null);
    const [events, setEvents] = useState<RshogiGameEventSummary[]>([]);
    /** イベント・結果・終了日の欄を開いているか。一覧に重ねて出すので、利用者が開いたときだけ開く。 */
    const [isDetailOpen, setIsDetailOpen] = useState(false);
    /** 終了日の範囲が逆のまま検索を押したか。押すまでは、入力の途中でメッセージを出さない。 */
    const [showDateRangeError, setShowDateRangeError] = useState(false);
    const resultsRef = useRef<HTMLElement>(null);
    const listRef = useRef<HTMLDivElement>(null);
    const detailButtonRef = useRef<HTMLButtonElement>(null);
    /** チップで外した条件。外した欄だけを空にし、他の欄の未送信の入力は残す。 */
    const removedConditionRef = useRef<keyof SearchFormValues | null>(null);
    // 読み上げは利用者が条件を変えた操作 (チップ・クリア・検索) だけ。操作ごとに番号を振り、
    // その操作に対する取得が成功したときだけ件数を出し、失敗したら空にする。ページ送りは読み上げない。
    const [status, setStatus] = useState("");
    const statusOperationRef = useRef<StatusOperation | null>(null);
    const statusOperationCountRef = useRef(0);
    // ボタン操作に対応する取得結果だけでフォーカスする。
    const pendingPageFocusRef = useRef<{ key: string; result: RshogiGameSearchPage | null } | null>(
        null,
    );
    // 取得済みの結果に合わせて URL を直すときは再取得しない。
    const skipSearchKeyRef = useRef<string | null>(null);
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
    const {
        page: appliedPage = 1,
        live,
        ...appliedConditions
    } = normalizeRshogiGameBrowserSearch({
        ...search,
    });
    const isLive = live === 1 && onSelectLiveGame !== undefined;
    /** 最後に選んだ側。検索の応答で条件を直すとき、待つ間に選んだ側を取り消さない。 */
    const chosenLiveRef = useRef(live);
    useEffect(() => {
        chosenLiveRef.current = live;
    }, [live]);
    /** 終局済みの棋譜の、指定したページへの行き先。 */
    const pageDestination = (page: number): RshogiGameBrowserSearch => ({
        ...appliedConditions,
        ...(page > 1 ? { page } : {}),
    });
    const searchKey = JSON.stringify(pageDestination(appliedPage));
    const conditionsKey = JSON.stringify(appliedConditions);
    const [draft, setDraft] = useState<RshogiSearchDraft>(() =>
        initialDraft?.conditionsKey === conditionsKey
            ? initialDraft
            : { conditionsKey, values: toFormValues(appliedConditions) },
    );
    const searchForm = draft.values;
    const setSearchForm = (values: SearchFormValues): void => setDraft({ conditionsKey, values });
    const reportDraft = useEffectEvent((next: RshogiSearchDraft) => onDraftChange?.(next));
    useEffect(() => reportDraft(draft), [draft]);
    const isSearchMode = hasSearchCondition(appliedConditions);
    const liveGames = useRshogiLiveGameList(apiBaseUrl, {
        enabled: onSelectLiveGame !== undefined,
        isShown: isLive,
        initial: initialLiveGames,
        onChange: onLiveGamesChange,
    });

    /** 行き先が今の条件と同じなら取得は走らないので、`rerun` (同じ条件で取り直す) 以外は始めない。 */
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
    }, [searchKey]);

    // 要求した行き先の取得結果かどうかは参照の一致で見る。runSearch は setShownSearch に渡す値と
    // 同じオブジェクトを pendingPageFocusRef に入れる。
    useEffect(() => {
        const pending = pendingPageFocusRef.current;
        if (!shownSearch || pending?.key !== searchKey || pending.result !== shownSearch.page)
            return;
        pendingPageFocusRef.current = null;
        resultsRef.current?.focus({ preventScroll: true });
    }, [shownSearch, searchKey]);

    const reportRecentGames = useEffectEvent((page: RshogiGameListPage) =>
        onLoadRecentGames?.(page),
    );

    // 新着順の一覧。検索と進行中の対局のあいだは使わないので取得しない (検索結果の画面に、裏で
    // 走った新着一覧の取得失敗が出ることも無くなる)。新着順に戻したときに未取得なら取得する。
    // biome-ignore lint/correctness/useExhaustiveDependencies: recentAttempt は「再試行」の再取得トリガー。effect 本体では読まないが、依存に含めることで再実行させる。
    useEffect(() => {
        if (isSearchMode || isLive) return;
        const abortLoadMore = (): void => {
            loadMoreControllerRef.current?.abort();
            loadMoreControllerRef.current = null;
        };
        const loaded = recentListRef.current;
        const operation = statusOperationFor(statusOperationRef, "recent");
        if (loaded.done && loaded.baseUrl === apiBaseUrl) {
            setIsLoading(false);
            setShownSearch(null);
            settleStatusOperation(
                statusOperationRef,
                operation,
                t("viewer.search.latestCountMessage", { count: loaded.count }),
                setStatus,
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
                setRecentFailure(null);
                setGames(page.games);
                setNextCursor(page.nextCursor);
                reportRecentGames(page);
                setShownSearch(null);
                settleStatusOperation(
                    statusOperationRef,
                    operation,
                    t("viewer.search.latestCountMessage", { count: page.games.length }),
                    setStatus,
                );
            } catch (error) {
                if (controller.signal.aborted) return;
                settleStatusOperation(statusOperationRef, operation, "", setStatus);
                console.error("棋譜一覧の取得に失敗", error);
                setRecentFailure("list");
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
    }, [apiBaseUrl, isSearchMode, isLive, recentAttempt]);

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

    /** 検索の応答に合わせて、呼び出し側のページを変える。 */
    const settlePage = (destination: RshogiGameBrowserSearch, replace: boolean): void =>
        onSearchChange(
            { ...destination, live: chosenLiveRef.current },
            { ...(replace ? { replace } : {}), keepScroll: true, isResponse: true },
        );

    /**
     * `page` が呼び出し側のページと違えば、出せてから呼び出し側へ渡す。取得を待つ間も失敗した後も、
     * 呼び出し側のページは出しているページのままになり、失敗と再試行で履歴が増えない。
     */
    const runSearch = async (conditions: RshogiGameBrowserSearch, page: number): Promise<void> => {
        const requestKey = JSON.stringify(pageDestination(page));
        const isApplied = page === appliedPage;
        searchControllerRef.current?.abort();
        const controller = new AbortController();
        searchControllerRef.current = controller;
        const operation = statusOperationFor(statusOperationRef, "search");
        setIsSearchLoading(true);
        setLoadingPage(page);
        // 行を出せていない失敗は、次の結果が届くまで残す (消すと、前の条件の行が一瞬戻る)。
        setSearchFailure((failed) => (failed?.kind === "list" ? failed : null));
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
            const destination = pageDestination(resolvedPage);
            const destinationKey = JSON.stringify(destination);
            if (result.totalCount > 0 && page > lastPage && result.page !== lastPage) {
                if (pendingPageFocusRef.current?.key === requestKey)
                    pendingPageFocusRef.current.key = destinationKey;
                isRedirecting = true;
                if (isApplied) settlePage(destination, true);
                else void runSearch(conditions, lastPage);
                return;
            }
            if (pendingPageFocusRef.current?.key === requestKey) {
                pendingPageFocusRef.current = { key: destinationKey, result };
            }
            setSearchFailure(null);
            setShownSearch({ page: result, conditionsKey });
            settleStatusOperation(
                statusOperationRef,
                operation,
                t("viewer.search.resultCountMessage", { count: result.totalCount }),
                setStatus,
            );
            if (destinationKey !== searchKey) {
                skipSearchKeyRef.current = destinationKey;
                // 待つ間に進行中の対局へ替えていたら、見ていないページの分だけ「戻る」を増やさない。
                settlePage(destination, isApplied || chosenLiveRef.current === 1);
            }
        } catch (error) {
            if (controller.signal.aborted) return;
            pendingPageFocusRef.current = null;
            settleStatusOperation(statusOperationRef, operation, "", setStatus);
            console.error("棋譜の検索に失敗", error);
            const shownPage =
                shownSearch?.conditionsKey === conditionsKey ? shownSearch.page.page : page;
            if (shownPage === page) {
                setSearchFailure({ kind: "list" });
                return;
            }
            setSearchFailure({ kind: "page", page });
            if (!isApplied) return;
            const previous = pageDestination(shownPage);
            skipSearchKeyRef.current = JSON.stringify(previous);
            settlePage(previous, true);
        } finally {
            if (!controller.signal.aborted && !isRedirecting) setIsSearchLoading(false);
        }
    };

    useEffect(() => {
        const conditions = JSON.parse(conditionsKey) as RshogiGameBrowserSearch;
        const removed = removedConditionRef.current;
        removedConditionRef.current = null;
        setDraft((current) =>
            current.conditionsKey === conditionsKey
                ? current
                : {
                      conditionsKey,
                      values: removed
                          ? { ...current.values, [removed]: "" }
                          : toFormValues(conditions),
                  },
        );
    }, [conditionsKey]);

    /** 出している一覧がどの条件の何ページ目か。最初の一覧が出るまでは null。 */
    const shownListKey = shownSearch
        ? `${shownSearch.conditionsKey}/${shownSearch.page.page}`
        : !isSearchMode && games.length > 0
          ? "recent"
          : null;
    useListTopOnChange(listRef, shownListKey);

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
            setShownSearch(null);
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
            setSearchFailure(null);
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
        setRecentFailure(null);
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
            console.error("棋譜一覧の続きの取得に失敗", error);
            setRecentFailure("more");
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
            // 詳細条件を畳んだままだと、どの欄が悪いのか分からない。
            setIsDetailOpen(true);
            setShowDateRangeError(true);
            return;
        }
        if (!formHasCondition) return;
        if (isDetailOpen) {
            // 閉じる欄の中で Enter を押したときも、キー操作の続きが結果から始まるようにする。
            resultsRef.current?.focus({ preventScroll: true });
            setIsDetailOpen(false);
        }
        if (JSON.stringify(formSearch) === conditionsKey) {
            // 条件が同じままの再検索 (エラー後のやり直しなど)。ページが変わるときは、出せてから先頭を見せる。
            if (appliedPage === 1) showListTop(listRef.current);
            startStatusOperation(formSearch, true);
            void runSearch(formSearch, 1);
            return;
        }
        startStatusOperation(formSearch);
        onSearchChange(formSearch);
    };

    // 範囲を直したら、検索を押し直さなくてもメッセージは消える。
    const dateRangeErrorVisible = showDateRangeError && isDateRangeReversed;

    const handleClear = (): void => {
        setSearchForm(toFormValues({}));
        setShowDateRangeError(false);
        if (isSearchMode) {
            // 「クリア」は押せない形に変わるので、残る結果欄へフォーカスを移す。
            resultsRef.current?.focus({ preventScroll: true });
            startStatusOperation({});
            onSearchChange({}, { keepScroll: true });
        }
    };

    const handleRemoveCondition = (key: ConditionKey): void => {
        // 押した印は消えるので、残る結果欄へフォーカスを移す。
        resultsRef.current?.focus({ preventScroll: true });
        removedConditionRef.current = key;
        const { [key]: _removed, ...rest } = appliedConditions;
        startStatusOperation(rest);
        onSearchChange(rest, { keepScroll: true });
    };

    const handleFormKeyDown = (event: KeyboardEvent<HTMLFormElement>): void => {
        if (event.key !== "Escape" || !isDetailOpen) return;
        event.stopPropagation();
        setIsDetailOpen(false);
        detailButtonRef.current?.focus();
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
        const destination = pageDestination(page);
        pendingPageFocusRef.current = { key: JSON.stringify(destination), result: null };
        void runSearch(appliedConditions, page);
    };

    const isFetching = isSearchMode ? isSearchLoading : isLoading;
    const isListFailed = isSearchMode ? searchFailure?.kind === "list" : recentFailure === "list";
    /** 今の条件の検索結果。前の条件の結果を残しているあいだは null。 */
    const currentSearch =
        isSearchMode && shownSearch?.conditionsKey === conditionsKey ? shownSearch.page : null;
    const displayedGames = isListFailed ? [] : (shownSearch?.page.games ?? games);
    const isStale = isSearchMode ? isSearchLoading : shownSearch !== null;
    /** 開いた行へ戻すのは、その行を開いた一覧が出てから。先に出している別の一覧にも、同じ対局があり得る。 */
    const isAppliedListShown = isSearchMode
        ? currentSearch?.page === appliedPage
        : shownSearch === null;
    const failedPage = searchFailure?.kind === "page" ? searchFailure.page : null;
    const eventOptions = toEventOptions(events, displayedGames, searchForm.event);
    const detailCount = countDetailConditions(formSearch);
    const appliedEventMeta = findRshogiEventMeta(events, appliedConditions.event);

    const listNotice = isFetching ? (
        <ListNotice>{t("common.loadingMessage")}</ListNotice>
    ) : isListFailed ? (
        <ListNotice
            isError
            onRetry={() => {
                if (isSearchMode) void runSearch(appliedConditions, appliedPage);
                else setRecentAttempt((attempt) => attempt + 1);
            }}
        >
            {isSearchMode ? t("viewer.search.searchError") : t("viewer.search.listError")}
        </ListNotice>
    ) : isSearchMode ? (
        <ListNotice>
            <p>{t("viewer.search.emptyMessage")}</p>
            <p className="text-xs">{t("viewer.search.clearFiltersHint")}</p>
        </ListNotice>
    ) : (
        <ListNotice>{t("viewer.recordList.emptyMessage")}</ListNotice>
    );

    const searchFooter = (
        <nav
            aria-label={t("viewer.search.paginationLabel")}
            className="flex min-w-0 flex-1 items-center justify-between gap-2"
        >
            <ListFooterText isError={failedPage !== null}>
                {failedPage !== null
                    ? t("viewer.search.searchError")
                    : currentSearch &&
                      !isListFailed &&
                      currentSearch.totalCount > 0 &&
                      t("viewer.search.pageRangeLabel", {
                          total: currentSearch.totalCount,
                          from: (currentSearch.page - 1) * currentSearch.pageSize + 1,
                          to: Math.min(
                              currentSearch.page * currentSearch.pageSize,
                              currentSearch.totalCount,
                          ),
                      })}
            </ListFooterText>
            <ListPageButtons
                previousLabel={t("viewer.search.previousPageButton")}
                nextLabel={t("viewer.search.nextPageButton")}
                page={isListFailed ? null : (currentSearch?.page ?? null)}
                totalPages={
                    currentSearch ? Math.ceil(currentSearch.totalCount / currentSearch.pageSize) : 1
                }
                isLoading={isSearchLoading}
                loadingPage={loadingPage}
                failedPage={failedPage}
                onRequestPage={handleSearchPage}
            />
        </nav>
    );

    const recentFooter = (
        <>
            <ListFooterText isError={recentFailure === "more"}>
                {recentFailure === "more"
                    ? t("common.loadMoreError")
                    : displayedGames.length > 0 &&
                      !isStale &&
                      t("games.list.visibleCount", { count: displayedGames.length })}
            </ListFooterText>
            <ListMoreButton
                data-usage-action="viewer.load_more"
                hasMore={!isListFailed && nextCursor !== undefined}
                isLoading={isLoading}
                failed={recentFailure === "more"}
                onLoadMore={() => void handleLoadMore()}
            />
        </>
    );

    const conditions = describeConditions(appliedConditions, events);
    /** 大会のリンクを条件の行に出すか。印が多いと入りきらないので、詳細条件の面に移す。 */
    const showsLinksInRow = conditions.length <= 3;
    const conditionsRow = dateRangeErrorVisible ? (
        <p id={DATE_ERROR_ID} role="alert" className="line-clamp-2 text-xs text-destructive">
            {t("viewer.search.invalidDateRangeError")}
        </p>
    ) : isSearchMode ? (
        <>
            <AppliedConditions conditions={conditions} onRemove={handleRemoveCondition} />
            {appliedEventMeta && showsLinksInRow && <RshogiEventLinksRow meta={appliedEventMeta} />}
        </>
    ) : (
        <p
            id={searchHintId}
            className={cn(
                "line-clamp-2 text-xs text-wafuu-sumi-light",
                !needsSearchCondition && "invisible",
            )}
        >
            {t("viewer.search.noFiltersHint")}
        </p>
    );

    return (
        <div className="flex flex-1 flex-col gap-3 page-fill:min-h-0">
            {onSelectLiveGame ? (
                <div className="flex flex-wrap items-center justify-between gap-2 md:min-h-9">
                    <ChoiceGroup
                        size="sm"
                        steadyWidth
                        value={isLive ? "live" : "finished"}
                        onChange={(value) => {
                            if ((value === "live") === isLive) return;
                            chosenLiveRef.current = value === "live" ? 1 : undefined;
                            onSearchChange(
                                {
                                    ...pageDestination(appliedPage),
                                    ...(value === "live" ? { live: 1 } : {}),
                                },
                                { replace: true, keepScroll: true },
                            );
                        }}
                        optionClassName="max-md:min-h-10"
                        options={[
                            { value: "finished", label: t("viewer.search.heading") },
                            {
                                value: "live",
                                label: (
                                    <>
                                        {t("viewer.liveSection.heading")}{" "}
                                        <span className="inline-block w-[3ch] text-right tabular-nums">
                                            {liveGames.count !== null &&
                                                `${liveGames.count}${liveGames.hasMore ? "+" : ""}`}
                                        </span>
                                    </>
                                ),
                            },
                        ]}
                    />
                    {isLive && <RshogiLiveGamesRefresh live={liveGames} />}
                </div>
            ) : (
                <h2 className="sr-only">{t("viewer.search.heading")}</h2>
            )}

            {isLive ? (
                <RshogiCsaLiveGamesSection
                    live={liveGames}
                    returnFocus={returnFocus?.live ? returnFocus : undefined}
                    onSelectGame={onSelectLiveGame}
                />
            ) : (
                <>
                    {/*
                        ブラウザの標準の入力検証は使わない (noValidate)。詳細条件を畳んでいると、
                        非表示の欄の検証に失敗しても何も表示されず、検索できない理由が分からない。
                        検証は handleSearch で行う。
                    */}
                    <form
                        onSubmit={handleSearch}
                        onKeyDown={handleFormKeyDown}
                        noValidate
                        className="relative flex flex-col gap-2"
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
                                className="h-10 text-sm max-sm:pr-8 md:h-9"
                                // 幅 360px でも「対局場所: Floodgate」が切れない幅。残りを対局者名に使う。
                                wrapperClassName="shrink-0 basis-[188px] sm:basis-auto"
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
                                className="h-10 min-w-0 flex-1 text-sm sm:max-w-64 sm:min-w-32 md:h-9"
                            />
                            <div className="flex gap-2 max-sm:basis-full">
                                <SearchButton
                                    data-usage-action="viewer.search"
                                    type="submit"
                                    disabled={!formHasCondition || isSearchLoading}
                                    aria-describedby={
                                        needsSearchCondition && !isSearchMode
                                            ? searchHintId
                                            : undefined
                                    }
                                >
                                    <span className={cn(isSearchLoading && "opacity-0")}>
                                        {t("viewer.search.submitButton")}
                                    </span>
                                    {isSearchLoading && (
                                        <span
                                            aria-hidden="true"
                                            className="absolute inset-0 flex items-center justify-center"
                                        >
                                            <Spinner size="sm" className="text-current" />
                                        </span>
                                    )}
                                </SearchButton>
                                <SearchButton
                                    ref={detailButtonRef}
                                    data-usage-action="viewer.search_detail"
                                    onClick={() => setIsDetailOpen(!isDetailOpen)}
                                    aria-expanded={isDetailOpen}
                                    aria-controls="rshogi-search-detail"
                                >
                                    {t("viewer.search.detailsButton")}
                                    <span className="w-4 text-center tabular-nums">
                                        {detailCount > 0 && detailCount}
                                    </span>
                                    <span aria-hidden="true">{isDetailOpen ? "▴" : "▾"}</span>
                                </SearchButton>
                                <SearchButton
                                    disabled={!formHasCondition && !isSearchMode}
                                    onClick={handleClear}
                                >
                                    {t("viewer.search.clearButton")}
                                </SearchButton>
                            </div>
                        </div>
                        {/* 高さを決めておき、条件の数・誤り・リンクが届くかどうかで一覧を動かさない。 */}
                        <div className="flex h-8 items-center gap-3">{conditionsRow}</div>
                        <div
                            id="rshogi-search-detail"
                            hidden={!isDetailOpen}
                            className={cn(
                                isDetailOpen &&
                                    "absolute inset-x-0 top-full z-20 grid grid-cols-2 gap-2 rounded-lg border border-border bg-background p-3 shadow-popover md:grid-cols-4",
                            )}
                        >
                            <label
                                htmlFor="rshogi-search-event"
                                className="flex min-w-0 flex-col gap-1 text-xs text-wafuu-sumi"
                            >
                                {t("viewer.search.eventSelectLabel")}
                                <NativeSelect
                                    id="rshogi-search-event"
                                    value={searchForm.event}
                                    onChange={(event) =>
                                        setSearchForm({ ...searchForm, event: event.target.value })
                                    }
                                    className="h-10 text-sm md:h-9"
                                >
                                    <option value="">
                                        {t("viewer.search.allEventsOptionLabel")}
                                    </option>
                                    {eventOptions.map((option) => (
                                        <option key={option.event} value={option.event}>
                                            {option.label}
                                        </option>
                                    ))}
                                </NativeSelect>
                            </label>
                            <label
                                htmlFor="rshogi-search-result"
                                className="flex min-w-0 flex-col gap-1 text-xs text-wafuu-sumi"
                            >
                                {t("viewer.search.resultSelectLabel")}
                                <NativeSelect
                                    id="rshogi-search-result"
                                    value={searchForm.result}
                                    onChange={(event) =>
                                        setSearchForm({
                                            ...searchForm,
                                            result: event.target
                                                .value as SearchFormValues["result"],
                                        })
                                    }
                                    className="h-10 text-sm md:h-9"
                                >
                                    <option value="">
                                        {t("viewer.search.allResultsOptionLabel")}
                                    </option>
                                    {RESULT_OPTIONS.map((option) => (
                                        <option key={option.value} value={option.value}>
                                            {t(option.label)}
                                        </option>
                                    ))}
                                </NativeSelect>
                            </label>
                            <label
                                htmlFor="rshogi-search-from"
                                className="flex min-w-0 flex-col gap-1 text-xs text-wafuu-sumi"
                            >
                                {t("viewer.search.fromDateLabel")}
                                <Input
                                    id="rshogi-search-from"
                                    type="date"
                                    value={searchForm.from}
                                    onChange={(event) =>
                                        setSearchForm({ ...searchForm, from: event.target.value })
                                    }
                                    className="h-10 min-w-0 text-sm md:h-9"
                                />
                            </label>
                            <label
                                htmlFor="rshogi-search-to"
                                className="flex min-w-0 flex-col gap-1 text-xs text-wafuu-sumi"
                            >
                                {t("viewer.search.toDateLabel")}
                                <Input
                                    id="rshogi-search-to"
                                    type="date"
                                    value={searchForm.to}
                                    min={searchForm.from || undefined}
                                    aria-invalid={dateRangeErrorVisible || undefined}
                                    aria-describedby={
                                        dateRangeErrorVisible ? DATE_ERROR_ID : undefined
                                    }
                                    onChange={(event) =>
                                        setSearchForm({ ...searchForm, to: event.target.value })
                                    }
                                    className="h-10 min-w-0 text-sm md:h-9"
                                />
                            </label>
                            {appliedEventMeta && (
                                <div
                                    className={cn(
                                        "col-span-full flex flex-wrap items-center gap-x-3 gap-y-1 text-xs",
                                        showsLinksInRow && "lg:hidden",
                                    )}
                                >
                                    <RshogiEventLinks meta={appliedEventMeta} />
                                </div>
                            )}
                        </div>
                    </form>

                    <section
                        ref={resultsRef}
                        tabIndex={-1}
                        // 詳細条件の面に隠れた行へフォーカスが移ったら、面を閉じて行を見せる。
                        onFocus={(event) => {
                            if (listRef.current?.contains(event.target)) setIsDetailOpen(false);
                        }}
                        aria-label={
                            isSearchMode
                                ? t("viewer.search.resultsLabel")
                                : t("viewer.search.recordsLabel")
                        }
                        className="flex min-w-0 flex-1 flex-col outline-hidden focus-visible:focus-ring-inset page-fill:min-h-0"
                    >
                        <p role="status" className="sr-only">
                            {status}
                        </p>
                        <ListFrame
                            scrollRef={listRef}
                            footer={isSearchMode ? searchFooter : recentFooter}
                        >
                            {displayedGames.length > 0 ? (
                                <div
                                    aria-busy={isStale || undefined}
                                    className={cn(isStale && "opacity-60")}
                                >
                                    <RshogiCsaGameList
                                        returnFocus={
                                            isAppliedListShown && !returnFocus?.live
                                                ? returnFocus
                                                : undefined
                                        }
                                        games={displayedGames}
                                        onSelect={onSelectGame}
                                        getGameHref={getGameHref}
                                        onSelectEvent={handleSelectEvent}
                                    />
                                </div>
                            ) : (
                                listNotice
                            )}
                        </ListFrame>
                    </section>
                </>
            )}
        </div>
    );
}
