import { afterEach, describe, expect, it, vi } from "vitest";

const { addBeforeLocaleReload, chooseLocale, switchLocale } = await import("./locale");

describe("chooseLocale", () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it("今の言語を選んだら、開き直さずに選んだ言語として覚える", () => {
        const assign = vi.fn();
        vi.stubGlobal("location", { ...window.location, assign });
        chooseLocale("ja");
        expect(document.cookie).toContain("ramu_locale=ja");
        expect(assign).not.toHaveBeenCalled();
    });

    it("別の言語は、登録された処理 (ブラウザ内への書き込み) が済んでから開き直す", async () => {
        const assign = vi.fn();
        vi.stubGlobal("location", { pathname: "/studies/abc", search: "", hash: "", assign });
        let finish: () => void = () => {};
        const remove = addBeforeLocaleReload(
            () =>
                new Promise<void>((resolve) => {
                    finish = resolve;
                }),
        );
        const switching = switchLocale("en");
        await Promise.resolve();
        expect(assign).not.toHaveBeenCalled();
        finish();
        await switching;
        expect(assign).toHaveBeenCalledWith("/en/studies/abc");
        remove();
    });
});
