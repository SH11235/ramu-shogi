import { describe, expect, it } from "vitest";
import { resolveStartupLocale } from "./startup";

const isPublicPath = (path: string) => path === "/" || path === "/play";

describe("resolveStartupLocale", () => {
    it("接頭辞つきの URL はその言語で、選んだ言語として覚える", () => {
        expect(
            resolveStartupLocale({
                pathname: "/en/play",
                cookie: "",
                languages: ["ja"],
                isPublicPath,
            }),
        ).toEqual({
            locale: "en",
            basepath: "/en",
            cookieToSave: expect.stringContaining("ramu_locale=en"),
        });
    });

    it("同じ言語を覚えていれば書き直さない", () => {
        const startup = resolveStartupLocale({
            pathname: "/en/play",
            cookie: "ramu_locale=en",
            languages: [],
            isPublicPath,
        });
        expect(startup.cookieToSave).toBeNull();
    });

    it("接頭辞なしの公開ページは日本語", () => {
        expect(
            resolveStartupLocale({
                pathname: "/play",
                cookie: "",
                languages: ["en-US"],
                isPublicPath,
            }).locale,
        ).toBe("ja");
    });

    it("ほかの画面は、覚えた言語、なければブラウザの言語", () => {
        const base = { pathname: "/online/abc", isPublicPath };
        expect(
            resolveStartupLocale({ ...base, cookie: "ramu_locale=zh-CN", languages: ["en"] })
                .locale,
        ).toBe("zh-CN");
        expect(resolveStartupLocale({ ...base, cookie: "", languages: ["zh-HK"] }).locale).toBe(
            "zh-TW",
        );
    });
});
