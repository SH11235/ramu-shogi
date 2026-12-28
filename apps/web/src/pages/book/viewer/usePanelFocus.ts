import { useLayoutEffect, useRef } from "react";

/** 欄を開いたら見出しへフォーカスを移し、閉じたら開いたボタンへ戻す。返すものを、見出しか欄に付ける。 */
export function usePanelFocus<T extends HTMLElement = HTMLHeadingElement>(enabled: boolean) {
    const title = useRef<T>(null);
    useLayoutEffect(() => {
        if (!enabled) return;
        const panel = title.current?.closest("section");
        const opener = document.activeElement;
        title.current?.focus({ preventScroll: true });
        return () => {
            if (!panel?.contains(document.activeElement)) return;
            if (opener instanceof HTMLElement) opener.focus({ preventScroll: true });
        };
    }, [enabled]);
    return title;
}
