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
}

/** ページを移った後に、一覧を先頭から見せる。欄を送る大きさでもページを送る大きさでも使う。 */
export function showListTop(list: HTMLElement | null): void {
    if (list) list.scrollTop = 0;
    if (window.scrollY > 0) window.scrollTo({ top: 0, behavior: "instant" });
}
