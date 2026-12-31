import type { RefObject } from "react";
import { useEffect, useEffectEvent } from "react";

/**
 * 棋譜の一覧で、いま見ている手（`aria-current="true"` の行）が見える位置へ、一覧の中だけを送る。
 * 開いたとき・見ている手や手数・一覧の高さが変わったときに働く。開始局面には指し手の行がないので、先頭に戻す。
 *
 * scrollIntoView は、一覧が画面の下にはみ出しているとページごと送って盤を隠すので使わない。
 */
export function useFollowCurrentMove(
    listRef: RefObject<HTMLElement | null>,
    {
        currentPly,
        moveCount,
        headerHeight = 0,
    }: {
        currentPly: number;
        moveCount: number;
        /** 一覧の上に留めた見出しに隠れる高さ（px） */
        headerHeight?: number;
    },
): void {
    const showCurrent = () => {
        const list = listRef.current;
        if (!list || moveCount === 0) return;
        const current =
            currentPly === 0 ? null : list.querySelector<HTMLElement>('[aria-current="true"]');
        if (current) {
            const { top, bottom, width } = list.getBoundingClientRect();
            const row = current.getBoundingClientRect();
            // シートの中の一覧は、開く動きで縮んでいる間に測ることがある。送る量は縮む前の px で要る
            const scale = list.offsetWidth > 0 ? width / list.offsetWidth : 1;
            const above = (row.top - top) / scale - headerHeight;
            const below = (row.bottom - bottom) / scale;
            if (above < 0) list.scrollTop += above;
            else if (below > 0) list.scrollTop += Math.ceil(below);
        } else {
            list.scrollTop = 0;
        }
    };
    const onChange = useEffectEvent(showCurrent);
    // biome-ignore lint/correctness/useExhaustiveDependencies: 見ている手か手数が変わったときに送り直す
    useEffect(() => onChange(), [currentPly, moveCount, headerHeight]);

    // 終局で上の欄が替わると一覧の高さも変わる。手が進まなくても、見ている手を外に出したままにしない。
    const isEmpty = moveCount === 0;
    useEffect(() => {
        const list = listRef.current;
        if (!list || isEmpty || typeof ResizeObserver === "undefined") return;
        const observer = new ResizeObserver(() => onChange());
        observer.observe(list);
        return () => observer.disconnect();
    }, [listRef, isEmpty]);
}
