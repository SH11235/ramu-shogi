import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_ENGINE_SEARCH_LIMITS } from "../utils/searchLimits";
import type { ClockSettings } from "./useClockManager";
import { useMatchClock } from "./useMatchClock";

const HUMANS = { sente: { role: "human" }, gote: { role: "human" } } as const;

// 毎回のレンダーで中身が同じ別のオブジェクトを渡し、メモ化されない場合を再現する。
const settingsOf = (mainMs: number): ClockSettings => ({
    sente: { mainMs, byoyomiMs: 10_000, incrementMs: 0, enabled: true },
    gote: { mainMs, byoyomiMs: 10_000, incrementMs: 0, enabled: true },
});

interface Props {
    mainMs: number;
    isMatchRunning: boolean;
    isPaused: boolean;
}

const renderClock = (initial: Props) =>
    renderHook(
        ({ mainMs, isMatchRunning, isPaused }: Props) =>
            useMatchClock({
                isPlayScreen: false,
                sides: { sente: { ...HUMANS.sente }, gote: { ...HUMANS.gote } },
                timeSettings: settingsOf(mainMs),
                engineSearchLimits: { ...DEFAULT_ENGINE_SEARCH_LIMITS },
                totalMoves: 0,
                isMatchRunning,
                isPaused,
                matchEndedRef: { current: false },
                endMatchRef: { current: null },
                setMessage: () => {},
            }),
        { initialProps: initial },
    );

describe("useMatchClock", () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it("一時停止中は、中身が同じ設定で描き直しても時計を戻さない", () => {
        const { result, rerender } = renderClock({
            mainMs: 600_000,
            isMatchRunning: true,
            isPaused: false,
        });
        act(() => {
            result.current.startTicking("sente");
        });
        act(() => {
            vi.advanceTimersByTime(3_000);
        });
        rerender({ mainMs: 600_000, isMatchRunning: false, isPaused: true });
        rerender({ mainMs: 600_000, isMatchRunning: false, isPaused: true });
        rerender({ mainMs: 600_000, isMatchRunning: false, isPaused: true });

        expect(result.current.clocks.sente.mainMs).toBeLessThan(600_000);
    });

    it("一時停止中に時間設定を変えたら、新しい設定に合わせ直す", () => {
        const { result, rerender } = renderClock({
            mainMs: 600_000,
            isMatchRunning: true,
            isPaused: false,
        });
        act(() => {
            result.current.startTicking("sente");
        });
        act(() => {
            vi.advanceTimersByTime(3_000);
        });
        rerender({ mainMs: 600_000, isMatchRunning: false, isPaused: true });
        rerender({ mainMs: 300_000, isMatchRunning: false, isPaused: true });

        expect(result.current.clocks.sente.mainMs).toBe(300_000);
    });

    const ZERO = { mainMs: 0, byoyomiMs: 0, incrementMs: 0, enabled: true };
    const renderMatch = (setting: ClockSettings["sente"], endMatch = vi.fn(async () => {})) =>
        renderHook(() =>
            useMatchClock({
                isPlayScreen: true,
                sides: { sente: { role: "human" }, gote: { role: "engine", engineId: "wasm" } },
                timeSettings: { sente: setting, gote: setting },
                engineSearchLimits: DEFAULT_ENGINE_SEARCH_LIMITS,
                totalMoves: 0,
                isMatchRunning: true,
                isPaused: false,
                matchEndedRef: { current: false },
                endMatchRef: { current: endMatch },
                setMessage: () => {},
            }),
        );

    it("加算だけの時計は、始めても戻しても加算 1 回分から刻み、指すたびに足す", () => {
        const { result } = renderMatch({ ...ZERO, incrementMs: 5_000 });
        const { clocks } = result.current;
        expect([clocks.sente.mainMs, clocks.gote.mainMs]).toEqual([5_000, 5_000]);

        act(() => result.current.startTicking("sente"));
        act(() => {
            vi.advanceTimersByTime(2_000);
        });
        expect(result.current.endIfFlaggedBeforeMove("sente")).toBe(false);
        act(() => result.current.updateClocksForNextTurn("gote", { moved: true }));
        expect(result.current.clocks.sente.mainMs).toBe(8_000);

        act(() => result.current.resetClocks(false));
        expect(result.current.clocks.sente.mainMs).toBe(5_000);
    });

    it("加算だけの AI は、1 回分を使い切っても負けず、指せば次の 1 回分がまるごと残る", () => {
        const endMatch = vi.fn(async () => {});
        const { result } = renderMatch({ ...ZERO, incrementMs: 1_000 }, endMatch);
        for (let turn = 0; turn < 2; turn++) {
            act(() => result.current.startTicking("gote"));
            act(() => {
                vi.advanceTimersByTime(1_700);
            });
            expect(result.current.endIfFlaggedBeforeMove("gote")).toBe(false);
            act(() => result.current.updateClocksForNextTurn("sente", { moved: true }));
            expect(result.current.clocks.gote.mainMs).toBe(1_000);
        }
        expect(endMatch).not.toHaveBeenCalled();
    });

    it.each([
        ["加算だけ", { incrementMs: 5_000 }, 0],
        ["1 手◯秒", { byoyomiMs: 5_000 }, 0],
        ["持ち時間と加算", { mainMs: 5_000, incrementMs: 5_000 }, 1],
    ])("AI の%sの時間切れの数え方", (_, part, losses) => {
        const endMatch = vi.fn(async () => {});
        const { result } = renderMatch({ ...ZERO, ...part }, endMatch);
        act(() => result.current.startTicking("gote"));
        act(() => {
            vi.advanceTimersByTime(5_100);
        });
        expect(endMatch.mock.calls.length > 0 ? 1 : 0).toBe(losses);
    });

    it("全部 0 の時計は、人の側は無制限として止め、AI の側は短い考慮時間にする", () => {
        const { result } = renderMatch(ZERO);
        expect(result.current.clockTimeSettings.sente.enabled).toBe(false);
        expect(result.current.clocks.gote.byoyomiMs).toBe(3_000);
        act(() => result.current.startTicking("sente"));
        act(() => {
            vi.advanceTimersByTime(60_000);
        });
        expect(result.current.endIfFlaggedBeforeMove("sente")).toBe(false);
    });
});
