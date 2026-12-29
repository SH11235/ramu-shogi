import { useKifuKeyboardNavigation } from "@shogi/ui/components/shogi-match/hooks/useKifuKeyboardNavigation";
import { useEffect, useEffectEvent } from "react";
import type { TreeView } from "../tree/useTreeView";
import { backTarget, isBrowsing } from "../view";
import type { BookViewer } from "./context";
import { hasOpenDialog, isTyping } from "./keys";
import { PLIES_AT_ONCE, stepsOf } from "./steps";
import { usePointed } from "./usePointed";

interface Options {
    /** 次の手の欄の、行の順の手。 */
    rows: readonly string[];
    /** ツリーを出している間だけ渡す。上下のキーで、同じ局面の別の手へ移る。 */
    restOf?: TreeView["restOf"];
    /** 盤を差し替えている間は、手を送らない。 */
    disabled: boolean;
    onAnalysis: () => void;
    onHelp: () => void;
}

export function useBookKeys(
    viewer: BookViewer,
    { rows, restOf, disabled, onAnalysis, onHelp }: Options,
) {
    const { view, line, current, returnsToPlaced, actions, loading } = viewer;
    const first = line[0].ply;
    const steps = stepsOf(viewer);
    const pointed = usePointed();

    const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
        const { key } = event;
        const arrow = /^Arrow(Left|Right|Up|Down)$/.exec(key)?.[1];
        if (event.ctrlKey || event.altKey || event.metaKey) {
            // Alt + ← はブラウザの戻る。手送りに取らせない。
            if (arrow) event.stopImmediatePropagation();
            return;
        }
        if (event.defaultPrevented || isTyping(event) || hasOpenDialog()) return;
        // 押したボタンに残ったフォーカスは、キーを使うと枠が出て、選んであるように見える。
        if (arrow && pointed.current) (document.activeElement as HTMLElement | null)?.blur();
        const act = (action: () => void) => {
            event.preventDefault();
            action();
        };
        if (key === "?") return act(onHelp);
        if (key === "Escape" && view.panel !== "moves") return act(actions.closePanel);
        if (disabled) return;
        if (arrow && event.shiftKey) {
            const back = arrow === "Left" || arrow === "Up";
            return act(() => steps.by(back ? -PLIES_AT_ONCE : PLIES_AT_ONCE));
        }
        // キーで縦に送る欄へ入っていれば、上下はその欄を送る。
        const scrolls = () =>
            !pointed.current && (event.target as HTMLElement).closest("[data-kifu-scroll]");
        if (restOf && (arrow === "Up" || arrow === "Down") && !scrolls()) {
            const from = line[current.ply - first - 1];
            const rank = from?.moves.findIndex(({ usi }) => usi === current.move) ?? -1;
            const other = from?.moves[arrow === "Up" ? rank - 1 : rank + 1];
            return act(
                () =>
                    other &&
                    actions.choose(other.usi, from.ply, [], restOf(line, from.ply, other.usi)),
            );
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
        const returns = returnsToPlaced || backTarget(view) !== null;
        if ((key === "b" || key === "B") && returns) return act(actions.goBack);
    });
    // 手送りのフックより先に登録し、Shift と修飾キーの分を取る。
    useEffect(() => {
        const listener = (event: KeyboardEvent) => onKeyDown(event);
        document.addEventListener("keydown", listener);
        return () => document.removeEventListener("keydown", listener);
    }, []);

    useKifuKeyboardNavigation({
        onForward: () => steps.by(1),
        onBack: () => steps.by(-1),
        onToStart: steps.toStart,
        onToEnd: steps.toEnd,
        disabled,
        enableWheelNavigation: false,
    });
}
