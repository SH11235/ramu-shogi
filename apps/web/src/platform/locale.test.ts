import { afterEach, describe, expect, it, vi } from "vitest";

const { chooseLocale } = await import("./locale");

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
});
