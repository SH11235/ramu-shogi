import { useEffect, useLayoutEffect, useRef } from "react";
import { usePointed } from "../viewer/usePointed";

/**
 * 手を選ぶと、押した行は無くなる。キーボードで続けて選べるように、新しい候補手の先頭
 * (無ければ見出し) へフォーカスを移す。返すものを、候補手の欄を囲む要素に付ける。
 */
export function useKeepFocus() {
    const box = useRef<HTMLDivElement>(null);
    const byKey = useRef(false);
    const pointed = usePointed();
    useEffect(() => {
        const onKey = ({ target }: KeyboardEvent) => {
            const inside = box.current?.contains(target as Node) ?? false;
            byKey.current = inside && !pointed.current;
        };
        const onPointer = () => {
            byKey.current = false;
        };
        document.addEventListener("keydown", onKey, true);
        document.addEventListener("pointerdown", onPointer, true);
        return () => {
            document.removeEventListener("keydown", onKey, true);
            document.removeEventListener("pointerdown", onPointer, true);
        };
    }, []);
    useLayoutEffect(() => {
        if (!byKey.current || document.activeElement !== document.body) return;
        const next =
            box.current?.querySelector<HTMLElement>("[data-book-candidate]") ??
            box.current?.querySelector("h2");
        next?.focus({ preventScroll: true });
    });
    return box;
}
