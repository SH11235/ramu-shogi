import { useEffect, useRef } from "react";

/** いまのフォーカスが、キーでなく、マウスか指で移ったものか。 */
export function usePointed() {
    const pointed = useRef(false);
    useEffect(() => {
        let byPointer = false;
        const onPointer = () => {
            byPointer = true;
        };
        const onKey = () => {
            byPointer = false;
        };
        const onFocus = () => {
            pointed.current = byPointer;
        };
        document.addEventListener("pointerdown", onPointer, true);
        document.addEventListener("keydown", onKey, true);
        document.addEventListener("focusin", onFocus);
        return () => {
            document.removeEventListener("pointerdown", onPointer, true);
            document.removeEventListener("keydown", onKey, true);
            document.removeEventListener("focusin", onFocus);
        };
    }, []);
    return pointed;
}
