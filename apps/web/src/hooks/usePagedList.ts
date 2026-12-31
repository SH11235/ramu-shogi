import { useRouter } from "@tanstack/react-router";
import { useEffect, useEffectEvent, useRef, useState } from "react";

interface PagedListOptions<T> {
    /** 何の一覧か。変わったら、出している一覧を捨てて取り直す。 */
    listId: string;
    /** URL のページ。 */
    page: number;
    load: (page: number, signal: AbortSignal) => Promise<T>;
    /** URL のページを変える。`replace` なら履歴の同じ場所を置き換える。 */
    openPage: (page: number, replace: boolean) => void;
}

/**
 * 前後のページへ移る一覧。押したページは、出せてから URL に入れる。
 *
 * 取得を待つ間も失敗した後も、URL は出しているページを指す。残った行を開いて戻れ、失敗と再試行を繰り返しても
 * 「戻る」で通る場所が増えない。
 */
export function usePagedList<T extends { page: number; pageSize: number; totalCount: number }>({
    listId,
    page,
    load,
    openPage,
}: PagedListOptions<T>) {
    const router = useRouter();
    const [list, setList] = useState<T | null>(null);
    /** 取りに行くページ。`urlPage` と違えば、まだ URL に入れていない。 */
    const [request, setRequest] = useState({ listId, urlPage: page, page });
    const [isLoading, setIsLoading] = useState(true);
    const [failure, setFailure] = useState<{ page: number; error: unknown } | null>(null);
    /** 取りに行ったら総数が減って無くなっていたページ。出している一覧も古いので、同じページでも取り直す。 */
    const missingPageRef = useRef<number | null>(null);
    // 前の一覧の行を 1 度も出さないよう、描画の中で捨てる。
    if (request.listId !== listId || request.urlPage !== page) {
        setRequest({ listId, urlPage: page, page });
        if (request.listId !== listId) setList(null);
    }

    const shownPage = useEffectEvent(() => list?.page);
    const loadPage = useEffectEvent(load);
    const changeUrl = useEffectEvent(openPage);

    useEffect(() => {
        const { urlPage, page: requestedPage } = request;
        if (shownPage() === requestedPage && missingPageRef.current === null) {
            setIsLoading(false);
            return;
        }
        const { pathname } = router.latestLocation;
        const controller = new AbortController();
        // 応答は、行を開き始めた後にも届く。開くのを取り消さない。
        const isLeft = (): boolean =>
            controller.signal.aborted || router.latestLocation.pathname !== pathname;
        setIsLoading(true);
        setFailure(null);
        void loadPage(requestedPage, controller.signal)
            .then((response) => {
                if (isLeft()) return;
                const lastPage = Math.max(1, Math.ceil(response.totalCount / response.pageSize));
                if (requestedPage > lastPage) {
                    missingPageRef.current = requestedPage;
                    if (requestedPage === urlPage) changeUrl(lastPage, true);
                    else setRequest((current) => ({ ...current, page: lastPage }));
                    return;
                }
                missingPageRef.current = null;
                setList(response);
                if (requestedPage !== urlPage) changeUrl(requestedPage, false);
            })
            .catch((error: unknown) => {
                if (controller.signal.aborted) return;
                console.error("一覧のページの取得に失敗", error);
                const shown = shownPage();
                // 出しているページの取り直しの失敗は、押したページの失敗として出す（その向きのボタンが再試行になる）。
                const failedPage =
                    shown === requestedPage && missingPageRef.current !== null
                        ? missingPageRef.current
                        : requestedPage;
                setFailure({ page: failedPage, error });
                // 履歴や URL で移ったページを出せなかったときは、URL を出したままのページに合わせる。
                if (
                    shown !== undefined &&
                    shown !== requestedPage &&
                    requestedPage === urlPage &&
                    !isLeft()
                )
                    changeUrl(shown, true);
            })
            .finally(() => {
                if (!controller.signal.aborted) setIsLoading(false);
            });
        return () => controller.abort();
    }, [request, router]);

    return {
        list,
        isLoading,
        loadingPage: request.page,
        failure,
        requestPage: (nextPage: number) => setRequest({ listId, urlPage: page, page: nextPage }),
    };
}
