import { type RefObject, useLayoutEffect, useRef } from "react";

/** 最後に押した位置へ戻した行。ページの入れ替わりで先頭へ送り直さないために覚える。 */
let returnedRow: HTMLElement | null = null;

/** 行を送っている欄。欄の中だけを送る大きさの画面でなければ null（ページを送る）。 */
function findListScroller(row: HTMLElement): HTMLElement | null {
    for (
        let parent = row.parentElement;
        parent && parent !== document.body;
        parent = parent.parentElement
    ) {
        if (/^(auto|scroll)$/.test(getComputedStyle(parent).overflowY)) return parent;
    }
    return null;
}

/** 一覧の見えている範囲で、いちばん上にある行。 */
export function findTopListRow(rows: readonly HTMLElement[]): HTMLElement | undefined {
    if (rows.length === 0) return undefined;
    const top = findListScroller(rows[0])?.getBoundingClientRect().top ?? 0;
    return rows.find((row) => row.getBoundingClientRect().top >= top);
}

/** 開いた行を、押したときの画面上の高さ (`viewportTop`) に戻してフォーカスを移す。 */
export function returnToListRow(row: HTMLElement, viewportTop: number): void {
    const scroller = findListScroller(row);
    const area = scroller?.getBoundingClientRect() ?? { top: 0, bottom: window.innerHeight };
    const rect = row.getBoundingClientRect();
    const top = Math.max(area.top, Math.min(viewportTop, area.bottom - rect.height));
    const delta = rect.top - top;
    if (delta !== 0) (scroller ?? window).scrollBy({ top: delta, behavior: "instant" });
    // ブラウザーに見える位置まで送らせると、合わせた高さからずれる。
    row.focus({ preventScroll: true });
    returnedRow = row;
}

/** ページを移った後に、一覧を先頭から見せる。欄を送る大きさでもページを送る大きさでも使う。 */
export function showListTop(list: HTMLElement | null): void {
    if (list) list.scrollTop = 0;
    if (window.scrollY > 0) window.scrollTo({ top: 0, behavior: "instant" });
}

/**
 * 出している内容（`shownKey`。条件とページ）が替わったら、一覧を先頭から見せる。最初に出したときと、開いた行へ
 * 戻したときは、その位置を保つ。
 */
export function useListTopOnChange(
    listRef: RefObject<HTMLElement | null>,
    shownKey: string | null,
): void {
    const previousKey = useRef(shownKey);
    useLayoutEffect(() => {
        if (shownKey === null || shownKey === previousKey.current) return;
        const isFirst = previousKey.current === null;
        previousKey.current = shownKey;
        const list = listRef.current;
        const isReturned =
            returnedRow !== null &&
            returnedRow === document.activeElement &&
            list?.contains(returnedRow);
        if (!isFirst && !isReturned) showListTop(list);
    }, [listRef, shownKey]);
}
