import { useEffect, useEffectEvent } from "react";

/** Ctrl+Z（⌘Z）で、盤の編集を 1 つ元に戻す。戻す編集が無ければ null を渡す。 */
export function useUndoKey(undo: (() => void) | null): void {
    const undoByKey = useEffectEvent((event: KeyboardEvent) => {
        if (event.key.toLowerCase() !== "z" || !(event.ctrlKey || event.metaKey)) return;
        if (event.shiftKey || event.altKey || event.isComposing) return;
        if ((event.target as Element).closest?.("input, textarea, [contenteditable]")) return;
        event.preventDefault();
        undo?.();
    });
    useEffect(() => {
        window.addEventListener("keydown", undoByKey);
        return () => window.removeEventListener("keydown", undoByKey);
    }, []);
}
