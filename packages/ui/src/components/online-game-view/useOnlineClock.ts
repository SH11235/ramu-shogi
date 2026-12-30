import type { ClockState } from "@shogi/match-client";
import { useEffect, useState } from "react";
import { clockSeconds } from "../shogi-match/components/ClockText";

/** 1 人分の時計。持ち時間を使い切ったら、秒読みの残りだけが減る */
export interface OnlineClockFace {
    mainMs: number;
    byoyomiMs: number;
}

/**
 * ある時刻の時計。サーバーは「残り + 秒読み」を使い切ったときに時間切れにし、秒読みは 1 手ごとに
 * 満額へ戻る。
 */
export function clockFaceAt(
    clock: ClockState,
    seat: "b" | "w",
    byoyomiMs: number,
    now: number,
): OnlineClockFace {
    const remainMs = Math.max(0, clock[seat].remainMs);
    if (clock.running !== seat) return { mainMs: remainMs, byoyomiMs };
    // 端末の時計がサーバーより遅れていると、経過が負になる
    const elapsedMs = Math.max(0, now - clock.lastTickTs);
    return elapsedMs <= remainMs
        ? { mainMs: remainMs - elapsedMs, byoyomiMs }
        : { mainMs: 0, byoyomiMs: Math.max(0, remainMs + byoyomiMs - elapsedMs) };
}

/** サーバーの時計を、最後に受け取った時刻からの経過で減らしながら表示する時計 */
export function useOnlineClock(
    clockState: ClockState,
    byoyomiMs: number,
): { b: OnlineClockFace; w: OnlineClockFace } {
    const [now, setNow] = useState(() => Date.now());

    // 表示の秒が変わる瞬間にだけ描き直す。決まった間隔で描くと、秒の変わり目がずれて見える
    useEffect(() => {
        const { running } = clockState;
        if (!running) return;
        let timerId: ReturnType<typeof setTimeout> | undefined;
        const tick = (): void => {
            const current = Date.now();
            setNow(current);
            const face = clockFaceAt(clockState, running, byoyomiMs, current);
            const leftMs = face.mainMs > 0 ? face.mainMs : face.byoyomiMs;
            if (leftMs <= 0) return;
            timerId = setTimeout(tick, leftMs - (clockSeconds(leftMs) - 1) * 1000);
        };
        tick();
        return () => clearTimeout(timerId);
    }, [clockState, byoyomiMs]);

    return {
        b: clockFaceAt(clockState, "b", byoyomiMs, now),
        w: clockFaceAt(clockState, "w", byoyomiMs, now),
    };
}
