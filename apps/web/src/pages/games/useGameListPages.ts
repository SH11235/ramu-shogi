import type { GameRecordSummary, ListGamesResponse } from "@shogi/api-contract";
import { useLocation } from "@tanstack/react-router";
import { useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { normalizePath } from "../../seo/route-meta";

type Endpoint = "/api/games" | "/api/public/games";
interface GameListPage {
    games: GameRecordSummary[];
    nextCursor: string | null;
    needsAuth?: boolean;
}

/** 続きを読めなかった理由。`expired` はログインが切れていて、読み直すにはログインが要る。 */
export type LoadMoreFailure = "failed" | "expired";

/** 続きを何ページ読んだかを、履歴の場所ごとに覚える。 */
const previousDepth = new Map<number, { entryKey: string; pages: number }>();

export function useGameListPages(endpoint: Endpoint, firstPage: GameListPage) {
    const { pathname: currentPathname, state } = useLocation();
    // 切り替えると、末尾の / などを落とした URL に変わる。
    const pathname = normalizePath(currentPathname);
    const { __TSR_key: entryKey, __TSR_index: index } = state;
    const [listPathname] = useState(pathname);
    const [source, setSource] = useState(firstPage);
    const [page, setPage] = useState(firstPage);
    const [isLoadingMore, setLoading] = useState(false);
    const [failure, setFailure] = useState<LoadMoreFailure | null>(null);
    const request = useRef<AbortController | null>(null);
    const loadedPages = useRef(1);
    /** この一覧の履歴の場所。読んでいる間に変わるので、書く時点の値を引く。 */
    const entry = useRef({ entryKey, index });
    // 描画の中で入れ替え、前の最初のページの行を 1 度も出さない。
    if (source !== firstPage) {
        setSource(firstPage);
        setPage(firstPage);
        setFailure(null);
        setLoading(false);
    }

    function depthToRestore(): number {
        const saved = previousDepth.get(entry.current.index);
        return saved && saved.entryKey === entry.current.entryKey ? saved.pages : 1;
    }

    async function appendPages(cursor: string, count: number) {
        if (request.current) return;
        const controller = new AbortController();
        request.current = controller;
        setLoading(true);
        setFailure(null);
        try {
            let nextCursor: string | null = cursor;
            for (let n = 0; n < count && nextCursor; n++) {
                const params = new URLSearchParams({ cursor: nextCursor });
                const response = await fetch(`${endpoint}?${params}`, {
                    credentials: "same-origin",
                    signal: controller.signal,
                });
                if (controller.signal.aborted) return;
                if (endpoint === "/api/games" && response.status === 401) {
                    // 見ていた棋譜は残し、続きが読めない理由だけを出す。
                    setFailure("expired");
                    return;
                }
                if (!response.ok) throw new Error(`HTTP ${response.status}`);
                const payload = (await response.json()) as ListGamesResponse;
                if (controller.signal.aborted) return;
                setPage((current) => ({
                    games: [...current.games, ...payload.games],
                    nextCursor: payload.nextCursor,
                }));
                nextCursor = payload.nextCursor;
                loadedPages.current += 1;
                const current = entry.current;
                if (current.entryKey) {
                    previousDepth.set(current.index, {
                        entryKey: current.entryKey,
                        pages: Math.max(nextCursor ? depthToRestore() : 1, loadedPages.current),
                    });
                }
            }
        } catch {
            if (!controller.signal.aborted) setFailure("failed");
        } finally {
            if (request.current === controller) {
                request.current = null;
                setLoading(false);
            }
        }
    }
    const restorePages = useEffectEvent(() => {
        if (firstPage.needsAuth) previousDepth.delete(entry.current.index);
        else if (firstPage.nextCursor && depthToRestore() > 1)
            void appendPages(firstPage.nextCursor, depthToRestore() - 1);
    });

    // 一覧の切り替えは履歴の同じ場所を置き換え、キーだけが変わる。読んだページ数を新しいキーで持ち直す。
    // 行を開くと、一覧が消える前に行き先のキーに変わるので、この一覧の間だけ書く。
    useLayoutEffect(() => {
        const previous = entry.current;
        if (!entryKey || pathname !== listPathname || previous.entryKey === entryKey) return;
        entry.current = { entryKey, index };
        const saved = previousDepth.get(previous.index);
        if (saved && saved.entryKey === previous.entryKey)
            previousDepth.set(index, { entryKey, pages: saved.pages });
    }, [entryKey, index, pathname, listPathname]);

    // 前の一覧の読み込みは、新しい一覧を画面に出す前に打ち切る。出した後では、すぐに押された「もっと見る」まで
    // 打ち切り、読み込み中のまま戻らない。
    useLayoutEffect(() => {
        loadedPages.current = 1;
        restorePages();
        return () => {
            request.current?.abort();
            request.current = null;
        };
    }, [endpoint, firstPage]);

    return {
        ...page,
        isLoadingMore,
        failure,
        // 戻ったときの読み直しが途中で失敗していたら、押し直しで前に読んだところまで読む。
        handleLoadMore: () =>
            page.nextCursor &&
            appendPages(page.nextCursor, Math.max(1, depthToRestore() - loadedPages.current)),
    };
}
