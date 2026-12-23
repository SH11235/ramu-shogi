import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { useTsumeProgress } from "./useTsumeProgress";

afterEach(() => localStorage.clear());

it.each(['{"22":true}', "null", "[]", "壊れた値"])(
    "保存値が %s でも解いた印を付けられる",
    (saved) => {
        localStorage.setItem("shogi-tsume-solved", saved);
        const { result } = renderHook(() => useTsumeProgress());
        expect(result.current.firstUnsolved(22)).toBe(3);
        act(() => result.current.mark(22, 3, "solved"));
        expect(result.current.markOf(22, 3)).toBe("solved");
        expect(result.current.totals).toEqual({ solved: 1, tried: 0 });
        expect(result.current.firstUnsolved(22)).toBe(5);
    },
);

it("挑戦中の問題は、解くと解いた問題に変わり、解いた後に戻らない", () => {
    const { result } = renderHook(() => useTsumeProgress());
    act(() => result.current.mark(4, 5, "tried"));
    act(() => result.current.mark(5, 7, "tried"));
    expect(result.current.markOf(4, 5)).toBe("tried");
    expect(result.current.totals).toEqual({ solved: 0, tried: 2 });
    act(() => result.current.mark(4, 5, "solved"));
    act(() => result.current.mark(4, 5, "tried"));
    expect(result.current.markOf(4, 5)).toBe("solved");
    expect(result.current.totals).toEqual({ solved: 1, tried: 1 });
});

it("日の番号でないキーは合計に入れない", () => {
    localStorage.setItem("shogi-tsume-solved", '{"22":[3],"022":[3],"-1":[7],"x":[5]}');
    const { result } = renderHook(() => useTsumeProgress());
    expect(result.current.totals).toEqual({ solved: 1, tried: 0 });
});
