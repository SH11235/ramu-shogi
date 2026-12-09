import en from "./generated/seo.en.json";
import ja from "./generated/seo.ja.json";
import zhCN from "./generated/seo.zh-CN.json";
import zhTW from "./generated/seo.zh-TW.json";
import type { Locale } from "./locales";
import type { Catalog } from "./translator";

// Worker が公開ページの HTML を作るのに使う、`seo` の文だけの辞書 (scripts/i18n.mjs gen が作る)。
// 画面全体の辞書を Worker のバンドルに入れないよう、ここだけを読む。
const CATALOGS: Readonly<Record<Locale, Catalog>> = {
    ja,
    en,
    "zh-CN": zhCN,
    "zh-TW": zhTW,
};

export function seoCatalog(locale: Locale): Catalog {
    return CATALOGS[locale];
}
