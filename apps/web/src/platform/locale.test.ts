import { afterEach, describe, expect, it, vi } from "vitest";

const { addBeforeLocaleReload, chooseLocale, switchLocale } = await import("./locale");

function stubLocation() {
    const assign = vi.fn();
    vi.stubGlobal("location", { pathname: "/studies/abc", search: "?x=1", hash: "#h", assign });
    return assign;
}

/** 返るまで待たせる処理を登録し、返す関数と登録を外す関数を返す */
function holdBeforeReload() {
    let finish: () => void = () => {};
    const remove = addBeforeLocaleReload(
        () =>
            new Promise<void>((resolve) => {
                finish = resolve;
            }),
    );
    return { finish: () => finish(), remove };
}

describe("言語の切り替え", () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.useRealTimers();
    });

    it("今の言語を選んだら、開き直さずに選んだ言語として覚える", () => {
        const assign = stubLocation();
        chooseLocale("ja");
        expect(document.cookie).toContain("ramu_locale=ja");
        expect(assign).not.toHaveBeenCalled();
    });

    it("別の言語は、登録された処理が済んでから、選んだ言語の印をつけて開き直す (覚えるのは開き直した先)", async () => {
        const assign = stubLocation();
        const held = holdBeforeReload();
        const switching = switchLocale("en");
        await Promise.resolve();
        expect(assign).not.toHaveBeenCalled();
        held.finish();
        await switching;
        expect(assign).toHaveBeenCalledWith("/en/studies/abc?x=1&set-locale=en#h");
        held.remove();
    });

    it("待っているあいだに今の言語を選び直したら、先の切り替えは取りやめる", async () => {
        const assign = stubLocation();
        const held = holdBeforeReload();
        const switching = switchLocale("en");
        chooseLocale("ja");
        held.finish();
        await switching;
        expect(assign).not.toHaveBeenCalled();
        held.remove();
    });

    it("登録された処理が返らなくても、上限まで待って開き直す", async () => {
        vi.useFakeTimers();
        const assign = stubLocation();
        const held = holdBeforeReload();
        const switching = switchLocale("zh-TW");
        await vi.advanceTimersByTimeAsync(3000);
        await switching;
        expect(assign).toHaveBeenCalledWith("/zh-TW/studies/abc?x=1&set-locale=zh-TW#h");
        held.remove();
    });
});
