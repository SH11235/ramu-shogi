import {
    createTranslator,
    getLocale,
    type Locale,
    loadCatalog,
    localeCookie,
    localizePath,
    resolveStartupLocale,
    type StartupLocale,
    setActiveTranslator,
    splitLocalePrefix,
} from "@shogi/i18n";
import { isPrivatePath } from "../seo/route-meta";

let startup: StartupLocale | null = null;

/**
 * 起動時に決めた表示言語とルーターの basepath。ページを開いている間は変わらない。
 * 接頭辞なしで開いた画面を表示言語の接頭辞つきの URL に置き換えるので、ルーターを作る前に呼ぶ。
 */
export function startupLocale(): StartupLocale {
    if (!startup) {
        startup = resolveStartupLocale({
            pathname: window.location.pathname,
            cookie: document.cookie,
            isPersonalPath: isPrivatePath,
        });
        if (startup.replacePath) {
            const { search, hash } = window.location;
            window.history.replaceState(
                window.history.state,
                "",
                `${startup.replacePath}${search}${hash}`,
            );
        }
    }
    return startup;
}

/** cookie を書く所はここだけにする (Worker も同じ cookie を読む) */
function writeCookie(cookie: string): void {
    document.cookie = cookie;
}

/** 自分で選んだ表示言語を覚える (案内を閉じて日本語のままにしたときも覚え、案内を出さなくなる) */
export function saveLocaleChoice(locale: Locale): void {
    writeCookie(localeCookie(locale));
}

/** 表示言語の辞書を読み、どの層の t() からも引けるようにする。描画の前に済ませる */
export async function initLocale(): Promise<void> {
    const { locale } = startupLocale();
    document.documentElement.lang = locale;
    setActiveTranslator(createTranslator(locale, await loadCatalog(locale)));
}

const beforeReloads = new Set<() => Promise<unknown>>();

/**
 * 言語を切り替えてページを開き直す前に済ませる処理を登録する (ブラウザ内への書き込みを終えるなど)。
 * 登録を外す関数を返す
 */
export function addBeforeLocaleReload(task: () => Promise<unknown>): () => void {
    beforeReloads.add(task);
    return () => beforeReloads.delete(task);
}

/**
 * 表示言語を切り替える。選んだ言語を覚え、登録された処理が済んでから、同じ画面のその言語の URL を
 * 開き直す (処理が失敗しても開き直す)
 */
export async function switchLocale(locale: Locale): Promise<void> {
    saveLocaleChoice(locale);
    await Promise.allSettled([...beforeReloads].map((task) => task()));
    const { path } = splitLocalePrefix(window.location.pathname);
    const { search, hash } = window.location;
    window.location.assign(`${localizePath(path, locale)}${search}${hash}`);
}

/**
 * 言語の切り替えで言語を選んだ。今の言語を選んだときも、ブラウザの言語より優先するよう覚える
 * (ページは開き直さない)。違う言語ならその言語で開き直す
 */
export function chooseLocale(locale: Locale): void {
    if (locale === getLocale()) saveLocaleChoice(locale);
    else void switchLocale(locale);
}
