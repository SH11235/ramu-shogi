import { useBlocker } from "@tanstack/react-router";
import { useEffect, useEffectEvent, useRef } from "react";

/** 重ねた欄は履歴に積まない。開いている間の「戻る」は、画面を移らずに欄だけを閉じる。 */
export function useCloseOnBack(open: boolean, close: () => void) {
    useBlocker({
        disabled: !open,
        enableBeforeUnload: false,
        shouldBlockFn: ({ action }) => {
            if (action !== "BACK") return false;
            close();
            return true;
        },
    });
}

/** 欄に重ねて出したものを、Esc と「戻る」で閉じる。 */
export function useOverlay(open: boolean, close: () => void) {
    useCloseOnBack(open, close);
    const dismiss = useEffectEvent((event: KeyboardEvent) => {
        if (event.key !== "Escape" || event.defaultPrevented) return;
        event.preventDefault();
        close();
    });
    useEffect(() => {
        if (!open) return;
        // 画面全体の Esc (検討を閉じる) より先に受ける。
        const listener = (event: KeyboardEvent) => dismiss(event);
        document.addEventListener("keydown", listener, true);
        return () => document.removeEventListener("keydown", listener, true);
    }, [open]);
}

/** 開くボタンをダイアログが知らないとき。閉じたら、開く前にフォーカスのあった所へ戻す。 */
export function useReturnFocus() {
    const opener = useRef<Element>(null);
    return {
        onOpenAutoFocus() {
            opener.current = document.activeElement;
        },
        onCloseAutoFocus(event: Event) {
            event.preventDefault();
            if (opener.current instanceof HTMLElement) {
                opener.current.focus({ preventScroll: true });
            }
        },
    };
}
