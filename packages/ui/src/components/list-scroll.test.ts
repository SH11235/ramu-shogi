import { afterEach, describe, expect, it, vi } from "vitest";
import { returnToListRow, showListTop } from "./list-scroll";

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

it("showListTop は送った欄を先頭に戻す", () => {
    const list = document.createElement("div");
    list.scrollTop = 300;
    showListTop(list);
    expect(list.scrollTop).toBe(0);
});
