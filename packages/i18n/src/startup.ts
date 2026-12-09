import {
    type Locale,
    localeCookie,
    negotiateLocale,
    readLocaleCookie,
    SOURCE_LOCALE,
    splitLocalePrefix,
} from "./locales";

export interface StartupLocaleInput {
    pathname: string;
    /** `document.cookie` */
    cookie: string;
    /** `navigator.languages` */
    languages: readonly string[];
    /** 検索に出す公開ページか (接頭辞を外したパスで判定する) */
    isPublicPath: (path: string) => boolean;
}

export interface StartupLocale {
    locale: Locale;
    /** ルーターの basepath。言語の接頭辞つきの URL で開いたときだけ `/en` など */
    basepath: string;
    /** 表示言語を覚え直す cookie。変えないときは null */
    cookieToSave: string | null;
}

/**
 * 起動時の表示言語を決める。
 * - 接頭辞つきの URL (`/en/...`) はその言語。開いた言語を覚える
 * - 接頭辞なしの公開ページは日本語 (日本語のページの URL。保存した言語が別なら Worker が移している)
 * - ほかの画面 (対局室など) は、保存した言語 → ブラウザの言語
 */
export function resolveStartupLocale(input: StartupLocaleInput): StartupLocale {
    const { locale: prefixed, path } = splitLocalePrefix(input.pathname);
    const saved = readLocaleCookie(input.cookie);
    if (prefixed) {
        return {
            locale: prefixed,
            basepath: `/${prefixed}`,
            cookieToSave: saved === prefixed ? null : localeCookie(prefixed),
        };
    }
    if (input.isPublicPath(path)) {
        return { locale: SOURCE_LOCALE, basepath: "", cookieToSave: null };
    }
    return {
        locale: saved ?? negotiateLocale(input.languages),
        basepath: "",
        cookieToSave: null,
    };
}
