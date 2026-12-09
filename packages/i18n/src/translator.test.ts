import { describe, expect, it, vi } from "vitest";
import { createTranslator } from "./translator";

describe("createTranslator", () => {
    it("ICU の引数と複数形を整形する", () => {
        const onError = vi.fn();
        const tr = createTranslator(
            "en",
            {
                "seo.documentTitle": "{label} | {siteName}",
                "x.count": "{n, plural, one {# move} other {# moves}}",
            },
            { onError },
        );
        expect(tr.t("seo.documentTitle", { label: "Play", siteName: "Ramu Shogi" })).toBe(
            "Play | Ramu Shogi",
        );
        expect((tr.t as (id: string, v: object) => string)("x.count", { n: 1 })).toBe("1 move");
        expect((tr.t as (id: string, v: object) => string)("x.count", { n: 3 })).toBe("3 moves");
        expect(onError).not.toHaveBeenCalled();
    });

    it("タグを部品に置き換える", () => {
        const tr = createTranslator("ja", { "x.rich": "<link>規約</link>を読む" });
        const rich = tr.rich as (id: string, v: object) => unknown[];
        expect(rich("x.rich", { link: (chunks: unknown[]) => ({ a: chunks.join("") }) })).toEqual([
            { a: "規約" },
            "を読む",
        ]);
    });

    it("言語の書き方で数を整形する", () => {
        expect(createTranslator("en", {}).number(1234567)).toBe("1,234,567");
    });
});
