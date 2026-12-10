import { describe, expect, it } from "vitest";
import {
    localizePath,
    matchLocale,
    negotiateAcceptLanguage,
    negotiateLocale,
    parseAcceptLanguage,
    readLocaleCookie,
    splitLocalePrefix,
} from "./locales";

describe("matchLocale", () => {
    it.each([
        ["ja-JP", "ja"],
        ["en-GB", "en"],
        ["zh-TW", "zh-TW"],
        ["zh-HK", "zh-TW"],
        ["zh-Hant", "zh-TW"],
        ["zh-Hant-CN", "zh-TW"],
        ["zh-CN", "zh-CN"],
        ["zh-Hans-TW", "zh-CN"],
        ["zh-Hans-HK", "zh-CN"],
        ["zh", "zh-CN"],
        ["zh-SG", "zh-CN"],
        ["fr-FR", null],
    ])("%s は %s", (tag, expected) => {
        expect(matchLocale(tag)).toBe(expected);
    });
});

describe("negotiateLocale", () => {
    it("最初に当たった言語を選ぶ", () => {
        expect(negotiateLocale(["fr", "zh-TW", "en"], "ja")).toBe("zh-TW");
    });
    it("どれにも当たらなければ英語、空なら指定の言語", () => {
        expect(negotiateLocale(["fr", "de"], "ja")).toBe("en");
        expect(negotiateLocale([], "ja")).toBe("ja");
        expect(negotiateLocale([], "en")).toBe("en");
    });
});

describe("parseAcceptLanguage", () => {
    it("q 値の高い順に並べ、0 と * を外す", () => {
        expect(parseAcceptLanguage("en;q=0.5, zh-TW, ja;q=0.8, fr;q=0, *")).toEqual([
            "zh-TW",
            "ja",
            "en",
        ]);
        expect(parseAcceptLanguage(null)).toEqual([]);
    });
});

describe("readLocaleCookie", () => {
    it("保存した言語を読み、知らない値は無視する", () => {
        expect(readLocaleCookie("a=1; ramu_locale=zh-CN; b=2")).toBe("zh-CN");
        expect(readLocaleCookie("ramu_locale=fr")).toBeNull();
        expect(readLocaleCookie("")).toBeNull();
    });
});

describe("splitLocalePrefix と localizePath", () => {
    it("接頭辞を外し、付け直すと元に戻る", () => {
        expect(splitLocalePrefix("/en/play")).toEqual({ locale: "en", path: "/play" });
        expect(splitLocalePrefix("/zh-TW")).toEqual({ locale: "zh-TW", path: "/" });
        expect(splitLocalePrefix("/english")).toEqual({ locale: null, path: "/english" });
        expect(splitLocalePrefix("/ZH-cn/Play")).toEqual({ locale: "zh-CN", path: "/Play" });
        expect(localizePath("/play", "en")).toBe("/en/play");
        expect(localizePath("/", "zh-CN")).toBe("/zh-CN");
        expect(localizePath("/play", "ja")).toBe("/play");
    });
});

describe("negotiateAcceptLanguage", () => {
    it("q 値の順に対応する言語を選び、どれにも当たらなければ英語", () => {
        expect(negotiateAcceptLanguage("fr, zh-TW;q=0.8, en;q=0.9", "ja")).toBe("en");
        expect(negotiateAcceptLanguage("fr-FR, de;q=0.9", "ja")).toBe("en");
        expect(negotiateAcceptLanguage("ja-JP, en;q=0.8", "ja")).toBe("ja");
    });

    it("q=0 で断った言語は、* や英語への読み替えでも選ばない", () => {
        expect(negotiateAcceptLanguage("ja;q=0, *", "ja")).toBe("en");
        expect(negotiateAcceptLanguage("fr, en;q=0", "ja")).toBe("ja");
        expect(negotiateAcceptLanguage("en;q=0, ja;q=0, *", "ja")).toBe("zh-CN");
        expect(negotiateAcceptLanguage("*;q=0", "ja")).toBe("ja");
        expect(negotiateAcceptLanguage("fr, *;q=0", "ja")).toBe("ja");
    });

    it("* は名指ししていない言語に当て、名指しした言語は重みの順で選ぶ", () => {
        expect(
            negotiateAcceptLanguage("*;q=1, en;q=0.1, ja;q=0.2, zh-CN;q=0.3, zh-TW;q=0.9", "ja"),
        ).toBe("zh-TW");
        expect(negotiateAcceptLanguage("*, ja;q=0.5", "ja")).toBe("en");
    });

    it("ヘッダーが無いか空なら whenEmpty", () => {
        expect(negotiateAcceptLanguage(null, "ja")).toBe("ja");
        expect(negotiateAcceptLanguage(" ", "ja")).toBe("ja");
    });
});
