import { useEffect, useLayoutEffect, useRef } from "react";
import { usePointed } from "../viewer/usePointed";

/**
 * 手を選ぶと、押した行は無くなる。キーボードで続けて選べるように、新しい候補手の先頭
 * (無ければ見出し) へフォーカスを移す。返すものを、候補手の欄を囲む要素に付ける。
 */
export function useKeepFocus() {
    const box = useRef<HTMLDivElement>(null);
    const byKey = useRef(false);
    const focused = useRef<Element | null>(null);
    const pointed = usePointed();
    useEffect(() => {
        const isInside = (target: EventTarget | null) =>
            box.current?.contains(target as Node) ?? false;
        const onKey = ({ target }: KeyboardEvent) => {
            byKey.current = isInside(target) && !pointed.current;
        };
        const onPointer = () => {
            byKey.current = false;
        };
        const onFocus = ({ target }: FocusEvent) => {
            focused.current = isInside(target) ? (target as Element) : null;
        };
        document.addEventListener("keydown", onKey, true);
        document.addEventListener("pointerdown", onPointer, true);
        document.addEventListener("focusin", onFocus);
        return () => {
            document.removeEventListener("keydown", onKey, true);
            document.removeEventListener("pointerdown", onPointer, true);
            document.removeEventListener("focusin", onFocus);
        };
    }, []);
    useLayoutEffect(() => {
        if (!byKey.current || document.activeElement !== document.body) return;
        // Tab で離れる途中も、フォーカスはどこにも無い。そこで描き直しても、離れた行へ引き戻さない。
        if (!focused.current || focused.current.isConnected) return;
        const next =
            box.current?.querySelector<HTMLElement>("[data-book-row] [data-book-candidate]") ??
            box.current?.querySelector("h2");
        next?.focus({ preventScroll: true });
    });
    return box;
}
