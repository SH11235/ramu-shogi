import { type MouseEvent, type PointerEvent, useRef, useState } from "react";

/** 離してから click が届くまでの間。長く押したときなど、click が届かないこともある。 */
export const CLICK_WAIT = 400;

interface PressOptions<T> {
    /** 押しても受け付けない。行が動いている間に押すと、狙った行と違うものを押す。 */
    locked: boolean;
    /** 押し下げたときに出ていた内容を渡す。`count` は、続けて押した回数。キーで押したときは 0。 */
    onPress: (pressed: T, count: number) => void;
}

/**
 * 読みが進んで中身の替わり続けるボタン。押し下げてから離すまでは、押したときの中身のままにする。
 * 替わる値や、押せなくなることに、押している途中で追い越されないようにするため。
 */
export function usePressed<T>(now: T, { locked, onPress }: PressOptions<T>) {
    const [pressed, setPressed] = useState<{ value: T } | null>(null);
    const wait = useRef(0);
    /** 受け付けない間に押し下げた。受け付けるようになってから離しても、使わない。 */
    const refused = useRef(false);
    const hold = (value: { value: T } | null) => {
        window.clearTimeout(wait.current);
        setPressed(value);
    };
    const letGo = () => hold(null);
    return {
        shown: pressed ? pressed.value : now,
        handlers: {
            onPointerDown({ button }: PointerEvent) {
                refused.current = locked;
                hold(button === 0 && !locked ? { value: now } : null);
            },
            onPointerCancel: letGo,
            onPointerUp({ currentTarget, clientX, clientY }: PointerEvent) {
                // 指は、ボタンの外で離しても、押したボタンに届く。
                if (!currentTarget.contains(document.elementFromPoint(clientX, clientY))) letGo();
                else wait.current = window.setTimeout(letGo, CLICK_WAIT);
            },
            onPointerLeave({ pointerType }: PointerEvent) {
                // 指は、離してから押したことになるまでの間にも、ここを通る。
                if (pointerType === "mouse") letGo();
            },
            // マウスで押したボタンにフォーカスが移ると、続けて押した Space が、検討を止めずにもう一度押す。
            onMouseDown: (event: MouseEvent) => event.preventDefault(),
            onClick({ detail }: MouseEvent) {
                // キーで押したときは、いまの内容を使う。
                const chosen = detail > 0 && pressed ? pressed.value : now;
                letGo();
                if (!locked && !(detail > 0 && refused.current)) onPress(chosen, detail);
            },
        },
    };
}
