/** 次の手の欄の見出しに付ける印。 */
export const MOVES_TITLE = { "data-moves-title": "" };

/** 開いた局面の次の手の欄へ、フォーカスを移す。 */
export const focusMoves = () =>
    document.querySelector<HTMLElement>("[data-moves-title]")?.focus({ preventScroll: true });
