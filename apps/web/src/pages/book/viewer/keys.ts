/** 開いているダイアログ。その間、画面全体のキーは使わない。 */
export const hasOpenDialog = () =>
    document.querySelector(
        '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]',
    ) !== null;

/** 文字を入れている所か、変換の途中。評価値の線 (range) は、文字の入力ではない。 */
export const isTyping = ({ target, isComposing }: KeyboardEvent) =>
    isComposing ||
    (target instanceof HTMLElement &&
        (target.isContentEditable || target.matches("input:not([type=range]), textarea, select")));
