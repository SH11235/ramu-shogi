import type { RshogiLiveGameListPage, RshogiLiveGameSummary } from "@shogi/match-client";
import { fetchRshogiLiveGameList } from "@shogi/match-client";
import { useEffect, useEffectEvent, useRef, useState } from "react";

/** 一覧 fetch の 1 ページ件数。 */
const PAGE_LIMIT = 50;
// サーバの edge cache TTL (60 秒) に合わせて自動再取得する。それより短くしても
// stale cache が返るだけで新鮮なデータは得られないため 60 秒固定。
const AUTO_REFRESH_MS = 60_000;

interface UseRshogiLiveGameListOptions {
    /** 進行中の対局を出さない画面では取得しない。 */
    enabled: boolean;
    /** 一覧を見ている間か。取り直しで消えた対局の行を残し、行の並びを変えない。 */
    isShown: boolean;
    /** 前に見ていた一覧。先頭を取り直す間もこの行を出し、足した続きも残す。 */
    initial?: RshogiLiveGameListSnapshot;
    /** 一覧が変わったとき。戻ったときに `initial` で渡し直すための控え。 */
    onChange?: (snapshot: RshogiLiveGameListSnapshot) => void;
}

interface LiveRows {
    /** 最後に取得できた進行中の対局（先頭ページ + `loadMore` で足した分）。 */
    current: RshogiLiveGameSummary[];
    /** 一覧に出す行。見ている間に終局した対局も残す。 */
    rows: RshogiLiveGameSummary[];
    endedIds: ReadonlySet<string>;
}

export interface RshogiLiveGameListSnapshot {
    list: LiveRows;
    nextCursor?: string;
}

interface UseRshogiLiveGameListReturn {
    /** 一覧に出す行。 */
    games: RshogiLiveGameSummary[];
    /** 一覧を見ている間に進行中でなくなった行。 */
    endedIds: ReadonlySet<string>;
    /** 進行中の対局の数。1 度も取得できていなければ null。 */
    count: number | null;
    /** 初回 / 再取得 / ページ追加読み込み中フラグ。 */
    isLoading: boolean;
    /** 直近の取得が失敗したか。`refresh` は先頭からの取り直し、`more` は続きの読み込み。 */
    failure: "refresh" | "more" | null;
    /** 次ページが存在するか。 */
    hasMore: boolean;
    /** 先頭から取り直す (自動更新タイマーもリセットされる)。 */
    refresh: () => void;
    /** 次ページを末尾に追記する。 */
    loadMore: () => Promise<void>;
}

const EMPTY_ROWS: LiveRows = { current: [], rows: [], endedIds: new Set() };

const freshRows = (games: RshogiLiveGameSummary[]): LiveRows => ({
    current: games,
    rows: games,
    endedIds: new Set(),
});

/** 先頭から、`wanted` 局に届くまで続きも取り直す。続きの行の終局と、次に読む場所を合わせるため。 */
async function fetchFromFirst(
    wanted: number,
    options: { baseUrl: string | undefined; signal: AbortSignal },
): Promise<RshogiLiveGameListPage> {
    const games = new Map<string, RshogiLiveGameSummary>();
    let cursor: string | undefined;
    for (;;) {
        const page = await fetchRshogiLiveGameList({ ...options, cursor, limit: PAGE_LIMIT });
        const known = games.size;
        for (const game of page.liveGames) games.set(game.gameId, game);
        cursor = page.nextCursor;
        if (!cursor || games.size >= wanted || games.size === known || options.signal.aborted)
            return { liveGames: [...games.values()], nextCursor: cursor };
    }
}

/** 出している行の順を変えずに、取り直した一覧を重ねる。 */
function keepRowOrder(
    previous: LiveRows,
    { liveGames, nextCursor }: RshogiLiveGameListPage,
): LiveRows {
    const latest = new Map(liveGames.map((game) => [game.gameId, game]));
    const oldest = liveGames.at(-1)?.startedAtMs;
    const endedIds = new Set(previous.endedIds);
    for (const { gameId, startedAtMs } of previous.rows) {
        if (latest.has(gameId)) endedIds.delete(gameId);
        // 開始の新しい順に返るので、続きのページにあるかもしれない古い対局は終局と決めない。
        else if (
            nextCursor === undefined ||
            (startedAtMs !== undefined && oldest !== undefined && startedAtMs > oldest)
        )
            endedIds.add(gameId);
    }
    const shown = new Set(previous.rows.map((game) => game.gameId));
    return {
        current: liveGames,
        rows: [
            ...previous.rows.map((game) => latest.get(game.gameId) ?? game),
            ...liveGames.filter((game) => !shown.has(game.gameId)),
        ],
        endedIds,
    };
}

function appendRows(previous: LiveRows, games: RshogiLiveGameSummary[]): LiveRows {
    const appendNew = (list: RshogiLiveGameSummary[]): RshogiLiveGameSummary[] => {
        const known = new Set(list.map((game) => game.gameId));
        return [...list, ...games.filter((game) => !known.has(game.gameId))];
    };
    return {
        current: appendNew(previous.current),
        rows: appendNew(previous.rows),
        endedIds: previous.endedIds,
    };
}

