import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useCloseOnBack } from "./useOverlay";

/** ⋯ と「探す」。選んだ先で欄が開いたら、フォーカスはその欄に任せる。 */
export function useMenu() {
    const [open, setOpen] = useState(false);
    const trigger = useRef<HTMLButtonElement>(null);
    useCloseOnBack(open, () => setOpen(false));
    return {
        open,
        setOpen,
        trigger,
        pick(onSelect: () => void) {
            // 開く欄は、閉じたときの戻り先として、いまフォーカスのある所を覚える。
            flushSync(() => setOpen(false));
            trigger.current?.focus({ preventScroll: true });
            onSelect();
        },
        onCloseAutoFocus(event: Event) {
            if (document.activeElement !== document.body) event.preventDefault();
        },
    };
}
