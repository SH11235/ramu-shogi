import { useLocation } from "@tanstack/react-router";
import { useRef, useState } from "react";

type SelectedRow = { entryKey: string; id: string; viewportTop: number };

const selections = new Map<number, SelectedRow>();

export function usePlayerListReturn() {
    const { __TSR_key: entryKey, __TSR_index: index } = useLocation().state;
    function readEntry() {
        const saved = selections.get(index);
        return { entryKey, selection: saved?.entryKey === entryKey ? saved : undefined };
    }
    const [entry, setEntry] = useState(readEntry);
    if (entry.entryKey !== entryKey) setEntry(readEntry());
    const { selection } = entry;
    const restored = useRef<{ entry: typeof entry; element: HTMLElement } | undefined>(undefined);

    function remember(id: string, element: HTMLElement) {
        if (entryKey)
            selections.set(index, {
                entryKey,
                id,
                viewportTop: element.getBoundingClientRect().top,
            });
    }

    function restore(element: HTMLElement | null) {
        if (!element || !selection || restored.current?.entry === entry) return;
        const previous = restored.current?.element;
        restored.current = { entry, element };
        if (document.activeElement !== document.body && document.activeElement !== previous) return;
        const rect = element.getBoundingClientRect();
        const maxTop = Math.max(0, window.innerHeight - rect.height);
        const delta = rect.top - Math.max(0, Math.min(selection.viewportTop, maxTop));
        if (delta !== 0) {
            window.scrollBy({ top: delta, behavior: "instant" });
        }
        element.focus({ preventScroll: true });
    }

    return { selectedId: selection?.id, remember, restore };
}
