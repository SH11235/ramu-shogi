import type { GameRecordSummary, ListGamesResponse } from "@shogi/api-contract";
import { useLocation } from "@tanstack/react-router";
import { useEffect, useEffectEvent, useRef, useState } from "react";

type Endpoint = "/api/games" | "/api/public/games";
interface GameListPage {
    games: GameRecordSummary[];
    nextCursor: string | null;
    needsAuth?: boolean;
}

const previousDepth = new Map<Endpoint, { key: string; pages: number }>();

export function useGameListPages(endpoint: Endpoint, firstPage: GameListPage) {
    const { pathname, state } = useLocation();
    const entryKey = state.__TSR_key;
    const [listPathname] = useState(pathname);
    const [page, setPage] = useState(firstPage);
    const [isLoadingMore, setLoading] = useState(false);
    const [loadFailed, setFailed] = useState(false);
    const request = useRef<AbortController | null>(null);
    const loadedPages = useRef(1);

    async function appendPages(cursor: string, count: number) {
        if (request.current) return;
        const controller = new AbortController();
        request.current = controller;
        setLoading(true);
        setFailed(false);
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
                    previousDepth.delete(endpoint);
                    setPage({ needsAuth: true, games: [], nextCursor: null });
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
                if (entryKey) {
                    const previous = previousDepth.get(endpoint);
                    const target = previous?.key === entryKey && nextCursor ? previous.pages : 1;
                    previousDepth.set(endpoint, {
                        key: entryKey,
                        pages: Math.max(target, loadedPages.current),
                    });
                }
            }
        } catch {
            if (!controller.signal.aborted) setFailed(true);
        } finally {
            if (request.current === controller) {
                request.current = null;
                setLoading(false);
            }
        }
    }
    const restorePages = useEffectEvent(() => {
        const previous = previousDepth.get(endpoint);
        if (firstPage.needsAuth) previousDepth.delete(endpoint);
        else if (entryKey && previous?.key === entryKey && firstPage.nextCursor)
            void appendPages(firstPage.nextCursor, previous.pages - 1);
    });

    useEffect(() => {
        setPage(firstPage);
        setFailed(false);
        setLoading(false);
        loadedPages.current = 1;
        restorePages();
        return () => {
            request.current?.abort();
            request.current = null;
        };
    }, [endpoint, firstPage]);

    // 一覧の切り替えは履歴の同じ場所を置き換え、キーだけが変わる。読んだページ数を新しいキーで持ち直す。
    // 行を開くと、一覧が消える前に行き先のキーに変わるので、この一覧の間だけ書く。
    useEffect(() => {
        if (entryKey && pathname === listPathname && loadedPages.current > 1)
            previousDepth.set(endpoint, { key: entryKey, pages: loadedPages.current });
    }, [endpoint, entryKey, pathname, listPathname]);

    return {
        ...page,
        isLoadingMore,
        loadFailed,
        handleLoadMore: () => page.nextCursor && appendPages(page.nextCursor, 1),
    };
}
