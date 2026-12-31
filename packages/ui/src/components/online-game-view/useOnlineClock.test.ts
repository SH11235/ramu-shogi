import type { ClockState } from "@shogi/match-client";
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ClockStop } from "../online-game-state";
import { describeRemaining } from "../shogi-match/components/ClockText";
import { clockFaceAt, useOnlineClock } from "./useOnlineClock";

const START = 1_000_000;

function clock(overrides: Partial<ClockState> = {}): ClockState {
    return {
        b: { remainMs: 5_000 },
        w: { remainMs: 60_000 },
        running: "b",
        lastTickTs: START,
        ...overrides,
    };
}

describe("clockFaceAt", () => {
    it.each([
        ["持ち時間の中", 3_000, { mainMs: 2_000, byoyomiMs: 12_000 }],
        ["持ち時間と秒読みの境目", 5_000, { mainMs: 0, byoyomiMs: 12_000 }],
        ["秒読みの中", 10_000, { mainMs: 0, byoyomiMs: 7_000 }],
        ["使い切り", 17_000, { mainMs: 0, byoyomiMs: 0 }],
        ["使い切った後", 30_000, { mainMs: 0, byoyomiMs: 0 }],
        ["端末の時計が遅れている", -2_000, { mainMs: 5_000, byoyomiMs: 12_000 }],
    ])("動いている側: %s", (_name, elapsedMs, expected) => {
        expect(clockFaceAt(clock(), "b", 12_000, START + elapsedMs)).toEqual(expected);
    });

    it("止まっている側は減らず、秒読みは満額のまま", () => {
        expect(clockFaceAt(clock(), "w", 12_000, START + 10_000)).toEqual({
            mainMs: 60_000,
            byoyomiMs: 12_000,
        });
        expect(clockFaceAt(clock({ running: null }), "b", 12_000, START + 10_000)).toEqual({
            mainMs: 5_000,
            byoyomiMs: 12_000,
        });
    });

    it("フィッシャー（秒読み 0）は、持ち時間を使い切ったところで 0 になる", () => {
        expect(clockFaceAt(clock(), "b", 0, START + 4_000)).toEqual({
            mainMs: 1_000,
            byoyomiMs: 0,
        });
        expect(clockFaceAt(clock(), "b", 0, START + 6_000)).toEqual({ mainMs: 0, byoyomiMs: 0 });
    });
});

describe("useOnlineClock", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(START);
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    const textOf = (face: { mainMs: number; byoyomiMs: number }) =>
        describeRemaining(face.mainMs, face.byoyomiMs);

    it("持ち時間が尽きたら秒読みを満額から 1 秒ずつ減らし、0 秒で止まる", async () => {
        const state = clock();
        const { result } = renderHook(() => useOnlineClock(state, 12_000, null));
        expect(textOf(result.current.b)).toBe("残り 5秒");

        await act(() => vi.advanceTimersByTimeAsync(5_000));
        expect(textOf(result.current.b)).toBe("残り 12秒");

        await act(() => vi.advanceTimersByTimeAsync(1_000));
        expect(textOf(result.current.b)).toBe("残り 11秒");

        await act(() => vi.advanceTimersByTimeAsync(20_000));
        expect(textOf(result.current.b)).toBe("残り 0秒");
        expect(vi.getTimerCount()).toBe(0);
    });

    it.each([
        ["持ち時間の中", 2_000, "残り 3秒"],
        ["秒読みの中", 10_000, "残り 7秒"],
        ["時刻の分からない時間切れ", Number.POSITIVE_INFINITY, "残り 0秒"],
    ])(
        "終局したら止まった時刻の残りを出し、時刻が進んでも変わらない: %s",
        async (_name, elapsedMs, expected) => {
            const stop = { seat: "b" as const, at: START + elapsedMs };
            const { result, rerender } = renderHook(
                (props: { state: ClockState; stop: ClockStop | null }) =>
                    useOnlineClock(props.state, 12_000, props.stop),
                { initialProps: { state: clock(), stop: null as ClockStop | null } },
            );
            await act(() => vi.advanceTimersByTimeAsync(2_000));
            rerender({ state: clock(), stop });
            expect(textOf(result.current.b)).toBe(expected);
            expect(vi.getTimerCount()).toBe(0);

            rerender({ state: clock({ running: null }), stop });
            await act(() => vi.advanceTimersByTimeAsync(5_000));
            expect(textOf(result.current.b)).toBe(expected);
            expect(textOf(result.current.w)).toBe("残り 01:00");
        },
    );
});
