import {
    createTranslator,
    getLocale,
    isLocale,
    LOCALE_CHOICE_PARAM,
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
        takeLocaleChoiceFromUrl();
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

/**
 * 言語の切り替えで開き直した URL の印 (Worker を通らずに開いたときに残っている) を、選んだ言語として
 * 覚えて URL から外す
 */
function takeLocaleChoiceFromUrl(): void {
    const url = new URL(window.location.href);
    const chosen = url.searchParams.get(LOCALE_CHOICE_PARAM);
    if (chosen === null) return;
    url.searchParams.delete(LOCALE_CHOICE_PARAM);
    window.history.replaceState(window.history.state, "", url);
    if (isLocale(chosen)) saveLocaleChoice(chosen);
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

/** ページを離れる前の処理を待つ上限。保存が返らないときも切り替えを止めない */
const BEFORE_RELOAD_TIMEOUT_MS = 3000;

/** 最後に選んだ切り替え。待っているあいだに選び直したら、先の切り替えは取りやめる */
let latestSwitch = 0;

/**
 * 表示言語を切り替える。登録された処理が済んでから (返らなければ上限まで待って)、同じ画面のその
 * 言語の URL を、選んだ言語の印をつけて開き直す。選んだ言語は、その要求を受けた Worker (Worker を
 * 通らないときは開き直した画面の起動時) が覚える
 */
export async function switchLocale(locale: Locale): Promise<void> {
    latestSwitch += 1;
    const ticket = latestSwitch;
    const timeout = new Promise((resolve) => setTimeout(resolve, BEFORE_RELOAD_TIMEOUT_MS));
    await Promise.race([Promise.allSettled([...beforeReloads].map((task) => task())), timeout]);
    if (ticket !== latestSwitch) return;
    const { path } = splitLocalePrefix(window.location.pathname);
    const params = new URLSearchParams(window.location.search);
    params.set(LOCALE_CHOICE_PARAM, locale);
    window.location.assign(`${localizePath(path, locale)}?${params}${window.location.hash}`);
}

/**
 * 言語の切り替えで言語を選んだ。今の言語を選んだときは、ブラウザの言語より優先するよう覚え、
 * 待っている切り替えがあれば取りやめる (ページは開き直さない)。違う言語ならその言語で開き直す
 */
export function chooseLocale(locale: Locale): void {
    if (locale === getLocale()) {
        latestSwitch += 1;
        saveLocaleChoice(locale);
    } else {
        void switchLocale(locale);
    }
}
