import type { ClockState } from "@shogi/match-client";
import { useEffect, useState } from "react";
import type { ClockStop } from "../online-game-state";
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

/** サーバーの時計を、最後に受け取った時刻からの経過で減らしながら表示する時計。stop があればそこで止める */
export function useOnlineClock(
    clockState: ClockState,
    byoyomiMs: number,
    stop: ClockStop | null,
): { b: OnlineClockFace; w: OnlineClockFace } {
    const [now, setNow] = useState(() => Date.now());
    const running = stop ? null : clockState.running;

    // 表示の秒が変わる瞬間にだけ描き直す。決まった間隔で描くと、秒の変わり目がずれて見える
    useEffect(() => {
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
    }, [clockState, running, byoyomiMs]);

    const shown = stop ? { ...clockState, running: stop.seat } : clockState;
    const shownAt = stop ? stop.at : now;
    return {
        b: clockFaceAt(shown, "b", byoyomiMs, shownAt),
        w: clockFaceAt(shown, "w", byoyomiMs, shownAt),
    };
}
