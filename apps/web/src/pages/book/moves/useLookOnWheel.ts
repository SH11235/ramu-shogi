import { type PointerEvent, useEffect, useRef, type WheelEvent } from "react";

/** ホイールで送った後、行の位置が決まるまで待つ時間。 */
const SETTLE_MS = 80;

/**
 * マウスを置いたままホイールで送ったときに、マウスの下へ来た行の手を見ていることにする。行の上で動かしたときに
 * 知らせるだけでは、送る前の行の矢印が盤に残るか、どの行の矢印も出なくなる。
 */
export function useLookOnWheel(onLook: (usi: string | null) => void) {
    const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
    const point = useRef({ x: 0, y: 0 });
    useEffect(() => () => clearTimeout(timer.current), []);
    const look = () => {
        const { x, y } = point.current;
        const under = document.elementFromPoint(x, y);
        // 続きの手や開くボタンの上では、行の手を見ていない。
        const isMove = under?.closest("button")?.hasAttribute("data-book-candidate");
        const row = under?.closest<HTMLElement>("[data-book-row]");
        onLook((isMove && row?.dataset.bookRow) || null);
    };
    return {
        onPointerMove({ clientX: x, clientY: y }: PointerEvent) {
            point.current = { x, y };
        },
        onWheel({ clientX: x, clientY: y, ctrlKey }: WheelEvent) {
            if (ctrlKey || !window.matchMedia("(hover: hover)").matches) return;
            point.current = { x, y };
            clearTimeout(timer.current);
            timer.current = setTimeout(look, SETTLE_MS);
        },
        // 離れた後に届くと、消した色と矢印がまた付いて残る。
        onPointerLeave: () => clearTimeout(timer.current),
    };
}
