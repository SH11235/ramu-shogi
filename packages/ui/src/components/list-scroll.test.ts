import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { findTopListRow, returnToListRow, showListTop, useListTopOnChange } from "./list-scroll";

/** 上端 100・下端 500 の欄と、その中の高さ 50 の行を作る。 */
function setUp(overflowY: string) {
    const scroller = document.createElement("div");
    scroller.style.overflowY = overflowY;
    const row = document.createElement("button");
    scroller.append(row);
    document.body.append(scroller);
    vi.spyOn(scroller, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 100, 300, 400));
    vi.spyOn(row, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 900, 300, 50));
    const scrollBy = vi.fn();
    scroller.scrollBy = scrollBy;
    const windowScrollBy = vi.fn();
    vi.stubGlobal("scrollBy", windowScrollBy);
    return { row, scrollBy, windowScrollBy };
}

describe("returnToListRow", () => {
    afterEach(() => {
        document.body.replaceChildren();
        vi.unstubAllGlobals();
    });

    it("欄の中を送る一覧では、欄だけを送って押したときの高さに戻す", () => {
        const { row, scrollBy, windowScrollBy } = setUp("auto");
        const focus = vi.spyOn(row, "focus");
        returnToListRow(row, 240);
        expect(scrollBy).toHaveBeenCalledWith({ top: 660, behavior: "instant" });
        expect(windowScrollBy).not.toHaveBeenCalled();
        expect(focus).toHaveBeenCalledWith({ preventScroll: true });
        expect(document.activeElement).toBe(row);
    });

    it("前より欄が低くなっていても、行を欄の外へ出さない", () => {
        const { row, scrollBy } = setUp("auto");
        returnToListRow(row, 480);
        expect(scrollBy).toHaveBeenCalledWith({ top: 450, behavior: "instant" });
    });

    it("ページごと送る一覧では、ページを送る", () => {
        const { row, scrollBy, windowScrollBy } = setUp("visible");
        returnToListRow(row, 240);
        expect(windowScrollBy).toHaveBeenCalledWith({ top: 660, behavior: "instant" });
        expect(scrollBy).not.toHaveBeenCalled();
    });
});

it("findTopListRow は、欄の上へ送られた行を飛ばす", () => {
    const { row } = setUp("auto");
    const passed = document.createElement("button");
    row.before(passed);
    vi.spyOn(passed, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 60, 300, 50));
    expect(findTopListRow([passed, row])).toBe(row);
    expect(findTopListRow([])).toBeUndefined();
    document.body.replaceChildren();
    vi.unstubAllGlobals();
});

it("showListTop は送った欄を先頭に戻す", () => {
    const list = document.createElement("div");
    list.scrollTop = 300;
    showListTop(list);
    expect(list.scrollTop).toBe(0);
});

describe("useListTopOnChange", () => {
    const render = (list: HTMLElement, initial: string | null) =>
        renderHook(({ shown }) => useListTopOnChange({ current: list }, shown), {
            initialProps: { shown: initial },
        });

    it("出している内容が替わったら先頭へ戻し、同じ内容の描き直しでは位置を保つ", () => {
        const list = document.createElement("div");
        const { rerender } = render(list, "1");
        list.scrollTop = 300;
        rerender({ shown: "1" });
        expect(list.scrollTop).toBe(300);
        rerender({ shown: "2" });
        expect(list.scrollTop).toBe(0);
    });

    it("最初に届いた内容では、復元した位置を保つ", () => {
        const list = document.createElement("div");
        const { rerender } = render(list, null);
        list.scrollTop = 300;
        rerender({ shown: "2" });
        expect(list.scrollTop).toBe(300);
    });

    it("開いた行へ戻したときは、内容が替わってもその位置を保つ", () => {
        const { row } = setUp("auto");
        const list = row.parentElement as HTMLElement;
        const { rerender } = render(list, "1");
        list.scrollTop = 300;
        returnToListRow(row, 240);
        rerender({ shown: "2" });
        expect(list.scrollTop).toBe(300);
        document.body.replaceChildren();
        vi.unstubAllGlobals();
    });
});
