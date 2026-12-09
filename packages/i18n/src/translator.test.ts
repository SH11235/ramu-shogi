import { describe, expect, it, vi } from "vitest";
import { setActiveTranslator, t, tRich } from "./runtime";
import { createTranslator, type MessageId } from "./translator";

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

// 型の契約。tsc (typecheck) で @ts-expect-error が外れたら、引数の過不足を型で拒めていない。呼ばない。
function typeContract(
    id: Extract<MessageId, "seo.listEntry" | "seo.documentTitle">,
    simple: Extract<MessageId, "seo.siteName" | "seo.homeLink">,
): void {
    t(simple);
    t("seo.siteName");
    t("seo.documentTitle", { label: "a", siteName: "b" });
    // @ts-expect-error 引数が要る文に引数を渡していない
    t("seo.documentTitle");
    // @ts-expect-error 引数の欠け
    t("seo.documentTitle", { label: "a" });
    // @ts-expect-error 引数の要らない文に引数を渡している
    t("seo.siteName", { label: "a" });
    // @ts-expect-error ID が 1 つに決まらない呼び出し
    t(id, { label: "a", siteName: "b" });
}

describe("型の契約", () => {
    it("tsc で検査する関数がある", () => {
        expect(typeof typeContract).toBe("function");
    });
});

describe("tRich", () => {
    it("表示言語の辞書でタグを部品に置き換える", () => {
        setActiveTranslator(createTranslator("ja", { "x.rich": "<b>強く</b>する" }));
        const rich = tRich as unknown as (id: string, v: object) => unknown[];
        // 部品が文字列なら前後の文とつながった 1 つの文字列になる
        expect(rich("x.rich", { b: (chunks: unknown[]) => `[${chunks.join("")}]` })).toEqual([
            "[強く]する",
        ]);
    });
});
