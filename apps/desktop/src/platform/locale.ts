import {
    createTranslator,
    isLocale,
    type Locale,
    loadCatalog,
    negotiateLocale,
    setActiveTranslator,
} from "@shogi/i18n";

// デスクトップ版は URL を持たないので、選んだ言語をこの端末に覚え、無ければ OS の言語にする
const LOCALE_STORAGE_KEY = "ramu.locale";

function savedLocale(): Locale | null {
    try {
        const value = localStorage.getItem(LOCALE_STORAGE_KEY);
        return isLocale(value) ? value : null;
    } catch {
        return null;
    }
}

/** 表示言語の辞書を読み、どの層の t() からも引けるようにする。描画の前に済ませる */
export async function initLocale(): Promise<void> {
    const locale = savedLocale() ?? negotiateLocale(navigator.languages ?? [], "ja");
    document.documentElement.lang = locale;
    setActiveTranslator(createTranslator(locale, await loadCatalog(locale)));
}

export function switchLocale(locale: Locale): void {
    localStorage.setItem(LOCALE_STORAGE_KEY, locale);
    window.location.reload();
}
