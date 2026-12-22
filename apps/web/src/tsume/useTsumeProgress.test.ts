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
        act(() => result.current.markSolved(22, 3));
        expect(result.current.isSolved(22, 3)).toBe(true);
        expect(result.current.firstUnsolved(22)).toBe(5);
    },
);
