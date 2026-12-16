import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DISPLAY_SETTINGS_STORAGE_KEY, useBoardPattern } from "./useBoardPattern";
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

it.each([null, "{broken", "null", "[]", "false"])(
    "表示設定 %s が使えなくても、読むだけでは書き換えない",
    (raw) => {
        if (raw !== null) localStorage.setItem(key, raw);
        const write = vi.spyOn(Storage.prototype, "setItem");
        try {
            const { result } = renderHook(() => ({
                board: useBoardPattern()[0],
                notation: useMoveNotationPreference()[0],
            }));
            expect(result.current).toEqual({ board: "plain", notation: "auto" });
            expect(localStorage.getItem(key)).toBe(raw);
            expect(write).not.toHaveBeenCalled();
        } finally {
            write.mockRestore();
        }
    },
);

it.each([
    [null, true],
    ["{broken", true],
    ["null", false],
    ["[]", false],
    ["false", false],
] as const)("模様だけを保存するときの直前の表示設定 %s を扱う", (raw, keepPrevious) => {
    localStorage.setItem(
        key,
        '{"boardPattern":"checkered","moveNotation":"western","futureSetting":{"enabled":true}}',
    );
    const { result } = renderHook(() => ({
        board: useBoardPattern(),
        notation: useMoveNotationPreference()[0],
    }));
    expect(result.current.board[0]).toBe("checkered");
    expect(result.current.notation).toBe("western");
    if (raw === null) localStorage.removeItem(key);
    else localStorage.setItem(key, raw);

    act(() => result.current.board[1]("plain"));
    expect(JSON.parse(localStorage.getItem(key) ?? "{}")).toEqual(
        keepPrevious
            ? { boardPattern: "plain", moveNotation: "western", futureSetting: { enabled: true } }
            : { boardPattern: "plain" },
    );
    expect(result.current.notation).toBe(keepPrevious ? "western" : "auto");
});
