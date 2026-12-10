import {
    type Locale,
    localizePath,
    readLocaleCookie,
    SOURCE_LOCALE,
    splitLocalePrefix,
} from "./locales";

export interface StartupLocaleInput {
    pathname: string;
    /** `document.cookie` */
    cookie: string;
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
 * - 接頭辞なしの URL は、覚えた言語・ブラウザの言語 (Accept-Language) が日本語以外なら Worker が
 *   言語別の URL へ移している。ここでブラウザの言語を見直すと Worker と食い違う (ヘッダーと
 *   `navigator.languages` が違うときなど) ので、接頭辞なしは日本語にする。ただし個人の画面 (対局室・
 *   招待のリンク・研究ノートなど) は、Worker を通らずに開いたときに備えて覚えた言語だけは見る
 */
export function resolveStartupLocale(input: StartupLocaleInput): StartupLocale {
    const { locale: prefixed, path } = splitLocalePrefix(input.pathname);
    if (prefixed) {
        return { locale: prefixed, basepath: `/${prefixed}`, replacePath: null };
    }
    const saved = input.isPersonalPath(path) ? readLocaleCookie(input.cookie) : null;
    if (!saved || saved === SOURCE_LOCALE) {
        return { locale: SOURCE_LOCALE, basepath: "", replacePath: null };
    }
    return { locale: saved, basepath: `/${saved}`, replacePath: localizePath(path, saved) };
}
