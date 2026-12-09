import en from "../messages/en/seo.json";
import ja from "../messages/ja/seo.json";
import zhCN from "../messages/zh-CN/seo.json";
import zhTW from "../messages/zh-TW/seo.json";
import type { Locale } from "./locales";
import type { Catalog } from "./translator";

// Worker が公開ページの HTML を作るのに使う、`seo` 名前空間だけの辞書。
// 画面全体の辞書を Worker のバンドルに入れないよう、ここだけを読む。

function withNamespace(data: Readonly<Record<string, string>>): Catalog {
    return Object.fromEntries(Object.entries(data).map(([key, value]) => [`seo.${key}`, value]));
}

const CATALOGS: Readonly<Record<Locale, Catalog>> = {
    ja: withNamespace(ja),
    en: withNamespace(en),
    "zh-CN": withNamespace(zhCN),
    "zh-TW": withNamespace(zhTW),
};

export function seoCatalog(locale: Locale): Catalog {
    return CATALOGS[locale];
}
