import { useKifuKeyboardNavigation } from "@shogi/ui/components/shogi-match/hooks/useKifuKeyboardNavigation";
import { useEffect, useEffectEvent } from "react";
import { isBrowsing, previousLine } from "../view";
import type { BookViewer } from "./context";
import { hasOpenDialog, isTyping } from "./keys";

/** 手送りの「10 手」と、Shift を押したときに進む手数。 */
export const PLIES_AT_ONCE = 10;

interface Options {
    /** 次の手の欄の、行の順の手。 */
    rows: readonly string[];
    /** 木を出している。上下のキーで、同じ局面の別の手へ移る。 */
    tree?: boolean;
    /** 盤を差し替えている間は、手を送らない。 */
    disabled: boolean;
    onAnalysis: () => void;
    onHelp: () => void;
}

export function useBookKeys(
    viewer: BookViewer,
    { rows, tree, disabled, onAnalysis, onHelp }: Options,
) {
    const { view, line, current, actions, loading } = viewer;
    const first = line[0].ply;
    const last = line[line.length - 1].ply;

    const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
        const { key } = event;
        const arrow = /^Arrow(Left|Right|Up|Down)$/.exec(key)?.[1];
        if (event.ctrlKey || event.altKey || event.metaKey) {
            // Alt + ← はブラウザの戻る。手送りに取らせない。
            if (arrow) event.stopImmediatePropagation();
            return;
        }
        if (event.defaultPrevented || isTyping(event) || hasOpenDialog()) return;
        const act = (action: () => void) => {
            event.preventDefault();
            action();
        };
        if (key === "?") return act(onHelp);
        if (key === "Escape" && view.panel !== "moves") {
            return act(() => actions.setPanel("moves"));
        }
        if (disabled) return;
        if (arrow && event.shiftKey) {
            const step = arrow === "Left" || arrow === "Up" ? -PLIES_AT_ONCE : PLIES_AT_ONCE;
            return act(() => actions.goTo(view.ply + step));
        }
        if (tree && (arrow === "Up" || arrow === "Down")) {
            const from = line[current.ply - first - 1];
            const rank = from?.moves.findIndex(({ usi }) => usi === current.move) ?? -1;
            const other = from?.moves[arrow === "Up" ? rank - 1 : rank + 1];
            return act(() => other && actions.choose(other.usi, from.ply));
        }
        if (/^[1-9]$/.test(key) && isBrowsing(view)) {
            const usi = loading ? undefined : rows[Number(key) - 1];
            if (usi) act(() => actions.choose(usi));
            return;
        }
        if (event.repeat) return;
        if (key === " " && !(event.target as HTMLElement).closest("button, a, [role=button]")) {
            return act(onAnalysis);
        }
        if (key === "f" || key === "F") return act(actions.flip);
        if ((key === "b" || key === "B") && previousLine(view).view !== view) {
            return act(actions.previousLine);
        }
    });
    // 手送りのフックより先に登録し、Shift と修飾キーの分を取る。
    useEffect(() => {
        const listener = (event: KeyboardEvent) => onKeyDown(event);
        document.addEventListener("keydown", listener);
        return () => document.removeEventListener("keydown", listener);
    }, []);

    useKifuKeyboardNavigation({
        onForward: () => actions.goTo(view.ply + 1),
        onBack: () => actions.goTo(view.ply - 1),
        onToStart: () => actions.goTo(first),
        onToEnd: () => actions.goTo(last),
        disabled,
        enableWheelNavigation: false,
    });
}
