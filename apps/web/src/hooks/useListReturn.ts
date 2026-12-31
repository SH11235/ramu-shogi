import { returnToListRow } from "@shogi/ui/components/list-scroll";
import { useLocation } from "@tanstack/react-router";
import { useRef, useState } from "react";

type SelectedRow = { entryKey: string; id: string; viewportTop: number };

const selections = new Map<number, SelectedRow>();

/**
 * 一覧の行を開いて履歴で戻ったとき、押した行を同じ高さに戻してフォーカスを移す。
 * 行を開くときに `remember` を呼び、`selectedId` の行の ref に `restore` を渡す。
 */
export function useListReturn() {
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
        returnToListRow(element, selection.viewportTop);
    }

    return { selectedId: selection?.id, remember, restore };
}
