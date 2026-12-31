const keepScrollCancelable = () => {};

/**
 * 指の長押しで駒を掴める所に付ける ref。長押しの前の指の動きは、画面の送りのまま残す。
 * passive でない touchmove の受け口が触れた所に前もって無いと、ブラウザは掴んだ後も画面の送りを止めさせない。
 */
export function readyForTouchDrag(element: HTMLElement | null) {
    element?.addEventListener("touchmove", keepScrollCancelable, { passive: false });
    return () => element?.removeEventListener("touchmove", keepScrollCancelable);
}
