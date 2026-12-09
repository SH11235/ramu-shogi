import type { Locale } from "./locales";
import type { Catalog } from "./translator";

// 言語ごとの辞書は別のファイルにし、使う言語の分だけ読む
const loaders: Readonly<Record<Locale, () => Promise<{ default: Catalog }>>> = {
    ja: () => import("./generated/catalog.ja.json"),
    en: () => import("./generated/catalog.en.json"),
    "zh-CN": () => import("./generated/catalog.zh-CN.json"),
    "zh-TW": () => import("./generated/catalog.zh-TW.json"),
};

export async function loadCatalog(locale: Locale): Promise<Catalog> {
    return (await loaders[locale]()).default;
}
