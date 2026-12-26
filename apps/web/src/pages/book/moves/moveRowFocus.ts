import type { KeyboardEvent } from "react";

/** 候補手の行と、検討の行。 */
const ROWS = "[data-book-candidate], [data-analysis-row]";

/** 欄の中の ↑ ↓ は、手を送らずに行を移る。 */
export function moveRowFocus(event: KeyboardEvent<HTMLElement>) {
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (step === 0 || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return;
    const buttons = [...event.currentTarget.querySelectorAll<HTMLElement>(ROWS)];
    const index = buttons.indexOf(event.target as HTMLElement);
    if (index < 0) return;
    event.preventDefault();
    buttons[index + step]?.focus();
}
