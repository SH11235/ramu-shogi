import { describe, expect, it } from "vitest";
import { resolveStartupLocale } from "./startup";

const isPersonalPath = (path: string) => path.startsWith("/online");

describe("resolveStartupLocale", () => {
    it("接頭辞つきの URL はその言語で、ルーターの basepath にする", () => {
        expect(
            resolveStartupLocale({
                pathname: "/en/play",
                cookie: "",
                languages: ["ja"],
                isPersonalPath,
            }),
        ).toEqual({ locale: "en", basepath: "/en", replacePath: null });
    });

    it("接頭辞なしの個人の画面以外 (検索に載るページ) は、環境の言語によらず日本語", () => {
        expect(
            resolveStartupLocale({
                pathname: "/public/games/abc",
                cookie: "ramu_locale=en",
                languages: ["en-US"],
                isPersonalPath,
            }),
        ).toEqual({ locale: "ja", basepath: "", replacePath: null });
    });

    it("接頭辞なしの公開ページは日本語", () => {
        expect(
            resolveStartupLocale({
                pathname: "/play",
                cookie: "",
                languages: ["en-US"],
                isPersonalPath,
            }).locale,
        ).toBe("ja");
    });

    it("ほかの画面は、覚えた言語、なければブラウザの言語で、その言語の接頭辞つきのパスに置き換える", () => {
        const base = { pathname: "/online/abc", isPersonalPath };
        expect(
            resolveStartupLocale({ ...base, cookie: "ramu_locale=zh-CN", languages: ["en"] }),
        ).toEqual({ locale: "zh-CN", basepath: "/zh-CN", replacePath: "/zh-CN/online/abc" });
        expect(resolveStartupLocale({ ...base, cookie: "", languages: ["zh-HK"] }).locale).toBe(
            "zh-TW",
        );
        expect(resolveStartupLocale({ ...base, cookie: "", languages: [] }).locale).toBe("en");
    });

    it("ほかの画面でも日本語なら接頭辞なしのまま", () => {
        expect(
            resolveStartupLocale({
                pathname: "/online/abc",
                cookie: "",
                languages: ["ja-JP"],
                isPersonalPath,
            }),
        ).toEqual({ locale: "ja", basepath: "", replacePath: null });
    });

    it("壊れた cookie は覚えていないものとして扱う", () => {
        expect(
            resolveStartupLocale({
                pathname: "/online/abc",
                cookie: "ramu_locale=%E0%A4%A",
                languages: ["ja"],
                isPersonalPath,
            }).locale,
        ).toBe("ja");
    });
});
