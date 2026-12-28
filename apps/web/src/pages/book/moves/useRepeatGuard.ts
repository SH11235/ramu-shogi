import { type MouseEvent, useRef } from "react";

/** 続けて押したとみなす間と、押した点の近さ。 */
const AGAIN_MS = 700;
const NEAR = 24;

/**
 * 手を選ぶと、押した所には次の局面の別の手が来る。続けて押したときに、見てもいないその手を選ばない。
 * `data-press` が `follow` の行 (1 位の手と、通ってきた手) どうしは、手順の上を動くだけなので、押した数だけ進む。
 */
export function useRepeatGuard() {
    const last = useRef<{ time: number; x: number; y: number; follows: boolean }>(null);
    return (event: MouseEvent) => {
        const { target, detail, clientX: x, clientY: y, timeStamp: time } = event;
        const button = (target as Element).closest<HTMLElement>("[data-press]");
        // キーで押したときは 0。
        if (!button || detail === 0) return;
        const follows = button.dataset.press === "follow";
        const before = last.current;
        const again =
            before !== null &&
            time - before.time < AGAIN_MS &&
            Math.hypot(x - before.x, y - before.y) < NEAR;
        if (again && !(follows && before.follows)) {
            event.preventDefault();
            event.stopPropagation();
            return;
        }
        last.current = { time, x, y, follows };
    };
}
