/**
 * rshogi viewer の一覧画面本体 (終局済みの棋譜と進行中の対局の切り替え + 条件の欄 + 一覧)。
 *
 * 高さを決めた縦並びの中に置くと、一覧の欄の中だけを送り、条件の欄と足はいつも見える (`ListFrame`)。
 * Web / Desktop 共通。絞り込み条件 (`search`) は呼び出し側が持つ:
 * Web は URL のクエリ、Desktop はコンポーネントの state に置く。
 * 条件の欄とイベントタグは `onSearchChange` で条件を渡すだけで、実際の検索は `search` が変わったときに走る。
 *
 * 条件の欄は、広い画面では一覧の左にいつも出し、選ぶとすぐ効く。狭い画面では下から出す面に入れ、決定で効く。
 */

import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type {
    FetchRshogiGameSearchOptions,
    RshogiGameEventSummary,
    RshogiGameListPage,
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
import {
    type RshogiLiveGameListSnapshot,
    useRshogiLiveGameList,
} from "../hooks/useRshogiLiveGameList";
import { useUsageTracker } from "../providers/UsageContext";
import { Button } from "./button";
import { ChoiceGroup } from "./choice-group";
import { SECTION_TITLE_CLASS } from "./heading-styles";
import { ListFooterText, ListMoreButton, ListNotice, ListPageButtons } from "./list-footer";
import { ListFrame } from "./list-frame";
import { showListTop, useListTopOnChange } from "./list-scroll";
import { findRshogiEventMeta } from "./rshogi-csa-event-meta";
import {
    FILTER_KEYS,
    NO_DATE_INPUTS,
    type RshogiDateInputs,
    type RshogiEventOption,
    RshogiGameFilterButton,
    type RshogiGameFilterField,
    RshogiGameFilterFields,
    type RshogiGameFilterValues,
    toFilterValues,
} from "./rshogi-csa-game-filters";
import { RshogiCsaGameList, type RshogiGameRowFocus } from "./rshogi-csa-game-list";
import {
    isReversedRange,
    isSearchableEvent,
    normalizeDate,
    normalizeRshogiGameBrowserSearch,
    type RshogiGameBrowserSearch,
} from "./rshogi-csa-game-search";
import { RshogiCsaLiveGamesSection, RshogiLiveGamesRefresh } from "./rshogi-csa-live-games-section";
import { formatRshogiEventLabel } from "./rshogi-csa-time-control";
import { RSHOGI_VENUE_FILTERS } from "./rshogi-csa-venue";
import { BottomSheet, focusSheet } from "./shogi-match/components/BottomSheet";
import { SIDE_FILTERS_QUERY, useMediaQuery } from "./shogi-match/hooks/useMediaQuery";

export {
    normalizeRshogiGameBrowserSearch,
    type RshogiGameBrowserSearch,
} from "./rshogi-csa-game-search";

const PAGE_LIMIT = 50;
const SEARCH_PAGE_SIZE = 20;
/** 日付を直し終えた、または名前を空にし終えたとみなすまでの、手を止めた時間。 */
const SETTLE_MS = 600;
/** 選択欄をキーで続けて送ったとみなす間隔。その間の選び直しは「戻る」1 回分にまとめる。 */
const RESELECT_MS = 1000;

/** 条件の欄の入力。まだ検索していない値も含む。 */
export interface RshogiSearchDraft {
    /** どの条件で一覧を見ている間の入力か。違う条件の一覧では使わない。 */
    conditionsKey: string;
    values: RshogiGameFilterValues;
}

type DateProblem = "incomplete" | "reversed";

/**
 * 入力欄の日付のうち、検索に使えるもの。片側でも途中か、前後が逆なら、両側とも `effective`（一覧に効いている
 * 条件）の日付のままにする。
 */
const readDates = (
    values: RshogiGameFilterValues,
    inputs: RshogiDateInputs,
    effective: RshogiGameBrowserSearch,
): { from?: string; to?: string; incomplete: ("from" | "to")[]; problem: DateProblem | null } => {
    const incomplete = (["from", "to"] as const).filter(
        (side) =>
            inputs[side]?.validity.badInput ||
            (values[side] !== "" && normalizeDate(values[side]) === undefined),
    );
    const problem =
        incomplete.length > 0 ? "incomplete" : isReversedRange(values) ? "reversed" : null;
    const { from, to } = problem ? effective : values;
    return { from: from || undefined, to: to || undefined, incomplete, problem };
};

/** 欄が画面から消えた後も持っておく入力。名前は、欄にいる間だけ一覧と違ってよい。 */
const withAppliedName = (draft: RshogiSearchDraft): RshogiSearchDraft => {
    const { name = "" } = JSON.parse(draft.conditionsKey) as RshogiGameBrowserSearch;
    return { ...draft, values: { ...draft.values, name } };
};

/**
 * 一度消えた欄を出し直したときの、日付の誤り。欄が消えると途中の文字は失われるので、使える日付でも一覧に効いて
 * いなければ、もう片側が途中だったとみなす。
 */
const restoredDateProblem = ({ conditionsKey, values }: RshogiSearchDraft): DateProblem | null => {
    const applied = JSON.parse(conditionsKey) as RshogiGameBrowserSearch;
    const { from, to, problem } = readDates(values, NO_DATE_INPUTS, applied);
    if (problem) return problem;
    return from === applied.from && to === applied.to ? null : "incomplete";
};

const dateErrorText = (problem: DateProblem | null): string | null => {
    if (problem === "reversed") return t("viewer.search.invalidDateRangeError");
    return problem === "incomplete" ? t("viewer.search.incompleteDateError") : null;
};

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
    selected: readonly (string | undefined)[],
): RshogiEventOption[] => {
    const counts = new Map<string, number | undefined>();
    for (const entry of events) {
        if (!isSearchableEvent(entry.event)) continue;
        counts.set(entry.event, (counts.get(entry.event) ?? 0) + entry.games);
    }
    for (const { event } of displayedGames) {
        if (event && isSearchableEvent(event) && !counts.has(event)) counts.set(event, undefined);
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
        name,
        label:
            games === undefined
                ? name
                : t("viewer.search.playerOptionLabel", { name, count: games }),
    }));
    // イベント一覧に無い値 (一覧の取得失敗時や、リンクで直接指定された場合) も選択肢に出す。
    for (const event of new Set(selected)) {
        if (!event || counts.has(event)) continue;
        const name = formatRshogiEventLabel(event);
        options.unshift({ event, name, label: name });
    }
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
    /** 条件の欄の入力。 */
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
    /** 条件の欄の入力が変わったとき。 */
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
    /** 狭い画面の条件の面。値は決定するまで一覧に効かせず、閉じたら捨てる。 */
    const [sheet, setSheet] = useState(() => ({
        isOpen: false,
        /** どの条件の一覧の上で開いたか。 */
        conditionsKey: "",
        values: toFilterValues({}),
        dateProblem: null as DateProblem | null,
    }));
    /** 日付の欄を打った回数。0 の間は、戻ってきた入力を勝手に効かせない。 */
    const [dateEditCount, setDateEditCount] = useState(0);
    /** 日付の欄を作り直した回数。値が空のまま残る入力の途中（年だけなど）は、作り直さないと消えない。 */
    const [dateResetCount, setDateResetCount] = useState(0);
    const isSideLayout = useMediaQuery(SIDE_FILTERS_QUERY);
    const track = useUsageTracker();
    const sheetFormId = useId();
    const dateInputsRef = useRef<RshogiDateInputs>({ from: null, to: null });
    /** 同じ欄を続けて直している間の検索。「戻る」1 回で、直す前の条件に戻す。 */
    const editingRef = useRef<{ field: RshogiGameFilterField; key: string; at: number } | null>(
        null,
    );
    const isSheetSubmittedRef = useRef(false);
    const isMovingFocusRef = useRef(false);
    const resultsRef = useRef<HTMLElement>(null);
    const listRef = useRef<HTMLDivElement>(null);
    // 読み上げは利用者が条件を変えた操作だけ。操作ごとに番号を振り、
    // その操作に対する取得が成功したときだけ件数を出し、失敗したら空にする。ページ送りは足の範囲を読み上げる。
    const [status, setStatus] = useState("");
    const statusOperationRef = useRef<StatusOperation | null>(null);
    const statusOperationCountRef = useRef(0);
    // ボタン操作に対応する取得結果だけでフォーカスする。`from` は押したときにフォーカスがあった要素。
    const pendingPageFocusRef = useRef<{
        key: string;
        result: RshogiGameSearchPage | null;
        from: Element | null;
    } | null>(null);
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
            ? withAppliedName(initialDraft)
            : { conditionsKey, values: toFilterValues(appliedConditions) },
    );
    /** 一覧の横の欄の、日付の入力の誤り。逆の範囲は、直すまで出し続ける。 */
    const [dateProblem, setDateProblem] = useState(() => restoredDateProblem(draft));
    /** 欄で最後に効かせた条件。`search` に届くまでの間も、欄を効いている見た目にする。 */
    const committed = JSON.parse(draft.conditionsKey) as RshogiGameBrowserSearch;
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
        if (!operation) {
            // ページ送りや履歴の移動では件数を読み上げない。前の結果の文は合わなくなるので消しておく。
            // 取得済みの結果に URL だけを合わせたときは、文がその結果のものなので残す。
            if (skipSearchKeyRef.current !== searchKey) setStatus("");
            return;
        }
        if (operation.key === searchKey) return;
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
        // 待つ間に別の欄や条件の面へ移っていたら、そこでの入力を中断させない。
        const active = document.activeElement;
        if (active && active !== document.body && active !== pending.from) return;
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
            const isPastEnd = result.totalCount > 0 && page > lastPage;
            const resolvedPage = isPastEnd ? lastPage : result.page;
            const destination = pageDestination(resolvedPage);
            const destinationKey = JSON.stringify(destination);
            if (isPastEnd && result.page !== lastPage) {
                if (pendingPageFocusRef.current?.key === requestKey)
                    pendingPageFocusRef.current.key = destinationKey;
                isRedirecting = true;
                if (isApplied) settlePage(destination, true);
                else void runSearch(conditions, lastPage);
                return;
            }
            const pendingFocus = pendingPageFocusRef.current;
            if (pendingFocus?.key === requestKey) {
                pendingPageFocusRef.current = { ...pendingFocus, key: destinationKey, result };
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

    // 履歴の移動やイベントタグなど、欄の外で条件が変わったら、欄をその条件に合わせる。
    const syncDraft = useEffectEvent((key: string) => {
        if (draft.conditionsKey === key) return;
        setDraft({ conditionsKey: key, values: toFilterValues(appliedConditions) });
        setDateProblem(null);
        // 入力の途中の文字が無ければ作り直さない（作り直すと、日付の欄にあるフォーカスが消える）。
        const { from, to } = dateInputsRef.current;
        if (from?.validity.badInput || to?.validity.badInput)
            setDateResetCount((count) => count + 1);
        editingRef.current = null;
    });
    // 欄で選んだ条件が search に届くまでは食い違うので、条件が実際に変わったときだけ合わせる。
    useEffect(() => syncDraft(conditionsKey), [conditionsKey]);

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

    /**
     * 欄の値を条件にして渡す。途中の日付と逆の範囲は渡さず、今の日付を残す。`isForced` は、条件が同じでも
     * 取り直す（失敗した後の検索など）。`inputs` は、途中の文字が残っていないかを見る日付の欄。
     */
    const commitDraft = (
        values: RshogiGameFilterValues,
        field: RshogiGameFilterField,
        { isForced = false, inputs = dateInputsRef.current } = {},
    ): void => {
        // 出し直した欄には途中の文字が残っていないので、途中だと伝えている間は、日付の欄の操作でだけ日付を効かせる。
        const isDateHeld = field !== "dates" && dateProblem === "incomplete";
        const { from, to, problem } = isDateHeld
            ? { from: committed.from, to: committed.to, problem: dateProblem }
            : readDates(values, inputs, committed);
        if (problem === "reversed" || isForced) setDateProblem(problem);
        const next = normalizeRshogiGameBrowserSearch({ ...values, from, to });
        const key = JSON.stringify(next);
        setDraft({ conditionsKey: key, values });
        if (key === draft.conditionsKey) {
            if (!isForced || problem || !hasSearchCondition(next)) return;
            track("ui_action", { action: "viewer.search" });
            // ページが変わるときは、出せてから先頭を見せる。
            if (appliedPage === 1) showListTop(listRef.current);
            startStatusOperation(next, true);
            void runSearch(next, 1);
            return;
        }
        const editing = editingRef.current;
        const isContinued =
            editing?.field === field &&
            editing.key === draft.conditionsKey &&
            (field === "dates" || field === "name" || Date.now() - editing.at < RESELECT_MS);
        editingRef.current = { field, key, at: Date.now() };
        if (hasSearchCondition(next)) track("ui_action", { action: "viewer.search" });
        startStatusOperation(next);
        onSearchChange(next, { keepScroll: true, ...(isContinued ? { replace: true } : {}) });
    };

    const handleDraftChange = (
        field: RshogiGameFilterField,
        values: RshogiGameFilterValues,
    ): void => {
        if (field === "dates") {
            setDateEditCount((count) => count + 1);
            setDateProblem((problem) =>
                problem === "reversed" && isReversedRange(values) ? problem : null,
            );
        }
        if (field === "name" || field === "dates") setDraft({ ...draft, values });
        else commitDraft(values, field);
    };

    const commitDates = (
        values: RshogiGameFilterValues,
        inputs: RshogiDateInputs = dateInputsRef.current,
    ): void => {
        const { from, to, problem } = readDates(values, inputs, committed);
        if (problem !== "incomplete") setDateProblem(problem);
        if (from !== committed.from || to !== committed.to)
            commitDraft(values, "dates", { inputs });
    };

    const isSideShown = isSideLayout && !isLive;
    const settleDates = useEffectEvent(() => commitDates(draft.values));
    useEffect(() => {
        if (!isSideShown || dateEditCount === 0) return;
        const timer = setTimeout(() => settleDates(), SETTLE_MS);
        return () => clearTimeout(timer);
    }, [isSideShown, dateEditCount]);

    const commitName = (): void => {
        const name = draft.values.name.trim();
        if (name !== (committed.name ?? "")) commitDraft({ ...draft.values, name }, "name");
    };

    // 名前を消しただけでも条件は外れて見えるので、欄を離れるのを待たない。打っている途中の名前では検索しない。
    const settleEmptyName = useEffectEvent(commitName);
    const isNameEmpty = draft.values.name.trim() === "";
    useEffect(() => {
        if (!isSideShown || !isNameEmpty) return;
        const timer = setTimeout(() => settleEmptyName(), SETTLE_MS);
        return () => clearTimeout(timer);
    }, [isSideShown, isNameEmpty]);

    const keepHiddenDraft = useEffectEvent(() => {
        setDateEditCount(0);
        setDateProblem(restoredDateProblem(draft));
        setDraft(withAppliedName(draft));
    });
    useEffect(() => {
        if (!isSideShown) keepHiddenDraft();
    }, [isSideShown]);

    /** 条件の面を出せる一覧の条件。面を出さない画面では null。 */
    const sheetConditionsKey = isSideLayout || isLive ? null : conditionsKey;
    // 面を開いたまま画面の並びか条件が変わったら、入れかけの値ごと閉じる。残すと、後で古い値の面が出直す。
    useEffect(() => {
        setSheet((shown) =>
            shown.isOpen && shown.conditionsKey !== sheetConditionsKey
                ? { ...shown, isOpen: false }
                : shown,
        );
    }, [sheetConditionsKey]);

    /** 押した操作が消えるときに、残る結果の欄へフォーカスを移す。欄を離れた扱いにはしない。 */
    const focusResults = (): void => {
        isMovingFocusRef.current = true;
        resultsRef.current?.focus({ preventScroll: true });
        isMovingFocusRef.current = false;
    };

    const handleLeave = (field: "name" | "dates"): void => {
        if (isMovingFocusRef.current) return;
        if (field === "name") leaveName();
        else leaveDates();
        editingRef.current = null;
    };

    const leaveName = (): void => {
        setDraft({ ...draft, values: { ...draft.values, name: draft.values.name.trim() } });
        commitName();
    };

    const leaveDates = (): void => {
        const { incomplete } = readDates(draft.values, dateInputsRef.current, committed);
        const values = { ...draft.values };
        for (const side of incomplete) values[side] = committed[side] ?? values[side];
        setDraft({ ...draft, values });
        if (incomplete.some((side) => committed[side] === undefined)) setDateProblem("incomplete");
        // 効いている日付に戻した側は、直し終えた扱いにする。欄に残る途中の文字は、次の描画で消える。
        else commitDates(values, NO_DATE_INPUTS);
    };

    const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
        event.preventDefault();
        const { submitter } = event.nativeEvent as SubmitEvent;
        // 虫めがねのボタンは、名前が検索に効くと外すボタンに替わる。
        if (draft.values.name.trim() && submitter && submitter === document.activeElement)
            focusResults();
        // 虫めがねを押したときも Enter でも送信されるので、どの欄からかはフォーカスで見分ける。空の欄からは、
        // ほかの条件の一覧を取り直さない。
        const { from, to } = dateInputsRef.current;
        const isFromDates = [from, to].some((input) => input && input === document.activeElement);
        const isEmpty = isFromDates
            ? !draft.values.from &&
              !draft.values.to &&
              !from?.validity.badInput &&
              !to?.validity.badInput
            : isNameEmpty;
        commitDraft(draft.values, isFromDates ? "dates" : "name", { isForced: !isEmpty });
        editingRef.current = null;
    };

    /** 外した欄だけを空にし、ほかの欄の、検索に使えない日付は残す。 */
    const handleClear = (fields: readonly RshogiGameFilterField[]): void => {
        const emptied = Object.fromEntries(
            fields.flatMap((field) => FILTER_KEYS[field]).map((key) => [key, ""]),
        );
        const next = normalizeRshogiGameBrowserSearch({ ...committed, ...emptied });
        const key = JSON.stringify(next);
        setDraft({ conditionsKey: key, values: { ...draft.values, ...emptied } });
        if (fields.includes("dates")) {
            setDateProblem(null);
            setDateResetCount((count) => count + 1);
        }
        editingRef.current = null;
        focusResults();
        if (key === draft.conditionsKey) return;
        startStatusOperation(next);
        onSearchChange(next, { keepScroll: true });
    };

    const handleSheetSubmit = (event: FormEvent<HTMLFormElement>): void => {
        event.preventDefault();
        const { from, to, problem } = readDates(sheet.values, dateInputsRef.current, {});
        if (problem) {
            setSheet({ ...sheet, dateProblem: problem });
            return;
        }
        const next = normalizeRshogiGameBrowserSearch({ ...sheet.values, from, to });
        isSheetSubmittedRef.current = true;
        setSheet({ ...sheet, isOpen: false, dateProblem: null });
        setDateProblem(null);
        setDraft({ conditionsKey: JSON.stringify(next), values: toFilterValues(next) });
        if (JSON.stringify(next) !== conditionsKey) {
            startStatusOperation(next);
            onSearchChange(next);
        } else if (hasSearchCondition(next)) {
            if (appliedPage === 1) showListTop(listRef.current);
            startStatusOperation(next, true);
            void runSearch(next, 1);
        }
    };

    const handleSelectEvent = (event: string): void => {
        // タグは「そのイベントの一覧へ飛ぶ」操作。入力中・適用中の他の条件 (対局場所・名前・
        // 結果・日付) は引き継がず、イベントだけの絞り込みにする。条件を重ねたいときは
        // イベントの欄で選ぶ。
        startStatusOperation({ event });
        onSearchChange({ event });
    };

    const handleSearchPage = (page: number): void => {
        if (!isSearchMode || isSearchLoading) return;
        const destination = pageDestination(page);
        pendingPageFocusRef.current = {
            key: JSON.stringify(destination),
            result: null,
            from: document.activeElement,
        };
        // 取得済みの結果に URL を合わせる変更では消えない。残すと、足の範囲と違うページの文になる。
        setStatus("");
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
    /** 出している一覧を絞り込んでいるイベント。 */
    const shownEvent = shownSearch
        ? (JSON.parse(shownSearch.conditionsKey) as RshogiGameBrowserSearch).event
        : undefined;
    const failedPage = searchFailure?.kind === "page" ? searchFailure.page : null;
    // 欄で選んだイベントは、その名前を出していた行が後ろの一覧から消えても、選択肢に残す。
    const eventOptions = toEventOptions(events, displayedGames, [
        appliedConditions.event,
        draft.values.event,
        sheet.isOpen ? sheet.values.event : undefined,
    ]);
    const canClearAll =
        isSearchMode ||
        (isSideLayout && (dateProblem !== null || Object.values(draft.values).some(Boolean)));
    const handleClearAll = (): void =>
        handleClear(Object.keys(FILTER_KEYS) as RshogiGameFilterField[]);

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

    /** 出している検索結果。前の条件の結果も含み、次の結果が届くまで足のボタンを消さない。 */
    const footerSearch = isListFailed ? null : (shownSearch?.page ?? null);
    const isSinglePage = footerSearch?.page === 1 && !footerSearch.hasNext;
    /** 出しているページのほかに、取りに行っているか失敗したページ。1 ページの結果の隣でも、押し直せるようにする。 */
    const requestedPage = failedPage ?? (isSearchLoading && currentSearch ? loadingPage : null);
    const hasPageButtons =
        footerSearch !== null &&
        ((footerSearch.totalCount > 0 && !isSinglePage) ||
            (requestedPage !== null && requestedPage !== footerSearch.page));

    const searchFooterText = (
        <ListFooterText isError={failedPage !== null}>
            {failedPage !== null
                ? t("viewer.search.searchError")
                : currentSearch &&
                  !isListFailed &&
                  currentSearch.totalCount > 0 && (
                      // 条件を変えた結果は status が件数を読む。key で作り直し、範囲を読むのは同じ条件のページ送りだけにする。
                      <span key={conditionsKey} aria-live="polite">
                          {isSinglePage
                              ? t("viewer.search.singlePageLabel", {
                                    count: currentSearch.totalCount,
                                })
                              : t("viewer.search.pageRangeLabel", {
                                    total: currentSearch.totalCount,
                                    from: (currentSearch.page - 1) * currentSearch.pageSize + 1,
                                    to: Math.min(
                                        currentSearch.page * currentSearch.pageSize,
                                        currentSearch.totalCount,
                                    ),
                                })}
                      </span>
                  )}
        </ListFooterText>
    );

    const searchFooter = hasPageButtons ? (
        <nav
            aria-label={t("viewer.search.paginationLabel")}
            className="flex min-w-0 flex-1 items-center justify-between gap-2"
        >
            {searchFooterText}
            <ListPageButtons
                previousLabel={t("viewer.search.previousPageButton")}
                nextLabel={t("viewer.search.nextPageButton")}
                page={currentSearch?.page ?? null}
                hasNext={currentSearch?.hasNext ?? false}
                isLoading={isSearchLoading}
                loadingPage={loadingPage}
                failedPage={failedPage}
                onRequestPage={handleSearchPage}
            />
        </nav>
    ) : (
        searchFooterText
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

    const sideFilters = (
        <form
            onSubmit={handleSubmit}
            // 標準の検証の吹き出しは、年の途中などの誤りをブラウザごとに違う文で出す。検証は commitDraft で行う。
            noValidate
            aria-label={t("viewer.search.formLabel")}
            className="flex w-76 shrink-0 flex-col gap-2 overflow-y-auto border-r border-border pr-6 [@media(min-height:700px)]:gap-3"
        >
            <div>
                <div className="flex h-8 items-center justify-between gap-2">
                    <h2 className={SECTION_TITLE_CLASS}>{t("viewer.search.filtersHeading")}</h2>
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={!canClearAll}
                        onClick={handleClearAll}
                        className="h-8 px-2 font-normal text-wafuu-sumi focus-visible:focus-ring-inset"
                    >
                        {t("viewer.search.clearAllButton")}
                    </Button>
                </div>
                <p className="truncate text-xs text-wafuu-sumi-light">
                    {t("viewer.search.immediateHint")}
                </p>
            </div>
            <RshogiGameFilterFields
                dateInputsKey={dateResetCount}
                layout="side"
                values={draft.values}
                effective={toFilterValues(committed)}
                eventOptions={eventOptions}
                dateInputs={dateInputsRef}
                dateError={dateErrorText(dateProblem)}
                onChange={handleDraftChange}
                onClear={(field) => handleClear([field])}
                onLeave={handleLeave}
                onDateKeyUp={() => setDateEditCount((count) => count + 1)}
                eventMeta={findRshogiEventMeta(events, draft.values.event)}
            />
        </form>
    );

    const filterSheet = (
        <div className="flex min-w-0 gap-2 landscape-phone:flex-1 landscape-phone:basis-72">
            <BottomSheet
                open={sheet.isOpen}
                onOpenChange={(isOpen) => {
                    setSheet({
                        isOpen,
                        conditionsKey,
                        // 閉じる動きの間に値が戻って見えないよう、捨てるのは次に開くとき。
                        values: isOpen ? toFilterValues(appliedConditions) : sheet.values,
                        dateProblem: null,
                    });
                }}
                title={t("viewer.search.openFiltersButton")}
                closeLabel={t("common.dismissButton")}
                trigger={
                    <RshogiGameFilterButton
                        conditions={appliedConditions}
                        eventOptions={eventOptions}
                        isOpen={sheet.isOpen}
                    />
                }
                footer={
                    <Button type="submit" form={sheetFormId} data-usage-action="viewer.search">
                        {t("viewer.search.applyFiltersButton")}
                    </Button>
                }
                onOpenAutoFocus={focusSheet}
                onCloseAutoFocus={(event) => {
                    if (!isSheetSubmittedRef.current) return;
                    isSheetSubmittedRef.current = false;
                    event.preventDefault();
                    resultsRef.current?.focus({ preventScroll: true });
                }}
            >
                <form
                    id={sheetFormId}
                    onSubmit={handleSheetSubmit}
                    noValidate
                    aria-label={t("viewer.search.formLabel")}
                    className="mx-auto flex max-w-xl flex-col gap-2 landscape-phone:grid landscape-phone:max-w-none landscape-phone:grid-cols-2 landscape-phone:gap-x-4"
                >
                    <RshogiGameFilterFields
                        dateInputsKey={dateResetCount}
                        layout="sheet"
                        values={sheet.values}
                        effective={sheet.values}
                        eventOptions={eventOptions}
                        dateInputs={dateInputsRef}
                        dateError={dateErrorText(sheet.dateProblem)}
                        onChange={(field, values) =>
                            setSheet({
                                ...sheet,
                                values,
                                dateProblem: field === "dates" ? null : sheet.dateProblem,
                            })
                        }
                        onClear={(field) => {
                            const emptied = FILTER_KEYS[field].map((key) => [key, ""]);
                            setSheet({
                                ...sheet,
                                values: { ...sheet.values, ...Object.fromEntries(emptied) },
                                dateProblem: field === "dates" ? null : sheet.dateProblem,
                            });
                            if (field === "dates") setDateResetCount((count) => count + 1);
                        }}
                        eventMeta={findRshogiEventMeta(events, sheet.values.event)}
                    />
                </form>
            </BottomSheet>
            <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!canClearAll}
                onClick={handleClearAll}
                className="h-auto w-14 shrink-0 whitespace-normal text-balance px-1 text-xs font-normal leading-4 text-wafuu-sumi"
            >
                {t("viewer.search.clearAllButton")}
            </Button>
        </div>
    );

    return (
        <div className="flex flex-1 flex-col gap-3 page-fill:min-h-0">
            {!onSelectLiveGame && <h2 className="sr-only">{t("viewer.search.heading")}</h2>}
            {(onSelectLiveGame || !isSideLayout) && (
                // 高さの無い画面では、条件の箱を切り替えと同じ行に置き、一覧を広く見せる。
                <div className="flex flex-col gap-3 landscape-phone:flex-row landscape-phone:flex-wrap landscape-phone:items-center">
                    {onSelectLiveGame && (
                        <div
                            className={cn(
                                "flex flex-wrap items-center justify-between gap-2 md:min-h-9",
                                isLive && "landscape-phone:flex-1",
                            )}
                        >
                            <ChoiceGroup
                                size="sm"
                                steadyWidth
                                value={isLive ? "live" : "finished"}
                                onChange={(value) => {
                                    if ((value === "live") === isLive) return;
                                    chosenLiveRef.current = value === "live" ? 1 : undefined;
                                    // 欄を離れて効かせた条件は、まだ search に届いていないことがある。
                                    const isArriving = draft.conditionsKey !== conditionsKey;
                                    onSearchChange(
                                        {
                                            ...(isArriving
                                                ? committed
                                                : pageDestination(appliedPage)),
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
                    )}
                    {!isLive && !isSideLayout && filterSheet}
                </div>
            )}

            {isLive ? (
                <RshogiCsaLiveGamesSection
                    live={liveGames}
                    returnFocus={returnFocus?.live ? returnFocus : undefined}
                    onSelectGame={onSelectLiveGame}
                />
            ) : (
                <div
                    className={cn(
                        "flex min-w-0 flex-1 page-fill:min-h-0",
                        isSideLayout ? "gap-6" : "flex-col",
                    )}
                >
                    {isSideLayout && sideFilters}
                    <section
                        ref={resultsRef}
                        tabIndex={-1}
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
                                        filteredEvent={shownEvent}
                                    />
                                </div>
                            ) : (
                                listNotice
                            )}
                        </ListFrame>
                    </section>
                </div>
            )}
        </div>
    );
}
