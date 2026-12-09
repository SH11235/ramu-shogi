import {
    createTranslator,
    type Locale,
    loadCatalog,
    localeCookie,
    localizePath,
    resolveStartupLocale,
    type StartupLocale,
    setActiveTranslator,
    splitLocalePrefix,
} from "@shogi/i18n";
import { isPublicPath } from "../seo/route-meta";

let startup: StartupLocale | null = null;

/** 起動時に決めた表示言語とルーターの basepath。ページを開いている間は変わらない */
export function startupLocale(): StartupLocale {
    startup ??= resolveStartupLocale({
        pathname: window.location.pathname,
        cookie: document.cookie,
        languages: navigator.languages ?? [],
        isPublicPath,
    });
    return startup;
}

/** cookie を書く所はここだけにする (Worker も同じ cookie を読む) */
function writeCookie(cookie: string): void {
    document.cookie = cookie;
}

/** 選んだ表示言語を覚える (日本語のままにすると選んだときも覚え、案内を出さなくなる) */
export function saveLocaleChoice(locale: Locale): void {
    writeCookie(localeCookie(locale));
}

/** 表示言語の辞書を読み、どの層の t() からも引けるようにする。描画の前に済ませる */
export async function initLocale(): Promise<void> {
    const { locale, cookieToSave } = startupLocale();
    if (cookieToSave) writeCookie(cookieToSave);
    document.documentElement.lang = locale;
    setActiveTranslator(createTranslator(locale, await loadCatalog(locale)));
}

/**
 * 表示言語を切り替える。選んだ言語を覚え、公開ページと言語の接頭辞つきの画面は
 * その言語の URL へ、ほかの画面 (対局室など) は同じ URL のまま読み直す。
 */
export function switchLocale(locale: Locale): void {
    saveLocaleChoice(locale);
    const { path } = splitLocalePrefix(window.location.pathname);
    const { search, hash } = window.location;
    if (startupLocale().basepath !== "" || isPublicPath(path)) {
        window.location.assign(`${localizePath(path, locale)}${search}${hash}`);
    } else {
        window.location.reload();
    }
}
