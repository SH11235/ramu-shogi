import {
    type Locale,
    localizePath,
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
    /**
     * 表示言語を利用者ごとに決める画面か (接頭辞を外したパスで判定する)。検索に載せない個人の画面だけを指す。
     * それ以外の接頭辞なしの URL は日本語のページ (検索に載るページの中身を閲覧者の環境で変えない)
     */
    isPersonalPath: (path: string) => boolean;
}

export interface StartupLocale {
    locale: Locale;
    /** ルーターの basepath。日本語以外は `/en` など、日本語は空 */
    basepath: string;
    /** 接頭辞なしで開いた画面を、表示言語の接頭辞つきのパスに置き換えるとき、そのパス */
    replacePath: string | null;
}

/**
 * 起動時の表示言語を決める。URL の接頭辞と表示言語を一致させ、画面の中の移動も接頭辞の下で行う。
 * - 接頭辞つきの URL (`/en/...`) はその言語。選んだ言語としては覚えない (検索・共有のリンクから来ただけかもしれない)
 * - 接頭辞なしの個人の画面 (対局室・招待のリンク・研究ノートなど) は、覚えた言語 → ブラウザの言語。
 *   日本語以外になったら、その言語の接頭辞つきのパスに置き換える
 * - ほかの接頭辞なしの URL は日本語 (検索に載るページ。覚えた言語・ブラウザの言語が日本語以外の人は、
 *   Worker が言語別の URL へ移している)
 */
export function resolveStartupLocale(input: StartupLocaleInput): StartupLocale {
    const { locale: prefixed, path } = splitLocalePrefix(input.pathname);
    if (prefixed) {
        return { locale: prefixed, basepath: `/${prefixed}`, replacePath: null };
    }
    if (!input.isPersonalPath(path)) {
        return { locale: SOURCE_LOCALE, basepath: "", replacePath: null };
    }
    const locale = readLocaleCookie(input.cookie) ?? negotiateLocale(input.languages, "en");
    if (locale === SOURCE_LOCALE) {
        return { locale, basepath: "", replacePath: null };
    }
    return { locale, basepath: `/${locale}`, replacePath: localizePath(path, locale) };
}
