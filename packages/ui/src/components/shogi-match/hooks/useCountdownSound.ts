import type { Player } from "@shogi/app-core";
import { useEffect, useEffectEvent, useRef } from "react";

/** この秒を切ったら時計を目立たせ、音でも知らせ始める */
export const COUNTDOWN_SECONDS = 10;
const FINAL_SECONDS = 5;

/** 残り 10 秒で 1 度、5 秒からは 1 秒ごとに知らせる。 */
export function countdownCue(before: number, now: number): "notice" | "final" | null {
    if (now >= before || now <= 0) return null;
    if (now <= FINAL_SECONDS) return "final";
    return now <= COUNTDOWN_SECONDS && before > COUNTDOWN_SECONDS ? "notice" : null;
}

/** 人の手番の残り時間が少なくなったら知らせる。`side` は時計が動いている人の側（いなければ null）。 */
export function useCountdownSound({
    side,
    remainingMs,
    onCue,
}: {
    side: Player | null;
    remainingMs: number;
    onCue: (cue: "notice" | "final") => void;
}): void {
    const seconds = side === null ? null : Math.ceil(remainingMs / 1000);
    const previousRef = useRef<{ side: Player; seconds: number } | null>(null);
    const report = useEffectEvent(onCue);
    useEffect(() => {
        const previous = previousRef.current;
        previousRef.current = side === null || seconds === null ? null : { side, seconds };
        // 手番が替わった直後は、時計が短くても減ったことにしない。
        if (seconds === null || previous?.side !== side) return;
        const cue = countdownCue(previous.seconds, seconds);
        if (cue) report(cue);
    }, [side, seconds]);
}
