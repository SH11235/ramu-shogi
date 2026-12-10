import { describe, expect, it } from "vitest";
import { resolveStartupLocale } from "./startup";

const isPersonalPath = (path: string) => path.startsWith("/online");

describe("resolveStartupLocale", () => {
    it("接頭辞つきの URL はその言語で、ルーターの basepath にする", () => {
        expect(
            resolveStartupLocale({
                pathname: "/en/play",
                cookie: "",
                isPersonalPath,
            }),
        ).toEqual({ locale: "en", basepath: "/en", replacePath: null });
    });

    it("接頭辞なしの個人の画面以外 (検索に載るページ) は、環境の言語によらず日本語", () => {
        expect(
            resolveStartupLocale({
                pathname: "/public/games/abc",
                cookie: "ramu_locale=en",
                isPersonalPath,
            }),
        ).toEqual({ locale: "ja", basepath: "", replacePath: null });
    });

    it("接頭辞なしの公開ページは日本語", () => {
        expect(
            resolveStartupLocale({
                pathname: "/play",
                cookie: "",
                isPersonalPath,
            }).locale,
        ).toBe("ja");
    });

    it("接頭辞なしの個人の画面は、覚えた言語の接頭辞つきのパスに置き換える", () => {
        expect(
            resolveStartupLocale({
                pathname: "/online/abc",
                cookie: "ramu_locale=zh-CN",
                isPersonalPath,
            }),
        ).toEqual({ locale: "zh-CN", basepath: "/zh-CN", replacePath: "/zh-CN/online/abc" });
    });

    it("覚えた言語が無ければ、ブラウザの言語を見直さず日本語 (日本語以外は Worker が移している)", () => {
        expect(
            resolveStartupLocale({ pathname: "/online/abc", cookie: "", isPersonalPath }),
        ).toEqual({ locale: "ja", basepath: "", replacePath: null });
    });

    it("ほかの画面でも日本語なら接頭辞なしのまま", () => {
        expect(
            resolveStartupLocale({
                pathname: "/online/abc",
                cookie: "",
                isPersonalPath,
            }),
        ).toEqual({ locale: "ja", basepath: "", replacePath: null });
    });

    it("壊れた cookie は覚えていないものとして扱う", () => {
        expect(
            resolveStartupLocale({
                pathname: "/online/abc",
                cookie: "ramu_locale=%E0%A4%A",
                isPersonalPath,
            }).locale,
        ).toBe("ja");
    });
});
