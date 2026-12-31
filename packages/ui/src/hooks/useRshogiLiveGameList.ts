import type { RshogiLiveGameListPage, RshogiLiveGameSummary } from "@shogi/match-client";
import { fetchRshogiLiveGameList } from "@shogi/match-client";
import { useEffect, useRef, useState } from "react";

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
}

interface LiveRows {
    /** 最後に取得できた進行中の対局（先頭ページ + `loadMore` で足した分）。 */
    current: RshogiLiveGameSummary[];
    /** 一覧に出す行。見ている間に終局した対局も残す。 */
    rows: RshogiLiveGameSummary[];
    endedIds: ReadonlySet<string>;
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
    /** 先頭ページから取り直す (自動更新タイマーもリセットされる)。 */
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

/** 出している行の順を変えずに、取り直した先頭ページを重ねる。 */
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
 *   自動で先頭ページを取り直す
 * - 一覧を見ている間は、押し間違えないよう行の並びを変えない。終局した対局は `endedIds` に入れて行を残し、
 *   新しい対局は末尾に足す。次に一覧を開いたときに詰める
 * - `refresh()` で先頭ページ取り直し + 自動更新タイマーのリセット
 * - `loadMore()` で `next_cursor` を辿って末尾に追記
 * - アンマウント時は初回/自動更新・`loadMore` の in-flight リクエストをともに
 *   abort し、アンマウント後の state 更新を残さない
 */
export function useRshogiLiveGameList(
    apiBaseUrl: string | undefined,
    { enabled, isShown }: UseRshogiLiveGameListOptions,
): UseRshogiLiveGameListReturn {
    const [list, setList] = useState<LiveRows>(EMPTY_ROWS);
    const [isFetched, setIsFetched] = useState(false);
    const [nextCursor, setNextCursor] = useState<string | undefined>(undefined);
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

    // 初回ロード + 60 秒ごとの自動更新。手動更新 (refreshNonce 変化) でも再実行する。
    // biome-ignore lint/correctness/useExhaustiveDependencies: refreshNonce は手動更新の再取得トリガー。effect 本体では読まないが、依存に含めることで再実行させる。
    useEffect(() => {
        if (!enabled) return;
        const controller = new AbortController();
        const cancelLoadMore = (): void => {
            loadMoreControllerRef.current?.abort();
            loadMoreControllerRef.current = null;
        };
        const loadFirstPage = async (): Promise<void> => {
            // 新しい先頭ページには、古いカーソルで取得中のページを混ぜない。
            cancelLoadMore();
            setIsLoading(true);
            try {
                const page = await fetchRshogiLiveGameList({
                    baseUrl: apiBaseUrl,
                    limit: PAGE_LIMIT,
                    signal: controller.signal,
                });
                if (controller.signal.aborted) return;
                setList((previous) =>
                    isShownRef.current ? keepRowOrder(previous, page) : freshRows(page.liveGames),
                );
                setNextCursor(page.nextCursor);
                setIsFetched(true);
                setFailure(null);
            } catch (error) {
                if (controller.signal.aborted) return;
                console.error("進行中対局一覧の取得に失敗", error);
                setFailure("refresh");
            } finally {
                if (!controller.signal.aborted) setIsLoading(false);
            }
        };
        void loadFirstPage();
        const intervalId = setInterval(() => {
            void loadFirstPage();
        }, AUTO_REFRESH_MS);
        return () => {
            controller.abort();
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
