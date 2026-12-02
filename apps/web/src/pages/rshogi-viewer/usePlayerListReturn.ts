import { useLocation } from "@tanstack/react-router";
import { useRef, useState } from "react";

type List = "ranking" | "archive";
type SelectedRow = { entryKey: string; id: string; viewportTop: number };

const selections: Partial<Record<List, SelectedRow>> = {};

export function usePlayerListReturn(list: List) {
    const entryKey = useLocation().state.__TSR_key;
    const [selection] = useState(() => selections[list]);
    const restored = useRef(false);
    const selectedId = selection?.entryKey === entryKey ? selection?.id : undefined;

    function remember(id: string, element: HTMLElement) {
        if (entryKey)
            selections[list] = { entryKey, id, viewportTop: element.getBoundingClientRect().top };
    }

    function restore(element: HTMLElement | null) {
        if (!element || !selection || !selectedId || restored.current) return;
        restored.current = true;
        if (document.activeElement !== document.body) return;
        const delta = element.getBoundingClientRect().top - selection.viewportTop;
        if (delta !== 0) {
            window.scrollBy({ top: delta, behavior: "instant" });
        }
        element.focus();
    }

    return { selectedId, remember, restore };
}
