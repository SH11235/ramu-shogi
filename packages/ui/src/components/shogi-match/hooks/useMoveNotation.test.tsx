import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { DISPLAY_SETTINGS_STORAGE_KEY } from "./useBoardPattern";
import { useMoveNotationPreference } from "./useMoveNotation";

const key = DISPLAY_SETTINGS_STORAGE_KEY;
afterEach(() => localStorage.clear());

it("読むだけでは設定を書かず、明示した選択はほかの項目と一緒に保存して次回引き継ぐ", () => {
    const first = renderHook(() => useMoveNotationPreference());
    expect(first.result.current[0]).toBe("auto");
    expect(localStorage.getItem(key)).toBeNull();
    localStorage.setItem(key, '{"showBoardLabels":false,"boardPattern":"checkered"}');
    act(() => first.result.current[1]("western"));
    expect(first.result.current[0]).toBe("western");
    expect(JSON.parse(localStorage.getItem(key) ?? "{}")).toEqual({
        moveNotation: "western",
        showBoardLabels: false,
        boardPattern: "checkered",
    });
    first.unmount();
    const second = renderHook(() => useMoveNotationPreference());
    expect(second.result.current[0]).toBe("western");
    act(() => second.result.current[1]("japanese"));
    expect(second.result.current[0]).toBe("japanese");
});
