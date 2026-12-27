import type { FocusEvent, PointerEvent } from "react";

/** マウスを載せて動かしたときと、キーで選んだときに、その手を見ていると知らせる。 */
export const lookHandlers = (onLook: ((looking: boolean) => void) | undefined) => ({
    onPointerMove({ pointerType, movementX, movementY }: PointerEvent) {
        // 局面が替わって行がマウスの下に来ただけのときは、動いた量が 0 になる。
        const moved = movementX !== 0 || movementY !== 0;
        if (pointerType === "mouse" && moved && window.matchMedia("(hover: hover)").matches)
            onLook?.(true);
    },
    onPointerLeave({ pointerType }: PointerEvent) {
        if (pointerType === "mouse") onLook?.(false);
    },
    onFocus({ target }: FocusEvent) {
        if (target.matches(":focus-visible")) onLook?.(true);
    },
    onBlur: () => onLook?.(false),
});