/**
 * rshogi 進行中対局一覧の取得・自動更新・ページングを担う共有フック（Web と Desktop の棋譜の一覧で使う）。
 *
 * - マウント時に先頭ページを取得し、60 秒ごと (サーバ edge cache TTL に一致) に
 *   自動で取り直す。`loadMore` で続きを足していれば、その局数まで取り直す
 * - 一覧を見ている間は、押し間違えないよう行の並びを変えない。終局した対局は `endedIds` に入れて行を残し、
 *   新しい対局は末尾に足す。次に一覧を開いたときに詰める
 * - `refresh()` で取り直し + 自動更新タイマーのリセット
 * - `loadMore()` で `next_cursor` を辿って末尾に追記
 * - アンマウント時は初回/自動更新・`loadMore` の in-flight リクエストをともに
 *   abort し、アンマウント後の state 更新を残さない
 */
export function useRshogiLiveGameList(
    apiBaseUrl: string | undefined,
    { enabled, isShown, initial, onChange }: UseRshogiLiveGameListOptions,
): UseRshogiLiveGameListReturn {
    const [list, setList] = useState<LiveRows>(() => {
        if (!initial) return EMPTY_ROWS;
        return isShown ? initial.list : freshRows(initial.list.current);
    });
    const [isFetched, setIsFetched] = useState(initial !== undefined);
    const [nextCursor, setNextCursor] = useState(initial?.nextCursor);
    const [isLoading, setIsLoading] = useState<boolean>(true);
    const [failure, setFailure] = useState<"refresh" | "more" | null>(null);
    // 手動更新のたびに増やして effect を再実行させる (先頭ページ取り直し +
    // 自動更新タイマーのリセットを一括処理)。
    const [refreshNonce, setRefreshNonce] = useState<number>(0);
    /** `loadMore` の in-flight リクエスト。アンマウント/refresh 時に abort する。 */
    const loadMoreControllerRef = useRef<AbortController | null>(null);

    const [wasShown, setWasShown] = useState(isShown);
    if (wasShown !== isShown) {
        setWasShown(isShown);
        setList(freshRows(list.current));
    }
    const isShownRef = useRef(isShown);
    useEffect(() => {
        isShownRef.current = isShown;
    }, [isShown]);

    const reportChange = useEffectEvent((snapshot: RshogiLiveGameListSnapshot) =>
        onChange?.(snapshot),
    );
    useEffect(() => {
        if (isFetched) reportChange({ list, nextCursor });
    }, [isFetched, list, nextCursor]);

    const loadedCount = useEffectEvent(() => list.current.length);

    // 初回ロード + 60 秒ごとの自動更新。手動更新 (refreshNonce 変化) でも再実行する。
    // biome-ignore lint/correctness/useExhaustiveDependencies: refreshNonce は手動更新の再取得トリガー。effect 本体では読まないが、依存に含めることで再実行させる。
    useEffect(() => {
        if (!enabled) return;
        /** 答えを待っている取り直し。始めた順に並ぶ。 */
        let waiting: AbortController[] = [];
        const cancelLoadMore = (): void => {
            loadMoreControllerRef.current?.abort();
            loadMoreControllerRef.current = null;
        };
        /** 答えが届いた取り直しより前に始めたものを捨てる。古い答えで新しい一覧を戻さないため。 */
        const settle = (controller: AbortController): void => {
            const index = waiting.indexOf(controller);
            for (const older of waiting.slice(0, index)) older.abort();
            waiting = waiting.slice(index + 1);
        };
        const load = async (): Promise<void> => {
            // 取り直す一覧には、古いカーソルで取得中のページを混ぜない。
            cancelLoadMore();
            const controller = new AbortController();
            waiting.push(controller);
            setIsLoading(true);
            try {
                const page = await fetchFromFirst(loadedCount(), {
                    baseUrl: apiBaseUrl,
                    signal: controller.signal,
                });
                if (controller.signal.aborted) return;
                settle(controller);
                setList((previous) =>
                    isShownRef.current ? keepRowOrder(previous, page) : freshRows(page.liveGames),
                );
                setNextCursor(page.nextCursor);
                setIsFetched(true);
                setFailure(null);
            } catch (error) {
                if (controller.signal.aborted) return;
                settle(controller);
                console.error("進行中対局一覧の取得に失敗", error);
                if (waiting.length === 0) setFailure("refresh");
            } finally {
                if (!controller.signal.aborted && waiting.length === 0) setIsLoading(false);
            }
        };
        void load();
        const intervalId = setInterval(() => {
            void load();
        }, AUTO_REFRESH_MS);
        return () => {
            for (const controller of waiting) controller.abort();
            clearInterval(intervalId);
            cancelLoadMore();
        };
    }, [apiBaseUrl, enabled, refreshNonce]);

    const loadMore = async (): Promise<void> => {
        if (!nextCursor || isLoading) return;
        const controller = new AbortController();
        loadMoreControllerRef.current = controller;
        setIsLoading(true);
        try {
            const page = await fetchRshogiLiveGameList({
                baseUrl: apiBaseUrl,
                cursor: nextCursor,
                limit: PAGE_LIMIT,
                signal: controller.signal,
            });
            if (controller.signal.aborted) return;
            setList((previous) => appendRows(previous, page.liveGames));
            setNextCursor(page.nextCursor);
            setFailure(null);
        } catch (error) {
            if (controller.signal.aborted) return;
            console.error("進行中対局一覧の続きの取得に失敗", error);
            setFailure("more");
        } finally {
            if (!controller.signal.aborted) setIsLoading(false);
            if (loadMoreControllerRef.current === controller) {
                loadMoreControllerRef.current = null;
            }
        }
    };

    const refresh = (): void => {
        setRefreshNonce((n) => n + 1);
    };

    return {
        games: list.rows,
        endedIds: list.endedIds,
        count: isFetched ? list.current.length : null,
        isLoading,
        failure,
        hasMore: nextCursor !== undefined,
        refresh,
        loadMore,
    };
}
