import { renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { countdownCue, useCountdownSound } from "./useCountdownSound";

it("gives one notice at ten seconds, then one cue for each of the last five", () => {
    const cues = Array.from({ length: 12 }, (_, i) => countdownCue(12 - i, 11 - i));
    expect(cues).toEqual([
        null,
        "notice",
        null,
        null,
        null,
        null,
        "final",
        "final",
        "final",
        "final",
        "final",
        null,
    ]);
    expect(countdownCue(12, 8)).toBe("notice");
});

it("stays quiet when a turn starts short, and starts over with each side", () => {
    const onCue = vi.fn();
    const { rerender } = renderHook(
        (props: { side: "sente" | "gote" | null; remainingMs: number }) =>
            useCountdownSound({ ...props, onCue }),
        { initialProps: { side: "sente", remainingMs: 10_000 } },
    );
    rerender({ side: "sente", remainingMs: 9_100 });
    expect(onCue).not.toHaveBeenCalled();
    rerender({ side: "gote", remainingMs: 4_000 });
    expect(onCue).not.toHaveBeenCalled();
    rerender({ side: "gote", remainingMs: 3_900 });
    rerender({ side: "gote", remainingMs: 2_900 });
    expect(onCue.mock.calls).toEqual([["final"]]);
    rerender({ side: null, remainingMs: 1_000 });
    rerender({ side: "sente", remainingMs: 10_000 });
    expect(onCue).toHaveBeenCalledTimes(1);
});
